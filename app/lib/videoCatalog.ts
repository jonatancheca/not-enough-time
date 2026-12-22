import { YouTubeApiError, type CatalogClient, type CatalogPage } from './youtubeApi'
import { classifyVideoContent } from './contentRules'
import type { PublishedVideo, YouTubeUploadReference } from './youtubeTypes'

export interface CatalogVideo extends PublishedVideo {
  inWatchLater: boolean
  watchLaterOnly: boolean
  outsideCatalog?: boolean
}

export type HiddenReason = 'discard' | 'playlist' | 'legacy'
export interface CatalogCache {
  get<T>(key: string): T | undefined
  set<T>(key: string, value: T): void
}

export const catalogFreshMs = 60 * 60 * 1000

export function memoryCatalogCache(): CatalogCache & { invalidateLists(): void } {
  const values = new Map<string, { time: number, value: unknown }>()
  return {
    get<T>(key: string) {
      const row = values.get(key)
      return row && Date.now() - row.time < catalogFreshMs ? row.value as T : undefined
    },
    set(key, value) { values.set(key, { time: Date.now(), value }) },
    invalidateLists() { values.delete('personal-lists') }
  }
}

async function cached<T>(cache: CatalogCache, key: string, load: () => Promise<T>): Promise<T> {
  const existing = cache.get<T>(key)
  if (existing !== undefined) return existing
  const value = await load()
  cache.set(key, value)
  return value
}

export const compareCatalogVideos = (a: YouTubeUploadReference, b: YouTubeUploadReference) =>
  b.publishedAt.localeCompare(a.publishedAt) || a.id.localeCompare(b.id)

async function playlistContents(client: CatalogClient, id: string) {
  const items = new Map<string, YouTubeUploadReference>()
  let token: string | undefined
  do {
    const page = await client.playlistPage(id, token)
    for (const item of page.items) items.set(item.id, item)
    token = page.nextPageToken
  } while (token)
  return [...items.values()].sort(compareCatalogVideos)
}

async function personalLists(client: CatalogClient) {
  const lists = await client.findPlaylists()
  const saved = lists['watch later - propia']
  if (saved.length > 1 || lists.Podcasts.length > 1) throw new Error('Hay listas personales con el mismo nombre. Dales nombres distintos en YouTube.')
  const [watchLater, podcasts] = await Promise.all([
    saved[0] ? playlistContents(client, saved[0]) : [],
    lists.Podcasts[0] ? playlistContents(client, lists.Podcasts[0]) : []
  ])
  return { watchLater, podcasts: podcasts.map((item) => item.id) }
}

interface Position { playlist: string, token?: string, offset: number }
export type CatalogSelection = 'discarded' | 'resume'

// Resolve saved IDs directly, including videos beyond the pages loaded by infinite scroll.
export async function savedCatalogVideos(
  client: CatalogClient, cache: CatalogCache, channels: string[], hidden: Map<string, HiddenReason>, positionIds?: string[]
): Promise<CatalogVideo[]> {
  const ids = positionIds ?? [...hidden].filter(([, reason]) => reason === 'discard').map(([id]) => id)
  if (!ids.length) return []
  const lists = await cached(cache, 'personal-lists', () => personalLists(client))
  const saved = new Set(lists.watchLater.map(({ id }) => id))
  const podcasts = new Set(lists.podcasts)
  const included = new Set(channels)
  const eligible = (id: string) => !podcasts.has(id) && hidden.get(id) !== 'discard'
    && (hidden.get(id) !== 'legacy' || saved.has(id))
  if (positionIds) {
    const candidates = new Set(ids.filter(eligible))
    const videos = await catalogDetails(client, cache, candidates, included, saved, hidden)
    return videos.filter((video) => video.inWatchLater || included.has(video.channelId))
  }

  const [videos, likes] = await Promise.all([client.listVideoDetails(ids), client.getVideoLikes(ids)])
  return videos.map((video) => ({
    ...video,
    inWatchLater: saved.has(video.id),
    watchLaterOnly: !included.has(video.channelId),
    outsideCatalog: podcasts.has(video.id) || classifyVideoContent(video) !== 'long' || likes.get(video.id) !== false
  })).sort(compareCatalogVideos)
}

export interface CatalogCursor { positions: Position[], savedAfter?: YouTubeUploadReference }

