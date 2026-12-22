import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { changeChannelRule, createChannelContentRule, undoNewChannelExclusion, type ChannelContentRule, type ChannelRuleField } from '../../app/lib/contentRules'
import type { YouTubeCacheSnapshot, YouTubeCacheStore } from '../../app/lib/youtubeCache'
import { YOUTUBE_CACHE_RETENTION_MS } from '../../app/lib/youtubeCache'
import type { HiddenReason } from '../../app/lib/videoCatalog'
import type { PersonalSettings, VerticalProgress } from '../../shared/personal'
import { mergeVerticalProgress } from '../../app/lib/verticalQueue'

export { openToken, sealToken } from '../../shared/personalToken'

export interface Connection {
  profile: string
  owner: string
  generation: string
  credential: string | null
  minutes: number | null
  rankingByName: number
  progress: string | null
}

const connectionSchema = `(
  profile TEXT PRIMARY KEY NOT NULL, owner TEXT NOT NULL UNIQUE,
  generation TEXT NOT NULL UNIQUE, credential TEXT, minutes INTEGER, progress TEXT,
  ranking_by_name INTEGER NOT NULL DEFAULT 0 CHECK (ranking_by_name IN (0, 1))
)`

export function openPersonalDatabase(filename: string, legacyProfile?: string) {
  const appId = 0x4e455431
  const existing = existsSync(filename)
  mkdirSync(dirname(resolve(filename)), { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(filename)
  try {
    if (existing && db.prepare('PRAGMA application_id').get()?.application_id !== appId) {
      throw new Error('El archivo SQLite existente no pertenece a Not Enough Time.')
    }
    db.exec('PRAGMA foreign_keys=OFF; PRAGMA busy_timeout=5000; PRAGMA secure_delete=ON;')
    db.exec('BEGIN IMMEDIATE')
    db.exec(`PRAGMA application_id=${appId};
      CREATE TABLE IF NOT EXISTS connection ${connectionSchema};
      CREATE TABLE IF NOT EXISTS channel_rule (
        owner TEXT NOT NULL REFERENCES connection(owner) ON DELETE CASCADE,
        channel TEXT NOT NULL, excluded INTEGER NOT NULL DEFAULT 0,
        short INTEGER NOT NULL DEFAULT 0, long INTEGER NOT NULL DEFAULT 0, live INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY(owner, channel)
      );
      CREATE TABLE IF NOT EXISTS hidden_video (
        owner TEXT NOT NULL REFERENCES connection(owner) ON DELETE CASCADE,
        video_id TEXT NOT NULL, PRIMARY KEY(owner, video_id)
      );
      CREATE TABLE IF NOT EXISTS playback_position (
        owner TEXT NOT NULL REFERENCES connection(owner) ON DELETE CASCADE,
        video_id TEXT NOT NULL, seconds INTEGER NOT NULL CHECK(seconds > 0),
        PRIMARY KEY(owner, video_id)
      );
      CREATE TABLE IF NOT EXISTS cache (
        owner TEXT PRIMARY KEY REFERENCES connection(owner) ON DELETE CASCADE,
        updated INTEGER NOT NULL, snapshot TEXT NOT NULL
      );`)
    db.exec(`CREATE TABLE IF NOT EXISTS video_catalog_cache (
      owner TEXT NOT NULL REFERENCES connection(owner) ON DELETE CASCADE,
      key TEXT NOT NULL, updated INTEGER NOT NULL, value TEXT NOT NULL, PRIMARY KEY(owner,key)
    )`)
    if (!db.prepare('PRAGMA table_info(hidden_video)').all().some((column) => column.name === 'reason')) {
      db.exec('ALTER TABLE hidden_video ADD COLUMN reason TEXT NOT NULL DEFAULT \'legacy\'')
    }
    if (!db.prepare('PRAGMA table_info(playback_position)').all().some((column) => column.name === 'updated')) {
      db.exec('ALTER TABLE playback_position ADD COLUMN updated INTEGER NOT NULL DEFAULT 0')
    }
    const connectionColumns = db.prepare('PRAGMA table_info(connection)').all()
    if (connectionColumns.some((column) => column.name === 'minutes' && column.notnull === 1)) {
      db.exec(`ALTER TABLE connection RENAME COLUMN minutes TO legacy_minutes;
        ALTER TABLE connection ADD COLUMN minutes INTEGER;
        UPDATE connection SET minutes = NULLIF(legacy_minutes, 0);
        ALTER TABLE connection DROP COLUMN legacy_minutes;`)
    }
    if (!connectionColumns.some((column) => column.name === 'ranking_by_name')) {
      db.exec('ALTER TABLE connection ADD COLUMN ranking_by_name INTEGER NOT NULL DEFAULT 0 CHECK (ranking_by_name IN (0, 1))')
    }
    if (db.prepare('PRAGMA table_info(channel_rule)').all().some((column) => column.name === 'hideVerticals')) {
      for (const row of db.prepare('SELECT * FROM channel_rule WHERE hideVerticals=1').all()) {
        writeChannelRule(db, String(row.owner), String(row.channel), changeChannelRule(channelRuleFromRow(row), 'hideShorts', true))
      }
      db.exec('ALTER TABLE channel_rule DROP COLUMN hideVerticals')
    }
    if (connectionColumns.some((column) => column.name === 'singleton')) {
      db.exec(`CREATE TABLE profile_connection ${connectionSchema}`)
      if (db.prepare('SELECT 1 FROM connection').get()) {
        if (!legacyProfile) throw new Error('Configura el perfil del propietario antes de migrar SQLite.')
        db.prepare(`INSERT INTO profile_connection(profile,owner,generation,credential,minutes,progress,ranking_by_name)
          SELECT ?,owner,generation,credential,minutes,progress,ranking_by_name FROM connection`).run(legacyProfile)
      }
      db.exec('DROP TABLE connection; ALTER TABLE profile_connection RENAME TO connection')
      if (db.prepare('PRAGMA foreign_key_check').get()) throw new Error('Hay datos personales sin conexión asociada.')
    }
    db.exec(`CREATE TABLE IF NOT EXISTS youtube_write_grant (
      owner TEXT PRIMARY KEY REFERENCES connection(owner) ON DELETE CASCADE,
      credential TEXT NOT NULL, granted_at INTEGER NOT NULL, expires_at INTEGER NOT NULL
    )`)
    db.exec('COMMIT; PRAGMA foreign_keys=ON;')
  } catch (error) {
    db.close()
    throw error
  }
  return db
}

const connectionFields = 'profile, owner, generation, credential, minutes, progress, ranking_by_name AS rankingByName'

export function readConnection(db: DatabaseSync, profile: string): Connection | undefined {
  return db.prepare(`SELECT ${connectionFields} FROM connection WHERE profile=?`).get(profile) as unknown as Connection | undefined
}

export function connectedProfiles(db: DatabaseSync): Connection[] {
  return db.prepare(`SELECT ${connectionFields} FROM connection WHERE credential IS NOT NULL ORDER BY profile`).all() as unknown as Connection[]
}

export function playbackPositions(db: DatabaseSync, owner: string, withDates = false) {
  const rows = db.prepare('SELECT video_id, seconds, updated FROM playback_position WHERE owner=?').all(owner)
  return Object.fromEntries(rows.map((row) => [String(row.video_id), withDates ? { seconds: Number(row.seconds), updated: Number(row.updated) } : Number(row.seconds)]))
}

export function savePlaybackPosition(db: DatabaseSync, owner: string, id: string, seconds: number) {
  if (!seconds) {
    db.prepare('DELETE FROM playback_position WHERE owner=? AND video_id=?').run(owner, id)
    return
  }
  db.prepare(`INSERT INTO playback_position(owner,video_id,seconds,updated) VALUES(?,?,?,?)
    ON CONFLICT(owner,video_id) DO UPDATE SET seconds=excluded.seconds, updated=excluded.updated`).run(owner, id, seconds, Date.now())
}

function hiddenVideoSettings(db: DatabaseSync, owner: string) {
  const rows = db.prepare('SELECT video_id,reason FROM hidden_video WHERE owner=?').all(owner)
  return {
    hiddenVideoIds: rows.map((row) => String(row.video_id)),
    discardedVideoIds: rows.filter((row) => row.reason === 'discard').map((row) => String(row.video_id))
  }
}

export function personalSettings(db: DatabaseSync, connection: Connection): PersonalSettings {
  const rows = db.prepare('SELECT * FROM channel_rule WHERE owner=?').all(connection.owner)
  const channelRules = Object.fromEntries(rows.map((row) => [row.channel, channelRuleFromRow(row)]))
  return {
    preferences: { accountId: connection.owner, channelRules },
    ...hiddenVideoSettings(db, connection.owner),
    minutes: connection.minutes,
    rankingByName: Boolean(connection.rankingByName),
    progress: connection.progress ? JSON.parse(connection.progress) as VerticalProgress : null
  }
}

export function saveVerticalProgress(db: DatabaseSync, generation: string, next: VerticalProgress, mode: 'checkpoint' | 'reset' = 'checkpoint') {
  db.exec('BEGIN IMMEDIATE')
  try {
    const current = db.prepare('SELECT progress FROM connection WHERE generation=?').get(generation)
    if (current) {
      const previous: VerticalProgress | null = current.progress ? JSON.parse(String(current.progress)) : null
      const merged = mergeVerticalProgress(previous, next, mode)
      db.prepare('UPDATE connection SET progress=? WHERE generation=?').run(JSON.stringify(merged), generation)
    }
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

function channelRuleFromRow(row: Record<string, unknown>): ChannelContentRule {
  return {
    excluded: Boolean(row.excluded),
    selectedCategories: { short: Boolean(row.short), long: Boolean(row.long), live: Boolean(row.live) }
  }
}

function writeChannelRule(db: DatabaseSync, owner: string, channel: string, rule: ChannelContentRule) {
  const { short, long, live } = rule.selectedCategories
  db.prepare(`INSERT INTO channel_rule(owner, channel, excluded, short, long, live) VALUES(?,?,?,?,?,?)
    ON CONFLICT(owner, channel) DO UPDATE SET excluded=excluded.excluded, short=excluded.short,
      long=excluded.long, live=excluded.live`)
    .run(owner, channel, Number(rule.excluded), Number(short), Number(long), Number(live))
}

export function saveChannelRule(db: DatabaseSync, owner: string, channel: string, field: ChannelRuleField, value: boolean) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const row = db.prepare('SELECT * FROM channel_rule WHERE owner=? AND channel=?').get(owner, channel)
    const rule = changeChannelRule(row ? channelRuleFromRow(row) : createChannelContentRule(), field, value)
    writeChannelRule(db, owner, channel, rule)
    db.exec('COMMIT')
    return { ...rule, wasNew: !row }
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

export function restoreNewChannel(db: DatabaseSync, owner: string, channel: string) {
  const row = db.prepare('SELECT * FROM channel_rule WHERE owner=? AND channel=?').get(owner, channel)
  const rule = undoNewChannelExclusion(row && channelRuleFromRow(row))
  if (rule) writeChannelRule(db, owner, channel, rule)
  else db.prepare('DELETE FROM channel_rule WHERE owner=? AND channel=?').run(owner, channel)
  return rule
}

export function invalidateCatalogLists(db: DatabaseSync, owner: string) {
  db.prepare('DELETE FROM video_catalog_cache WHERE owner=? AND key=?').run(owner, 'personal-lists')
}

export function restoreDiscard(db: DatabaseSync, owner: string, videoId: string, previous: HiddenReason | null) {
  if (previous === 'playlist') invalidateCatalogLists(db, owner)
  if (previous === null) {
    db.prepare('DELETE FROM hidden_video WHERE owner=? AND video_id=? AND reason=?').run(owner, videoId, 'discard')
  } else {
    db.prepare('UPDATE hidden_video SET reason=? WHERE owner=? AND video_id=? AND reason=?').run(previous, owner, videoId, 'discard')
  }
  return hiddenVideoSettings(db, owner)
}

export function setVideoHidden(db: DatabaseSync, owner: string, videoId: string, hidden: boolean, playlist = false) {
  const row = db.prepare('SELECT reason FROM hidden_video WHERE owner=? AND video_id=?').get(owner, videoId)
  const previous = row ? row.reason as HiddenReason : null
  if (hidden) {
    db.prepare(`INSERT INTO hidden_video(owner,video_id,reason) VALUES(?,?,?)
      ON CONFLICT(owner,video_id) DO UPDATE SET reason=excluded.reason WHERE hidden_video.reason != 'discard'`)
      .run(owner, videoId, playlist ? 'playlist' : 'discard')
    if (playlist) invalidateCatalogLists(db, owner)
  } else {
    db.prepare('DELETE FROM hidden_video WHERE owner=? AND video_id=?').run(owner, videoId)
  }
  return { ...hiddenVideoSettings(db, owner), previous }
}

export function setCachedVideoLike(db: DatabaseSync, owner: string, videoId: string, likedAt: string | null) {
  const info = 'info:' + videoId
  if (likedAt !== null) {
    db.prepare('INSERT OR REPLACE INTO video_catalog_cache(owner,key,updated,value) VALUES(?,?,?,?)').run(owner, info, Date.now(), 'null')
  } else {
    db.prepare('DELETE FROM video_catalog_cache WHERE owner=? AND key=?').run(owner, info)
  }
  invalidateCatalogLists(db, owner)
  db.prepare(`UPDATE cache SET snapshot=json_set(snapshot, '$.videos[' || vote.key || '].likedByMe', json(?),
    '$.videos[' || vote.key || '].verticalLikedAt', ?) FROM (
      SELECT video.key FROM cache, json_each(cache.snapshot, '$.videos') AS video
      WHERE cache.owner=? AND json_extract(video.value, '$.id')=? LIMIT 1
    ) AS vote WHERE owner=?`).run(JSON.stringify(likedAt !== null), likedAt, owner, videoId, owner)
}

export function personalCache(db: DatabaseSync, connection: Connection): YouTubeCacheStore {
  return {
    async get(owner) {
      if (owner !== connection.owner) return null
      const row = db.prepare('SELECT snapshot FROM cache JOIN connection USING(owner) WHERE owner=? AND generation=? AND credential IS NOT NULL')
        .get(owner, connection.generation)
      return row ? JSON.parse(String(row.snapshot)) as YouTubeCacheSnapshot : null
    },
    async put(snapshot) {
      db.prepare(`INSERT INTO cache(owner, updated, snapshot)
        SELECT owner, ?, ? FROM connection WHERE owner=? AND generation=? AND credential IS NOT NULL
        ON CONFLICT(owner) DO UPDATE SET updated=excluded.updated,snapshot=excluded.snapshot`)
        .run(Date.parse(snapshot.updatedAt), JSON.stringify(snapshot), snapshot.accountId, connection.generation)
    },
    async delete(owner) {
      if (owner !== connection.owner) return
      db.prepare('DELETE FROM cache WHERE owner=? AND EXISTS(SELECT 1 FROM connection WHERE generation=?)')
        .run(owner, connection.generation)
    },
    async purgeExpired(now = new Date()) {
      return Number(db.prepare('DELETE FROM cache WHERE owner=? AND updated <= ?').run(connection.owner, now.getTime() - YOUTUBE_CACHE_RETENTION_MS).changes)
    }
  }
}
