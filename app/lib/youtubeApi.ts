import { parseYouTubeDurationToSeconds } from './watchload'
import { podcastMovePositions, type PodcastDestination, type PodcastPlaylist } from './podcasts'
import type {
  PublishedVideo,
  SubscribedChannel,
  YouTubeClient,
  YouTubeLiveStatus,
  YouTubeRequestOptions,
  YouTubeUploadReference,
  VerticalLike
} from './youtubeTypes'

const YOUTUBE_API_BASE_URL = 'https://www.googleapis.com/youtube/v3'
const MAX_BATCH_SIZE = 50

export type VideoPlaylist = 'Podcasts' | 'watch later - propia'

export type YouTubeApiErrorKind =
  | 'authorization'
  | 'quota'
  | 'request'
  | 'network'
  | 'invalid_response'

export class YouTubeApiError extends Error {
  readonly kind: YouTubeApiErrorKind
  readonly status?: number
  readonly reason?: string

  constructor(
    message: string,
    options: {
      kind: YouTubeApiErrorKind
      status?: number
      reason?: string
      cause?: unknown
    }
  ) {
    super(message, { cause: options.cause })
    this.name = 'YouTubeApiError'
    this.kind = options.kind
    this.status = options.status
    this.reason = options.reason
  }
}

export interface YouTubeApiClientOptions {
  getAccessToken: () => string | null
  fetcher?: typeof fetch
  now?: () => Date
}

interface YouTubeListResponse {
  items: unknown[]
  nextPageToken?: string
}

export interface CatalogPage {
  items: YouTubeUploadReference[]
  nextPageToken?: string
}

export interface CatalogClient extends Pick<YouTubeClient, 'listVideoDetails' | 'getVideoLikes'> {
  listUploadPlaylists(channelIds: string[], options?: YouTubeRequestOptions): Promise<UploadPlaylist[]>
  findPlaylists(options?: YouTubeRequestOptions): Promise<Record<VideoPlaylist, string[]>>
  playlistPage(playlistId: string, pageToken?: string, options?: YouTubeRequestOptions): Promise<CatalogPage>
}

interface UploadPlaylist {
  channelId: string
  playlistId: string
}

