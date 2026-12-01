import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomBytes } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { preparePersonalStorage } from '../server/utils/personalStorage'
import { openPersonalDatabase, openToken, personalCache, personalSettings, readConnection, sealToken, restoreDiscard, restoreNewChannel, saveChannelRule, saveVerticalProgress, setCachedVideoLike, setVideoHidden } from '../server/utils/personalDatabase'
import type { YouTubeCacheSnapshot } from '../app/lib/youtubeCache'
import { resetToLikedShort } from '../app/lib/verticalQueue'

describe('personal SQLite storage', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'not-enough-time-'))
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    rmSync(dir, { recursive: true, force: true })
  })

  it('distinguishes old hides, playlist saves and explicit discards when reopening SQLite', () => {
    const filename = join(dir, 'catalog.sqlite3')
    let db = openPersonalDatabase(filename)
    db.prepare('INSERT INTO connection(singleton,owner,generation) VALUES(1,\'owner\',\'session\')').run()
    db.exec('ALTER TABLE hidden_video DROP COLUMN reason; INSERT INTO hidden_video VALUES(\'owner\',\'old\')')
    db.close()
    db = openPersonalDatabase(filename)
    setVideoHidden(db, 'owner', 'saved', true, true)
    setVideoHidden(db, 'owner', 'discarded', true)
    setVideoHidden(db, 'owner', 'discarded', true, true)
    expect(db.prepare('SELECT video_id,reason FROM hidden_video ORDER BY video_id').all()).toEqual([
      { video_id: 'discarded', reason: 'discard' }, { video_id: 'old', reason: 'legacy' }, { video_id: 'saved', reason: 'playlist' }
    ])
    expect(personalSettings(db, readConnection(db)!).discardedVideoIds).toEqual(['discarded'])
    for (const [id, reason] of [['old', 'legacy'], ['saved', 'playlist'], ['visible', null]] as const) {
      const { previous } = setVideoHidden(db, 'owner', id, true)
      expect(previous).toBe(reason)
      restoreDiscard(db, 'owner', id, previous)
      expect(db.prepare('SELECT reason FROM hidden_video WHERE owner=? AND video_id=?').get('owner', id)?.reason ?? null).toBe(reason)
    }
    expect(setVideoHidden(db, 'owner', 'discarded', false).discardedVideoIds).toEqual([])
    db.prepare('INSERT INTO video_catalog_cache VALUES(\'owner\',\'info:test\',1,\'null\')').run()
    db.exec('DELETE FROM connection')
    expect(db.prepare('SELECT * FROM video_catalog_cache').all()).toEqual([])
    db.close()
  })

  it('reopens the profile, resumes playback and decrypts a durable grant', async () => {
    const filename = join(dir, 'personal.sqlite3')
    vi.stubEnv('NET_CONFIG_DIR', join(dir, 'config'))
    vi.stubEnv('NET_DATABASE', filename)
    preparePersonalStorage()
    const readKey = () => Buffer.from(readFileSync(join(dir, 'config', 'token.key'), 'utf8'), 'base64')
    const grant = sealToken('test-refresh-grant', readKey())
    let db = openPersonalDatabase(filename)
    const progress = { id: 'v', publishedAt: '2026-11-30T10:00:00Z', seconds: 17, finished: false }
    // Simulate the connection schema before the ranking order was stored.
    db.exec('ALTER TABLE connection DROP COLUMN ranking_by_name')
    db.prepare('INSERT INTO connection(singleton,owner,generation,credential,minutes,progress) VALUES(1,?,?,?,?,?)').run('channel', 'generation', grant, 45, JSON.stringify(progress))
    // Simulate an existing installation with separate panel and playback rules.
    db.exec('ALTER TABLE channel_rule ADD COLUMN hideVerticals INTEGER NOT NULL DEFAULT 0')
    db.prepare('INSERT INTO channel_rule(owner,channel,hideVerticals) VALUES(?,?,1)').run('channel', 'playback')
    db.prepare('INSERT INTO channel_rule(owner,channel,short) VALUES(?,?,1)').run('channel', 'subscription')
    db.close()
    preparePersonalStorage()
    db = openPersonalDatabase(filename)
    try {
      const c = readConnection(db)!
      expect(saveChannelRule(db, c.owner, 'new-channel', 'excluded', true).wasNew).toBe(true)
      restoreNewChannel(db, c.owner, 'new-channel')
      expect(personalSettings(db, c).preferences.channelRules['new-channel']).toBeUndefined()
      expect(openToken(c.credential!, readKey())).toBe('test-refresh-grant')
      expect(() => openToken(c.credential!, randomBytes(32))).toThrow()
      expect(readFileSync(filename).includes('test-refresh-grant')).toBe(false)
      expect(personalSettings(db, c)).toMatchObject({
        minutes: 45, rankingByName: false, progress, preferences: { channelRules: { subscription: { selectedCategories: { short: true } } } }
      })
      expect(personalSettings(db, c).preferences.channelRules.playback?.selectedCategories).toEqual({ short: false, long: true, live: true })
      saveVerticalProgress(db, c.generation, { ...progress, finished: true })
      saveVerticalProgress(db, c.generation, { ...progress, id: 'stale', publishedAt: '2026-11-29T12:00:00Z' })
      expect(saveChannelRule(db, c.owner, 'subscription', 'hideShorts', true)).toMatchObject({ excluded: true })
      expect(saveChannelRule(db, c.owner, 'subscription', 'excluded', false)).toMatchObject({
        excluded: false, selectedCategories: { short: true, long: false, live: false }
      })
      expect(saveChannelRule(db, c.owner, 'subscription', 'all', true).selectedCategories).toEqual({ short: false, long: false, live: false })
      expect(saveChannelRule(db, c.owner, 'subscription', 'hideShorts', true).selectedCategories).toEqual({ short: false, long: true, live: true })
      setVideoHidden(db, c.owner, 'video-1', true)
      setVideoHidden(db, c.owner, 'video-1', true)
      setVideoHidden(db, c.owner, 'video-2', true)
      setVideoHidden(db, c.owner, 'video-2', false)
      db.close()
      db = openPersonalDatabase(filename)
      expect(personalSettings(db, readConnection(db)!).progress?.watchedThrough).toEqual({ id: progress.id, publishedAt: progress.publishedAt })
      expect(personalSettings(db, c).hiddenVideoIds).toEqual(['video-1'])
      const cache = personalCache(db, c)
      const short = { id: 'short', channelId: 'subscription', title: 'Short', publishedAt: progress.publishedAt, liveStatus: 'none' as const,
        durationIso: 'PT1M', durationSeconds: 60, thumbnailUrl: '', url: '' }
      const snapshot: YouTubeCacheSnapshot = { version: 1, accountId: c.owner, subscriptions: [], videos: [short],
        channelUpdatedAt: {}, updatedAt: new Date(0).toISOString(), lastCompleteSyncAt: null, failedChannelIds: [] }
      await cache.put(snapshot)
      expect(await cache.get(c.owner)).toEqual(snapshot)
      setCachedVideoLike(db, c.owner, short.id, progress.publishedAt)
      expect((await cache.get(c.owner))?.videos[0]).toEqual({ ...short, likedByMe: true, verticalLikedAt: progress.publishedAt })
      setCachedVideoLike(db, c.owner, short.id, null)
      expect((await cache.get(c.owner))?.videos[0]).toEqual({ ...short, likedByMe: false, verticalLikedAt: null })
      expect(await cache.purgeExpired()).toBe(1)
      expect(personalSettings(db, c).hiddenVideoIds).toEqual(['video-1'])
      db.prepare('DELETE FROM connection').run()
      expect(db.prepare('SELECT * FROM hidden_video').all()).toEqual([])
      await cache.put(snapshot)
      expect(await cache.get(c.owner)).toBeNull()
      expect(db.prepare('SELECT * FROM channel_rule').all()).toEqual([])
    } finally { db.close() }
  })

  it('persists a Shorts reset and ignores checkpoints from before that reset', () => {
    const filename = join(dir, 'personal.sqlite3')
    let db = openPersonalDatabase(filename)
    try {
      db.prepare('INSERT INTO connection(singleton,owner,generation) VALUES(1,?,?)').run('owner', 'generation')
      const old = { id: 'later', publishedAt: '2026-11-30T12:00:00Z', seconds: 0, finished: true }
      saveVerticalProgress(db, 'generation', old)
      const reset = resetToLikedShort({ id: 'liked', publishedAt: '2026-11-20T12:00:00Z' })
      saveVerticalProgress(db, 'generation', reset, 'reset')
      saveVerticalProgress(db, 'generation', old)
      db.close()
      db = openPersonalDatabase(filename)
      expect(personalSettings(db, readConnection(db)!).progress).toEqual(reset)
      saveVerticalProgress(db, 'generation', { ...old, resetId: reset.resetId })
      expect(personalSettings(db, readConnection(db)!).progress?.watchedThrough?.id).toBe(old.id)
    } finally { db.close() }
  })

  it('requires the original key when a database already exists', () => {
    const filename = join(dir, 'personal.sqlite3')
    vi.stubEnv('NET_CONFIG_DIR', join(dir, 'config'))
    vi.stubEnv('NET_DATABASE', filename)
    openPersonalDatabase(filename).close()
    expect(() => preparePersonalStorage()).toThrow('Restaura la clave')
  })

  it.each([[0, null], [45, 45]])('migrates %s legacy minutes to %s only once', (legacy, expected) => {
    const filename = join(dir, 'personal.sqlite3')
    let db = openPersonalDatabase(filename)
    try {
      db.exec('ALTER TABLE connection DROP COLUMN minutes; ALTER TABLE connection ADD COLUMN minutes INTEGER NOT NULL DEFAULT 0')
      db.prepare('INSERT INTO connection(singleton,owner,generation,minutes) VALUES(1,?,?,?)').run('owner', 'generation', legacy!)
      db.close()
      db = openPersonalDatabase(filename)
      expect(readConnection(db)?.minutes).toBe(expected)
      db.exec('UPDATE connection SET minutes = 0')
      db.close()
      db = openPersonalDatabase(filename)
      expect(readConnection(db)?.minutes).toBe(0)
      db.exec('UPDATE connection SET minutes = NULL')
      expect(personalSettings(db, readConnection(db)!).minutes).toBeNull()
    } finally { db.close() }
  })

  it('leaves an unrelated existing file intact', () => {
    const filename = join(dir, 'other.sqlite')
    writeFileSync(filename, 'existing application')
    expect(() => openPersonalDatabase(filename)).toThrow()
    expect(readFileSync(filename, 'utf8')).toBe('existing application')
  })
})