export async function videoCatalogPage(
  client: CatalogClient, cache: CatalogCache, channels: string[], hidden: Map<string, HiddenReason>, previous?: CatalogCursor
) {
  const ids = [...channels].sort()
  const [lists, uploads] = await Promise.all([
    cached(cache, 'personal-lists', () => personalLists(client)),
    cached(cache, 'uploads:' + ids.join(','), () => client.listUploadPlaylists(ids))
  ])
  const active = new Set(uploads.map((item) => item.playlistId))
  const positions = previous
    ? previous.positions.filter((p) => active.has(p.playlist)).map((p) => ({ ...p }))
    : uploads.map(({ playlistId }): Position => ({ playlist: playlistId, offset: 0 }))
  const savedIds = new Set(lists.watchLater.map((v) => v.id))
  const podcasts = new Set(lists.podcasts)
  const saved = lists.watchLater.filter((item) => !previous?.savedAfter || compareCatalogVideos(item, previous.savedAfter) > 0)
  let savedIndex = 0

  async function loadHead(position: Position) {
    for (;;) {
      const page = await cached<CatalogPage>(cache, 'page:' + position.playlist + ':' + (position.token ?? ''), async () => {
        try {
          const result = await client.playlistPage(position.playlist, position.token)
          return { ...result, items: result.items.sort(compareCatalogVideos) }
        } catch (error) {
          if (error instanceof YouTubeApiError && error.status === 404 && error.reason === 'playlistNotFound') return { items: [] }
          throw error
        }
      })
      if (position.offset < page.items.length) return page
      if (!page.nextPageToken) return null
      position.token = page.nextPageToken
      position.offset = 0
    }
  }

  const heads = new Map<Position, CatalogPage>()
  // A global publication order needs one head per uploads playlist. Bound concurrent YouTube calls.
  for (let i = 0; i < positions.length; i += 6) {
    await Promise.all(positions.slice(i, i + 6).map(async (p) => {
      const page = await loadHead(p)
      if (page) heads.set(p, page)
    }))
  }
  const candidates = new Set<string>()
  let inspected = 0
  while (inspected < 100 && candidates.size < 36 && (savedIndex < saved.length || heads.size)) {
    let next = saved[savedIndex]
    let source: Position | undefined
    for (const [position, page] of heads) {
      const head = page.items[position.offset]!
      if (!next || compareCatalogVideos(head, next) < 0) {
        next = head
        source = position
      }
    }
    if (!next) break
    if (source) {
      const page = heads.get(source)!
      source.offset++
      if (source.offset >= page.items.length) {
        const more = await loadHead(source)
        if (more) heads.set(source, more)
        else heads.delete(source)
      }
    } else savedIndex++
    inspected++
    const reason = hidden.get(next.id)
    if (podcasts.has(next.id) || reason === 'discard' || (reason === 'legacy' && !savedIds.has(next.id))) continue
    if (!source || !savedIds.has(next.id)) candidates.add(next.id)
  }

  const videos = await catalogDetails(client, cache, candidates, new Set(channels), savedIds, hidden)
  const cursor: CatalogCursor | null = heads.size || savedIndex < saved.length
    ? { positions: [...heads.keys()], savedAfter: saved[savedIndex - 1] ?? previous?.savedAfter }
    : null
  return { videos, cursor }
}

async function catalogDetails(
  client: CatalogClient, cache: CatalogCache, candidates: Set<string>, includedChannels: Set<string>,
  savedIds: Set<string>, hidden: Map<string, HiddenReason>
) {
  const missing = [...candidates].filter((id) => cache.get<PublishedVideo | null>('info:' + id) === undefined)
  if (missing.length) {
    const [details, ratings] = await Promise.all([client.listVideoDetails(missing), client.getVideoLikes(missing)])
    const byId = new Map(details.map((video) => [video.id, video]))
    for (const id of missing) {
      const video = byId.get(id)
      cache.set('info:' + id, video && classifyVideoContent(video) === 'long' && ratings.get(id) === false ? video : null)
    }
  }
  return [...candidates].flatMap((id) => {
    const video = cache.get<PublishedVideo | null>('info:' + id)
    if (!video) return []
    const inWatchLater = savedIds.has(id)
    const watchLaterOnly = inWatchLater && (!includedChannels.has(video.channelId) || hidden.get(id) === 'legacy')
    return [{ ...video, inWatchLater, watchLaterOnly }]
  }).sort(compareCatalogVideos)
}
