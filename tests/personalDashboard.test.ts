import { expect, it, vi } from 'vitest'
import type { YouTubeCacheSnapshot } from '../app/lib/youtubeCache'
import { personalCache, readConnection } from '../server/utils/personalDatabase'
import { personalDb, personalSnapshot } from '../server/utils/personalYoutube'

const configLookup = vi.hoisted(() => vi.fn(() => {
  throw new Error('Unexpected Google credential lookup')
}))
vi.mock('../server/utils/personalStorage', () => ({ personalDatabaseFile: () => ':memory:', personalConfigDir: configLookup }))

it('serves a two-hour-old SQLite snapshot and contacts Google only on explicit refresh', async () => {
  const db = personalDb()
  try {
    db.prepare('INSERT INTO connection(profile,owner,generation,credential) VALUES(\'local\',?,?,?)').run('owner', 'session', 'fixture')
    const connection = readConnection(db, 'local')!
    const updatedAt = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString()
    const snapshot: YouTubeCacheSnapshot = {
      version: 1, accountId: connection.owner, updatedAt, lastCompleteSyncAt: updatedAt, failedChannelIds: [],
      subscriptions: [{ id: 'canal', title: 'Canal guardado', url: '', avatarUrl: '' }], channelUpdatedAt: { canal: updatedAt }, videos: []
    }
    await personalCache(db, connection).put(snapshot)

    expect(await personalSnapshot(connection, false)).toMatchObject({ status: 'stale', snapshot, error: null, refreshing: false })
    expect(configLookup).not.toHaveBeenCalled()

    const manual = await personalSnapshot(connection, true)
    expect(configLookup).toHaveBeenCalledOnce()
    expect(manual.error).toBeTruthy()
    expect(manual.snapshot).toEqual(snapshot)
  } finally {
    db.close()
  }
})