export function createYouTubeApiClient(options: YouTubeApiClientOptions): YouTubeClient & CatalogClient & {
  removeFromWatchLater(videoId: string, options?: YouTubeRequestOptions): Promise<void>
  setVideoLiked(videoId: string, liked: boolean, options?: YouTubeRequestOptions): Promise<void>
  addToPlaylist(title: VideoPlaylist, videoId: string, options?: YouTubeRequestOptions): Promise<void>
  podcastPlaylist(options?: YouTubeRequestOptions): Promise<PodcastPlaylist | null>
  removePodcast(itemId: string, options?: YouTubeRequestOptions): Promise<void>
  movePodcast(playlistId: string, itemId: string, destination: PodcastDestination, options?: YouTubeRequestOptions): Promise<PodcastPlaylist>
  getVerticalReference(videoIds: string[], options?: YouTubeRequestOptions): Promise<VerticalLike | null>
} {
  const fetcher = options.fetcher ?? globalThis.fetch
  const now = options.now ?? (() => new Date())

  async function send(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    resource: string,
    query: Record<string, string>,
    requestOptions?: YouTubeRequestOptions,
    body?: Record<string, unknown>
  ): Promise<Response> {
    throwIfAborted(requestOptions?.signal)

    const accessToken = options.getAccessToken()

    if (!accessToken) {
      throw new YouTubeApiError('Necesitas una autorización vigente de YouTube.', {
        kind: 'authorization'
      })
    }

    const url = new URL(`${YOUTUBE_API_BASE_URL}/${resource}`)

    for (const [key, value] of Object.entries(query)) {
      url.searchParams.set(key, value)
    }

    let response: Response

    try {
      const needsFreshData = resource === 'subscriptions' || resource === 'playlists' || Boolean(query.videoId)
        || (resource === 'playlistItems' && query.part === 'snippet')
      response = await fetcher(url, {
        method,
        mode: 'cors',
        cache: needsFreshData ? 'no-cache' : 'default',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${accessToken}`,
          ...(body ? { 'Content-Type': 'application/json' } : {})
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: requestOptions?.signal
      })
    } catch (error) {
      if (isAbortError(error) || requestOptions?.signal?.aborted) {
        throwAbort(requestOptions?.signal)
      }

      throw new YouTubeApiError('No se pudo contactar con YouTube.', {
        kind: 'network',
        cause: error
      })
    }

    throwIfAborted(requestOptions?.signal)

    if (!response.ok) {
      throw createResponseError(response.status, await readJson(response, requestOptions?.signal))
    }
    return response
  }

  async function setVideoLiked(videoId: string, liked: boolean, requestOptions?: YouTubeRequestOptions) {
    await send('POST', 'videos/rate', { id: videoId, rating: liked ? 'like' : 'none' }, requestOptions)
  }

  async function request(
    resource: string,
    query: Record<string, string>,
    requestOptions?: YouTubeRequestOptions
  ): Promise<YouTubeListResponse> {
    const response = await send('GET', resource, query, requestOptions)
    const body = await readJson(response, requestOptions?.signal)

    if (!isRecord(body) || !Array.isArray(body.items)) {
      throw new YouTubeApiError('YouTube devolvió una respuesta no válida.', {
        kind: 'invalid_response',
        status: response.status
      })
    }

    const nextPageToken = stringValue(body.nextPageToken)

    return {
      items: body.items,
      ...(nextPageToken ? { nextPageToken } : {})
    }
  }

  async function findPlaylists(requestOptions?: YouTubeRequestOptions) {
    const result: Record<VideoPlaylist, string[]> = { 'Podcasts': [], 'watch later - propia': [] }
    let pageToken: string | undefined
    do {
      const page = await request('playlists', {
        part: 'snippet', mine: 'true', maxResults: String(MAX_BATCH_SIZE),
        fields: 'nextPageToken,items(id,snippet/title)', ...(pageToken ? { pageToken } : {})
      }, requestOptions)
      for (const item of page.items) {
        if (!isRecord(item) || typeof item.id !== 'string' || !isRecord(item.snippet)) continue
        const title = stringValue(item.snippet.title)?.trim().toLowerCase()
        if (title === 'podcasts') result.Podcasts.push(item.id)
        if (title === 'watch later - propia') result['watch later - propia'].push(item.id)
      }
      pageToken = page.nextPageToken
    } while (pageToken)

    return result
  }

  async function playlistPage(playlistId: string, pageToken?: string, options?: YouTubeRequestOptions): Promise<CatalogPage> {
    const page = await request('playlistItems', {
      playlistId, part: 'snippet,contentDetails', maxResults: String(MAX_BATCH_SIZE),
      ...(pageToken && { pageToken })
    }, options)
    return {
      items: page.items.flatMap((item) => normalizeUploadReference(item, '') ?? []),
      nextPageToken: page.nextPageToken
    }
  }

  async function podcastEntries(playlistId: string, options?: YouTubeRequestOptions) {
    const entries: { id: string, videoId: string | null, title: string, position: number }[] = []
    const seen = new Set<string>()
    let pageToken: string | undefined
    do {
      const page = await request('playlistItems', {
        playlistId, part: 'snippet', maxResults: String(MAX_BATCH_SIZE),
        fields: 'nextPageToken,items(id,snippet(position,title,resourceId/videoId))', ...(pageToken && { pageToken })
      }, options)
      for (const item of page.items) {
        if (!isRecord(item) || !isRecord(item.snippet) || typeof item.id !== 'string' || seen.has(item.id)) continue
        const { position, title, resourceId } = item.snippet
        const videoId = isRecord(resourceId) ? stringValue(resourceId.videoId) : undefined
        entries.push({
          id: item.id, videoId: videoId ?? null, title: stringValue(title) ?? 'Episodio no disponible',
          position: typeof position === 'number' && Number.isSafeInteger(position) && position >= 0 ? position : entries.length
        })
        seen.add(item.id)
      }
      pageToken = page.nextPageToken
    } while (pageToken)
    return entries.sort((left, right) => left.position - right.position)
  }

  async function readPodcastPlaylist(playlistId: string, options?: YouTubeRequestOptions): Promise<PodcastPlaylist> {
    const entries = await podcastEntries(playlistId, options)
    const ids = entries.flatMap(({ videoId }) => videoId ?? [])
    const [videos, likes] = await Promise.all([listVideoDetails(ids, options), getVideoLikes(ids, options)])
    const byId = new Map(videos.map((video) => [video.id, video]))
    return {
      id: playlistId,
      entries: entries.map(({ id, videoId, title }) => {
        const video = videoId ? byId.get(videoId) ?? null : null
        return { id, videoId, title: video?.title ?? title, video, likedByMe: videoId ? likes.get(videoId) : undefined }
      })
    }
  }

  async function podcastPlaylist(options?: YouTubeRequestOptions) {
    const { Podcasts: playlists } = await findPlaylists(options)
    if (playlists.length > 1) throw new Error('Tienes varias listas llamadas «Podcasts». Dales nombres distintos para poder elegir la correcta.')
    return playlists[0] ? readPodcastPlaylist(playlists[0], options) : null
  }

  async function movePodcast(playlistId: string, itemId: string, destination: PodcastDestination, options?: YouTubeRequestOptions) {
    const entries = await podcastEntries(playlistId, options)
    const { from, to } = podcastMovePositions(entries, itemId, destination)
    const item = entries[from]!
    if (from !== to) {
      if (!item.videoId) throw new Error('YouTube no permite mover este episodio.')
      await send('PUT', 'playlistItems', { part: 'snippet' }, options, {
        id: item.id, snippet: { playlistId, position: entries[to]!.position, resourceId: { kind: 'youtube#video', videoId: item.videoId } }
      })
    }
    return readPodcastPlaylist(playlistId, options)
  }

  async function deletePlaylistItem(itemId: string, options?: YouTubeRequestOptions) {
    try {
      await send('DELETE', 'playlistItems', { id: itemId }, options)
    } catch (error) {
      if (!(error instanceof YouTubeApiError && error.status === 404 && error.reason === 'playlistItemNotFound')) throw error
    }
  }

  async function removeFromWatchLater(videoId: string, options?: YouTubeRequestOptions) {
    const matches = (await findPlaylists(options))['watch later - propia']
    if (matches.length > 1) throw new Error('Tienes varias listas «watch later - propia». Dales nombres distintos.')
    const playlistId = matches[0]
    if (!playlistId) return
    const entries = new Set<string>()
    let pageToken: string | undefined
    do {
      const page = await request('playlistItems', { playlistId, videoId, part: 'id', maxResults: '50', ...(pageToken && { pageToken }) }, options)
      for (const item of page.items) if (isRecord(item) && typeof item.id === 'string') entries.add(item.id)
      pageToken = page.nextPageToken
    } while (pageToken)
    for (const id of entries) await deletePlaylistItem(id, options)
  }

  async function addToPlaylist(title: VideoPlaylist, videoId: string, requestOptions?: YouTubeRequestOptions) {
    const matches = (await findPlaylists(requestOptions))[title]
    let [playlistId] = matches
    if (!playlistId && title === 'watch later - propia') {
      const response = await send('POST', 'playlists', { part: 'snippet,status' }, requestOptions, {
        snippet: { title }, status: { privacyStatus: 'private' }
      })
      const playlist = await readJson(response, requestOptions?.signal)
      if (!isRecord(playlist) || !stringValue(playlist.id)) {
        throw new YouTubeApiError('YouTube no confirmó la creación de la lista.', { kind: 'invalid_response' })
      }
      playlistId = stringValue(playlist.id)
    }
    if (!playlistId) throw new Error(`No se encontró la lista «${title}» en tu cuenta de YouTube.`)
    if (matches.length > 1) throw new Error(`Tienes varias listas llamadas «${title}». Dales nombres distintos para poder elegir la correcta.`)

    const existing = await request('playlistItems', {
      playlistId, videoId, part: 'id', maxResults: '1'
    }, requestOptions)
    if (!existing.items.length) {
      await send('POST', 'playlistItems', { part: 'snippet' }, requestOptions, {
        snippet: { playlistId, resourceId: { kind: 'youtube#video', videoId } }
      })
    }
  }

  async function getMyChannelId(
    requestOptions?: YouTubeRequestOptions
  ): Promise<string> {
    const response = await request('channels', {
      part: 'id',
      mine: 'true',
      maxResults: '1'
    }, requestOptions)
    const channelId = response.items
      .map((item) => isRecord(item) ? stringValue(item.id) : undefined)
      .find(Boolean)

    if (!channelId) {
      throw new YouTubeApiError('La cuenta autorizada no tiene un canal de YouTube identificable.', {
        kind: 'invalid_response'
      })
    }

    return channelId
  }

  async function listMySubscriptions(
    requestOptions?: YouTubeRequestOptions
  ): Promise<SubscribedChannel[]> {
    const subscriptions = new Map<string, SubscribedChannel>()
    let pageToken: string | undefined

    do {
      const response = await request('subscriptions', {
        part: 'snippet',
        mine: 'true',
        maxResults: String(MAX_BATCH_SIZE),
        ...(pageToken ? { pageToken } : {})
      }, requestOptions)

      for (const item of response.items) {
        const channel = normalizeSubscription(item)

        if (channel && !subscriptions.has(channel.id)) {
          subscriptions.set(channel.id, channel)
        }
      }

      pageToken = response.nextPageToken
    } while (pageToken)

    throwIfAborted(requestOptions?.signal)
    return [...subscriptions.values()]
  }

  async function listRecentUploads(
    channelIds: string[],
    publishedAfter: string,
    requestOptions?: YouTubeRequestOptions
  ): Promise<YouTubeUploadReference[]> {
    const publishedAfterTime = parseRequiredDate(publishedAfter, 'El límite temporal no es válido.')
    const nowTime = now().getTime()

    if (!Number.isFinite(nowTime)) {
      throw new YouTubeApiError('El reloj usado para consultar YouTube no es válido.', {
        kind: 'invalid_response'
      })
    }

    const playlists = await listUploadPlaylists(uniqueNonEmpty(channelIds), requestOptions)
    const uploads = new Map<string, YouTubeUploadReference>()

    for (const playlist of playlists) {
      let pageToken: string | undefined
      let reachedOlderUpload = false

      do {
        const response = await request('playlistItems', {
          part: 'snippet,contentDetails',
          playlistId: playlist.playlistId,
          maxResults: String(MAX_BATCH_SIZE),
          ...(pageToken ? { pageToken } : {})
        }, requestOptions)

        for (const item of response.items) {
          const upload = normalizeUploadReference(item, playlist.channelId)

          if (!upload) {
            continue
          }

          const publishedTime = new Date(upload.publishedAt).getTime()

          if (publishedTime < publishedAfterTime) {
            reachedOlderUpload = true
            continue
          }

          if (publishedTime <= nowTime && !uploads.has(upload.id)) {
            uploads.set(upload.id, upload)
          }
        }

        pageToken = reachedOlderUpload ? undefined : response.nextPageToken
      } while (pageToken)
    }

    throwIfAborted(requestOptions?.signal)
    return [...uploads.values()].toSorted(
      (left, right) => new Date(right.publishedAt).getTime() - new Date(left.publishedAt).getTime()
    )
  }

  async function listUploadPlaylists(
    channelIds: string[],
    requestOptions?: YouTubeRequestOptions
  ): Promise<UploadPlaylist[]> {
    const playlists: UploadPlaylist[] = []

    for (const channelBatch of batches(channelIds, MAX_BATCH_SIZE)) {
      const response = await request('channels', {
        part: 'snippet,contentDetails',
        id: channelBatch.join(','),
        maxResults: String(MAX_BATCH_SIZE)
      }, requestOptions)

      for (const item of response.items) {
        const playlist = normalizeUploadPlaylist(item)

        if (playlist) {
          playlists.push(playlist)
        }
      }
    }

    return playlists
  }

  async function getVideoLikes(
    videoIds: string[],
    requestOptions?: YouTubeRequestOptions
  ): Promise<Map<string, boolean>> {
    const likes = new Map<string, boolean>()

    for (const batch of batches(uniqueNonEmpty(videoIds), MAX_BATCH_SIZE)) {
      const response = await request('videos/getRating', { id: batch.join(',') }, requestOptions)

      for (const item of response.items) {
        if (!isRecord(item) || typeof item.videoId !== 'string') {
          continue
        }
        if (item.rating === 'like' || item.rating === 'dislike' || item.rating === 'none') {
          likes.set(item.videoId, item.rating === 'like')
        }
      }
    }

    return likes
  }

  async function getVerticalReference(videoIds: string[], requestOptions?: YouTubeRequestOptions): Promise<VerticalLike | null> {
    const candidates = new Set(uniqueNonEmpty(videoIds))
    if (!candidates.size) return null

    // A fresh rating lookup lets us stop paging as soon as all eligible likes are accounted for.
    // Missing ratings remain candidates. Only the playlist provides the time of the vote.
    try {
      const ratings = await getVideoLikes([...candidates], requestOptions)
      for (const [id, liked] of ratings) if (!liked) candidates.delete(id)
    } catch (error) {
      if (!(error instanceof YouTubeApiError) || error.kind !== 'request' || error.status === 403) throw error
    }
    if (!candidates.size) return null

    const likes = await listVerticalLikes([...candidates], requestOptions)
    return likes.reduce<VerticalLike | null>((latest, like) => !latest || like.likedAt > latest.likedAt ? like : latest, null)
  }

  async function listVerticalLikes(videoIds: string[], requestOptions?: YouTubeRequestOptions): Promise<VerticalLike[]> {
    const candidates = new Set(uniqueNonEmpty(videoIds))
    if (!candidates.size) return []
    const account = await request('channels', {
      part: 'contentDetails', mine: 'true', fields: 'items(contentDetails/relatedPlaylists/likes)'
    }, requestOptions)
    const channel = account.items[0]
    const details = isRecord(channel) && channel.contentDetails
    const playlists = isRecord(details) && details.relatedPlaylists
    const playlistId = isRecord(playlists) && stringValue(playlists.likes)
    if (!playlistId) throw new YouTubeApiError('No se pudo identificar la lista de «Me gusta».', { kind: 'invalid_response' })

    const likes: VerticalLike[] = []
    let pageToken: string | undefined
    do {
      const page = await request('playlistItems', {
        part: 'snippet', playlistId, maxResults: String(MAX_BATCH_SIZE),
        fields: 'nextPageToken,items(snippet(publishedAt,resourceId/videoId))',
        ...(pageToken ? { pageToken } : {})
      }, requestOptions)
      for (const item of page.items) {
        if (!isRecord(item) || !isRecord(item.snippet) || !isRecord(item.snippet.resourceId)) continue
        const id = stringValue(item.snippet.resourceId.videoId)
        if (!id || !candidates.delete(id)) continue
        const likedAt = normalizeIsoDate(item.snippet.publishedAt)
        if (!likedAt) throw new YouTubeApiError('Falta la fecha de un «Me gusta».', { kind: 'invalid_response' })
        likes.push({ id, likedAt })
      }
      pageToken = page.nextPageToken
    } while (pageToken && candidates.size)
    return likes
  }

  async function listVideoDetails(
    videoIds: string[],
    requestOptions?: YouTubeRequestOptions
  ): Promise<PublishedVideo[]> {
    const videos = new Map<string, PublishedVideo>()
    const nowTime = now().getTime()

    if (!Number.isFinite(nowTime)) {
      throw new YouTubeApiError('El reloj usado para consultar YouTube no es válido.', {
        kind: 'invalid_response'
      })
    }

    for (const videoBatch of batches(uniqueNonEmpty(videoIds), MAX_BATCH_SIZE)) {
      const response = await request('videos', {
        part: 'snippet,contentDetails,liveStreamingDetails,player',
        maxHeight: '720',
        id: videoBatch.join(','),
        maxResults: String(MAX_BATCH_SIZE)
      }, requestOptions)

      for (const item of response.items) {
        const video = normalizeVideo(item)

        if (
          video &&
          new Date(video.publishedAt).getTime() <= nowTime &&
          !videos.has(video.id)
        ) {
          videos.set(video.id, video)
        }
      }
    }

    throwIfAborted(requestOptions?.signal)
    return [...videos.values()]
  }

  return {
    getMyChannelId,
    findPlaylists,
    listUploadPlaylists,
    playlistPage,
    podcastPlaylist,
    movePodcast,
    removePodcast: deletePlaylistItem,
    removeFromWatchLater,
    setVideoLiked,
    addToPlaylist,
    listMySubscriptions,
    listRecentUploads,
    getVideoLikes,
    getVerticalReference,
    listVerticalLikes,
    listVideoDetails
  }
}

function normalizeSubscription(value: unknown): SubscribedChannel | null {
  if (!isRecord(value) || !isRecord(value.snippet)) {
    return null
  }

  const snippet = value.snippet
  const channelId = isRecord(snippet.resourceId)
    ? stringValue(snippet.resourceId.channelId)
    : undefined
  const title = stringValue(snippet.title)
  const avatarUrl = thumbnailUrl(snippet.thumbnails)

  if (!channelId || !title || !avatarUrl) {
    return null
  }

  return {
    id: channelId,
    title,
    avatarUrl,
    url: `https://www.youtube.com/channel/${encodeURIComponent(channelId)}`
  }
}

function normalizeUploadPlaylist(value: unknown): UploadPlaylist | null {
  if (!isRecord(value) || !isRecord(value.contentDetails)) {
    return null
  }

  const channelId = stringValue(value.id)
  const playlistId = isRecord(value.contentDetails.relatedPlaylists)
    ? stringValue(value.contentDetails.relatedPlaylists.uploads)
    : undefined

  return channelId && playlistId ? { channelId, playlistId } : null
}

function normalizeUploadReference(
  value: unknown,
  fallbackChannelId: string
): YouTubeUploadReference | null {
  if (!isRecord(value)) {
    return null
  }

  const snippet = isRecord(value.snippet) ? value.snippet : undefined
  const contentDetails = isRecord(value.contentDetails) ? value.contentDetails : undefined
  const idFromContent = contentDetails ? stringValue(contentDetails.videoId) : undefined
  const idFromSnippet = snippet && isRecord(snippet.resourceId)
    ? stringValue(snippet.resourceId.videoId)
    : undefined
  const publishedAt = normalizeIsoDate(
    contentDetails?.videoPublishedAt ?? snippet?.publishedAt
  )
  const channelId = snippet ? stringValue(snippet.videoOwnerChannelId) : undefined

  if (!(idFromContent ?? idFromSnippet) || !publishedAt) {
    return null
  }

  return {
    id: (idFromContent ?? idFromSnippet)!,
    channelId: channelId ?? fallbackChannelId,
    publishedAt
  }
}

function normalizeVideo(value: unknown): PublishedVideo | null {
  if (!isRecord(value) || !isRecord(value.snippet) || !isRecord(value.contentDetails)) {
    return null
  }

  const id = stringValue(value.id)
  const title = stringValue(value.snippet.title)
  const channelId = stringValue(value.snippet.channelId)
  const publishedAt = normalizeIsoDate(value.snippet.publishedAt)
  const durationIso = stringValue(value.contentDetails.duration)
  const imageUrl = thumbnailUrl(value.snippet.thumbnails)

  if (!id || !title || !channelId || !publishedAt || !durationIso || !imageUrl) {
    return null
  }

  let durationSeconds: number

  try {
    durationSeconds = parseYouTubeDurationToSeconds(durationIso)
  } catch {
    return null
  }

  const player = isRecord(value.player) ? value.player : undefined
  const height = Number(player?.embedHeight)
  const width = Number(player?.embedWidth)
  let orientation: PublishedVideo['orientation'] = 'unknown'
  if (Number.isFinite(height) && height > 0 && Number.isFinite(width) && width > 0) {
    orientation = height === width ? 'square' : height > width ? 'vertical' : 'horizontal'
  }
  const liveStreamingDetails = isRecord(value.liveStreamingDetails)
    ? value.liveStreamingDetails
    : undefined
  const liveStatus = normalizeLiveStatus(
    stringValue(value.snippet.liveBroadcastContent),
    liveStreamingDetails
  )
  const scheduledStartTime = normalizeIsoDate(liveStreamingDetails?.scheduledStartTime)
  const actualStartTime = normalizeIsoDate(liveStreamingDetails?.actualStartTime)
  const actualEndTime = normalizeIsoDate(liveStreamingDetails?.actualEndTime)

  return {
    id,
    channelId,
    title,
    publishedAt,
    durationIso,
    durationSeconds,
    orientation,
    channelTitle: stringValue(value.snippet.channelTitle),
    thumbnailUrl: imageUrl,
    url: `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`,
    liveStatus,
    ...(scheduledStartTime ? { scheduledStartTime } : {}),
    ...(actualStartTime ? { actualStartTime } : {}),
    ...(actualEndTime ? { actualEndTime } : {})
  }
}

function normalizeLiveStatus(
  snippetStatus: string | undefined,
  details: Record<string, unknown> | undefined
): YouTubeLiveStatus {
  if (snippetStatus === 'live' || snippetStatus === 'upcoming') {
    return snippetStatus
  }

  if (normalizeIsoDate(details?.actualEndTime)) {
    return 'completed'
  }

  if (normalizeIsoDate(details?.actualStartTime)) return 'live'
  if (normalizeIsoDate(details?.scheduledStartTime)) return 'upcoming'
  return details ? 'broadcast' : 'none'
}

function thumbnailUrl(value: unknown): string | undefined {
  if (!isRecord(value)) {
    return undefined
  }

  for (const size of ['maxres', 'standard', 'high', 'medium', 'default']) {
    const thumbnail = value[size]

    if (isRecord(thumbnail)) {
      const url = stringValue(thumbnail.url)

      if (url) {
        return url
      }
    }
  }

  return undefined
}

async function readJson(response: Response, signal?: AbortSignal): Promise<unknown> {
  try {
    const body: unknown = await response.json()
    throwIfAborted(signal)
    return body
  } catch (error) {
    if (isAbortError(error) || signal?.aborted) {
      throwAbort(signal)
    }

    throw new YouTubeApiError('YouTube devolvió una respuesta que no se puede leer.', {
      kind: 'invalid_response',
      status: response.status,
      cause: error
    })
  }
}

function createResponseError(status: number, body: unknown): YouTubeApiError {
  const apiError = isRecord(body) && isRecord(body.error) ? body.error : undefined
  const message = stringValue(apiError?.message)
  const errors = Array.isArray(apiError?.errors) ? apiError.errors : []
  const firstError = errors.find(isRecord)
  const reason = firstError ? stringValue(firstError.reason) : undefined
  const kind: YouTubeApiErrorKind = status === 401
    ? 'authorization'
    : status === 403 && isQuotaReason(reason)
      ? 'quota'
      : 'request'

  return new YouTubeApiError(
    message ? `YouTube rechazó la petición: ${message}` : `YouTube rechazó la petición (${status}).`,
    { kind, status, ...(reason ? { reason } : {}) }
  )
}

function isQuotaReason(reason?: string): boolean {
  return reason === 'quotaExceeded' || reason === 'dailyLimitExceeded' || reason === 'rateLimitExceeded'
}

function uniqueNonEmpty(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))]
}

function batches<T>(values: T[], batchSize: number): T[][] {
  const result: T[][] = []

  for (let index = 0; index < values.length; index += batchSize) {
    result.push(values.slice(index, index + batchSize))
  }

  return result
}

function parseRequiredDate(value: string, message: string): number {
  const timestamp = new Date(value).getTime()

  if (!Number.isFinite(timestamp)) {
    throw new YouTubeApiError(message, { kind: 'invalid_response' })
  }

  return timestamp
}

function normalizeIsoDate(value: unknown): string | undefined {
  const date = stringValue(value)

  if (!date) {
    return undefined
  }

  const timestamp = new Date(date).getTime()
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : undefined
}

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throwAbort(signal)
  }
}

function throwAbort(signal?: AbortSignal): never {
  if (signal?.reason instanceof Error) {
    throw signal.reason
  }

  throw new DOMException('The operation was aborted.', 'AbortError')
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError'
}
