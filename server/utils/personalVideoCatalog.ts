import { randomUUID } from 'node:crypto'
import { includesCategory } from '../../app/lib/contentRules'
import { catalogFreshMs, savedCatalogVideos, videoCatalogPage, type CatalogSelection, type CatalogCache, type CatalogCursor, type HiddenReason } from '../../app/lib/videoCatalog'
import { createYouTubeApiClient, YouTubeApiError } from '../../app/lib/youtubeApi'
import { personalSettings, playbackPositions, readConnection, type Connection } from './personalDatabase'
import { accessToken, personalDb } from './personalYoutube'

export async function personalVideoCatalog(connection: Connection, cursorId?: string, selection?: CatalogSelection) {
  const db = personalDb()
  const { owner, generation } = connection
  function assertSession() {
    const current = readConnection(db, connection.profile)
    if (current?.generation !== generation || !current.credential) throw createError({ statusCode: 409, statusMessage: 'Session changed' })
  }
  const read = db.prepare('SELECT value FROM video_catalog_cache WHERE owner=? AND key=? AND updated>?')
  const write = db.prepare('INSERT OR REPLACE INTO video_catalog_cache(owner,key,updated,value) VALUES(?,?,?,?)')
  const cache: CatalogCache = {
    get<T>(key: string) {
      const row = read.get(owner, key, Date.now() - catalogFreshMs)
      return row ? JSON.parse(String(row.value)) as T : undefined
    },
    set(key, value) {
      assertSession()
      write.run(owner, key, Date.now(), JSON.stringify(value))
    }
  }
  const cursor = cursorId ? cache.get<CatalogCursor>('cursor:' + cursorId) : undefined
  if (cursorId && !cursor) throw createError({ statusCode: 410, statusMessage: 'Video page expired' })
  const token = await accessToken(connection)
  const client = createYouTubeApiClient({ getAccessToken: () => token })
  let subscriptions = cache.get<string[]>('subscriptions')
  if (!subscriptions) {
    subscriptions = (await client.listMySubscriptions()).map((channel) => channel.id)
    cache.set('subscriptions', subscriptions)
  }
  assertSession()
  const { preferences } = personalSettings(db, connection)
  const channels = subscriptions.filter((id) => includesCategory(preferences.channelRules[id], 'long'))
  const hidden = new Map(db.prepare('SELECT video_id,reason FROM hidden_video WHERE owner=?').all(owner)
    .map((row) => [String(row.video_id), row.reason as HiddenReason]))
  if (selection) {
    const ids = selection === 'resume' ? Object.keys(playbackPositions(db, owner)) : undefined
    const videos = await savedCatalogVideos(client, cache, channels, hidden, ids)
    assertSession()
    return { videos, next: null }
  }
  const result = await videoCatalogPage(client, cache, channels, hidden, cursor).catch((error: unknown) => {
    if (error instanceof YouTubeApiError && error.reason === 'invalidPageToken') {
      assertSession()
      db.prepare('DELETE FROM video_catalog_cache WHERE owner=? AND key LIKE ?').run(owner, 'page:%')
      throw createError({ statusCode: 410, statusMessage: 'Video page expired' })
    }
    throw error
  })
  assertSession()
  const next = result.cursor ? randomUUID() : null
  if (next) cache.set('cursor:' + next, result.cursor)
  return { videos: result.videos, next }
}
