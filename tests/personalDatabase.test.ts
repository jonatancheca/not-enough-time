import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomBytes } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openPersonalDatabase, openToken, personalCache, personalSettings, readConnection, sealToken } from '../server/utils/personalDatabase'
import type { YouTubeCacheSnapshot } from '../app/lib/youtubeCache'

describe('personal SQLite storage', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'not-enough-time-'))
  })
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('reopens the profile, resumes playback and decrypts a durable grant', async () => {
    const filename = join(dir, 'personal.sqlite3')
    const key = randomBytes(32)
    const grant = sealToken('test-refresh-grant', key)
    let db = openPersonalDatabase(filename)
    const progress = { id: 'v', publishedAt: '2026-11-30T10:00:00Z', seconds: 17, finished: false }
    db.prepare('INSERT INTO connection VALUES(1,?,?,?,?,?)').run('channel', 'generation', grant, 45, JSON.stringify(progress))
    db.prepare('INSERT INTO channel_rule(owner,channel,short) VALUES(?,?,1)').run('channel', 'subscription')
    db.close()
    db = openPersonalDatabase(filename)
    try {
      const c = readConnection(db)!
      expect(openToken(c.credential!, key)).toBe('test-refresh-grant')
      expect(() => openToken(c.credential!, randomBytes(32))).toThrow()
      expect(readFileSync(filename).includes('test-refresh-grant')).toBe(false)
      expect(personalSettings(db, c)).toMatchObject({
        minutes: 45, progress, preferences: { channelRules: { subscription: { excludedCategories: { short: true } } } }
      })
      const cache = personalCache(db, c)
      const snapshot: YouTubeCacheSnapshot = { version: 1, accountId: c.owner, subscriptions: [], videos: [],
        channelUpdatedAt: {}, updatedAt: new Date(0).toISOString(), lastCompleteSyncAt: null, failedChannelIds: [] }
      await cache.put(snapshot)
      expect(await cache.get(c.owner)).toEqual(snapshot)
      expect(await cache.purgeExpired()).toBe(1)
      db.prepare('DELETE FROM connection').run()
      await cache.put(snapshot)
      expect(await cache.get(c.owner)).toBeNull()
      expect(db.prepare('SELECT * FROM channel_rule').all()).toEqual([])
    } finally { db.close() }
  })

  it('leaves an unrelated existing file intact', () => {
    const filename = join(dir, 'other.sqlite')
    writeFileSync(filename, 'existing application')
    expect(() => openPersonalDatabase(filename)).toThrow()
    expect(readFileSync(filename, 'utf8')).toBe('existing application')
  })
})
