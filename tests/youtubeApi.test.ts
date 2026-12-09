import { describe, expect, it, vi } from 'vitest'
import {
  createYouTubeApiClient,
  YouTubeApiError
} from '../app/lib/youtubeApi'

const now = new Date('2026-09-19T12:00:00.000Z')
const cutoff = new Date('2026-08-20T12:00:00.000Z').toISOString()

describe('YouTube Data API client', () => {
  it('removes only matching entries from the custom watch-later playlist, including duplicates', async () => {
    const deleted: string[] = []
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input))
      if (url.pathname.endsWith('/playlists')) return jsonResponse({ items: [
        { id: 'my-saved', snippet: { title: 'watch later - propia' } }, { id: 'my-podcasts', snippet: { title: 'Podcasts' } }
      ] })
      if (init?.method === 'DELETE') {
        deleted.push(url.searchParams.get('id')!)
        return new Response(null, { status: 204 })
      }
      expect(url.searchParams.get('playlistId')).toBe('my-saved')
      expect(url.searchParams.get('videoId')).toBe('selected')
      return jsonResponse({ items: [{ id: 'entry-one' }, { id: 'entry-two' }] })
    })
    await createClient(fetcher).removeFromWatchLater('selected')
    expect(deleted).toEqual(['entry-one', 'entry-two'])
  })

  it('loads the stable channel ID for the authorized account', async () => {
    const fetcher = vi.fn(async () => jsonResponse({ items: [{ id: 'owner-channel-id' }] }))
    const client = createClient(fetcher)

    await expect(client.getMyChannelId()).resolves.toBe('owner-channel-id')
    const url = new URL(String(fetcher.mock.calls[0]?.[0]))
    expect(url.pathname).toBe('/youtube/v3/channels')
    expect(url.searchParams.get('mine')).toBe('true')
    expect(url.searchParams.get('part')).toBe('id')
  })

  it('paginates all subscriptions with maxResults 50 and bearer authorization', async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = new URL(String(input))

      if (url.searchParams.get('pageToken') === 'second-page') {
        return jsonResponse({
          items: [subscriptionItem('channel-2', 'Channel Two')]
        })
      }

      return jsonResponse({
        items: [subscriptionItem('channel-1', 'Channel One')],
        nextPageToken: 'second-page'
      })
    })
    const client = createClient(fetcher)

    const subscriptions = await client.listMySubscriptions()

    expect(subscriptions.map((channel) => channel.id)).toEqual(['channel-1', 'channel-2'])
    expect(subscriptions[0]).toEqual({
      id: 'channel-1',
      title: 'Channel One',
      avatarUrl: 'https://example.com/channel-1.jpg',
      url: 'https://www.youtube.com/channel/channel-1'
    })
    expect(fetcher).toHaveBeenCalledTimes(2)

    for (const [input, init] of fetcher.mock.calls) {
      const url = new URL(String(input))
      const headers = new Headers(init?.headers)

      expect(url.pathname).toBe('/youtube/v3/subscriptions')
      expect(init?.cache).toBe('no-cache')
      expect(url.searchParams.get('part')).toBe('snippet')
      expect(url.searchParams.get('mine')).toBe('true')
      expect(url.searchParams.get('maxResults')).toBe('50')
      expect(url.searchParams.has('key')).toBe(false)
      expect(init?.mode).toBe('cors')
      expect(headers.get('Authorization')).toBe('Bearer memory-token')
    }
  })

  it('batches channel lookups at 50 IDs and visits every uploads playlist', async () => {
    const channelIds = Array.from({ length: 51 }, (_, index) => `channel-${index}`)
    const channelRequestSizes: number[] = []
    const visitedPlaylists: string[] = []
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input))

      if (url.pathname.endsWith('/channels')) {
        const ids = url.searchParams.get('id')?.split(',') ?? []
        channelRequestSizes.push(ids.length)
        return jsonResponse({ items: ids.map(channelItem) })
      }

      visitedPlaylists.push(url.searchParams.get('playlistId') ?? '')
      return jsonResponse({ items: [] })
    })
    const client = createClient(fetcher)

    await client.listRecentUploads(channelIds, cutoff)

    expect(channelRequestSizes).toEqual([50, 1])
    expect(visitedPlaylists).toHaveLength(51)
    expect(new Set(visitedPlaylists).size).toBe(51)
  })

  it('paginates uploads until older than inclusive cutoff, deduplicating and excluding future items', async () => {
    const playlistCalls = new Map<string, number>()
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input))

      if (url.pathname.endsWith('/channels')) {
        return jsonResponse({
          items: [channelItem('channel-a'), channelItem('channel-b')]
        })
      }

      const playlistId = url.searchParams.get('playlistId') ?? ''
      playlistCalls.set(playlistId, (playlistCalls.get(playlistId) ?? 0) + 1)

      if (playlistId === 'uploads-channel-a' && !url.searchParams.has('pageToken')) {
        return jsonResponse({
          items: [
            uploadItem('future', 'channel-a', '2026-09-20T00:00:00.000Z'),
            uploadItem('recent', 'channel-a', '2026-09-18T00:00:00.000Z')
          ],
          nextPageToken: 'a-page-2'
        })
      }

      if (playlistId === 'uploads-channel-a') {
        return jsonResponse({
          items: [
            uploadItem('boundary', 'channel-a', cutoff),
            uploadItem('too-old', 'channel-a', '2026-08-20T11:59:59.000Z')
          ],
          nextPageToken: 'must-not-be-requested'
        })
      }

      return jsonResponse({
        items: [
          uploadItem('recent', 'channel-a', '2026-09-18T00:00:00.000Z'),
          uploadItem('second-channel', 'channel-b', '2026-09-10T00:00:00.000Z')
        ]
      })
    })
    const client = createClient(fetcher)

    const uploads = await client.listRecentUploads(['channel-a', 'channel-b'], cutoff)

    expect(uploads.map((upload) => upload.id)).toEqual([
      'recent',
      'second-channel',
      'boundary'
    ])
    expect(playlistCalls.get('uploads-channel-a')).toBe(2)
    expect(playlistCalls.get('uploads-channel-b')).toBe(1)
  })

  it('batches video details and normalizes live metadata while skipping unusable results', async () => {
    const ids = Array.from({ length: 51 }, (_, index) => `video-${index}`)
    const videoRequestSizes: number[] = []
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input))
      const requestedIds = url.searchParams.get('id')?.split(',') ?? []
      videoRequestSizes.push(requestedIds.length)

      if (requestedIds.includes('video-0')) {
        return jsonResponse({
          items: [
            videoItem('video-0', {
              liveBroadcastContent: 'live',
              liveStreamingDetails: {
                scheduledStartTime: '2026-09-19T10:00:00Z',
                actualStartTime: '2026-09-19T10:05:00Z'
              }
            }),
            videoItem('video-1', {
              liveStreamingDetails: {
                actualStartTime: '2026-09-18T10:00:00Z',
                actualEndTime: '2026-09-18T11:00:00Z'
              }
            }),
            videoItem('future-video', { publishedAt: '2026-09-20T00:00:00Z' }),
            { id: 'private-without-details', snippet: { title: 'Private video' } }
          ]
        })
      }

      return jsonResponse({
        items: [videoItem('video-50', { liveBroadcastContent: 'upcoming' })]
      })
    })
    const client = createClient(fetcher)

    const videos = await client.listVideoDetails([...ids, 'future-video', 'private-without-details'])

    expect(videoRequestSizes).toEqual([50, 3])
    expect(videos.map((video) => video.id)).toEqual(['video-0', 'video-1', 'video-50'])
    expect(videos[0]).toMatchObject({
      durationIso: 'PT1H2M3S',
      durationSeconds: 3723,
      liveStatus: 'live',
      scheduledStartTime: '2026-09-19T10:00:00.000Z',
      actualStartTime: '2026-09-19T10:05:00.000Z',
      thumbnailUrl: 'https://example.com/video-0.jpg',
      url: 'https://www.youtube.com/watch?v=video-0'
    })
    expect(videos[1]).toMatchObject({
      liveStatus: 'completed',
      actualEndTime: '2026-09-18T11:00:00.000Z'
    })
    expect(videos[2].liveStatus).toBe('upcoming')
  })

  it('requests scaled player dimensions and accepts only strictly portrait players', async () => {
    const shapes = [{ embedWidth: '405', embedHeight: '720' }, { embedWidth: 720, embedHeight: 720 },
      { embedWidth: 1280, embedHeight: 720 }, {}, { embedWidth: 0, embedHeight: 720 }]
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const query = new URL(String(input)).searchParams
      expect(query.get('part')?.split(',')).toContain('player')
      expect(query.has('maxHeight')).toBe(true)
      return jsonResponse({ items: shapes.map((player, i) => ({ ...videoItem(String(i)), player })) })
    })
    const videos = await createClient(fetcher).listVideoDetails(shapes.map((_, i) => String(i)))
    expect(videos.map((video) => video.orientation)).toEqual(['vertical', 'square', 'horizontal', 'unknown', 'unknown'])
  })

  it('uses the time added to Liked videos across pages, including eligible videos with unknown ratings', async () => {
    const pages: string[] = []
    const item = (id: string, likedAt: string) => ({ snippet: { publishedAt: likedAt, resourceId: { videoId: id } } })
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input))
      if (url.pathname.endsWith('/getRating')) return jsonResponse({ items: [{ videoId: 'later-publication', rating: 'like' }] })
      if (url.pathname.endsWith('/channels')) return jsonResponse({ items: [{ contentDetails: { relatedPlaylists: { likes: 'LL-owner' } } }] })
      expect(url.searchParams.get('playlistId')).toBe('LL-owner')
      pages.push(url.searchParams.get('pageToken') ?? 'first')
      return url.searchParams.has('pageToken')
        ? jsonResponse({ items: [item('e2sUEzgvOxs', '2026-11-30T09:00:00Z')], nextPageToken: 'unused' })
        : jsonResponse({ items: [item('outside-queue', '2026-11-30T12:00:00Z'), item('later-publication', '2026-11-29T08:00:00Z')], nextPageToken: 'second' })
    })
    await expect(createClient(fetcher).getVerticalReference(['later-publication', 'e2sUEzgvOxs']))
      .resolves.toEqual({ id: 'e2sUEzgvOxs', likedAt: '2026-11-30T09:00:00.000Z' })
    expect(pages).toEqual(['first', 'second'])
  })

  it('creates a private watch later playlist and retries a saved video without duplicating it', async () => {
    const writes: unknown[] = []
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input))
      const playlists = url.pathname.endsWith('/playlists')
      if (init?.method === 'POST') {
        writes.push(JSON.parse(String(init.body)))
        return jsonResponse({ id: playlists ? 'own-list' : 'saved' })
      }
      if (playlists) {
        expect(url.searchParams.get('mine')).toBe('true')
        return jsonResponse({ items: writes.length ? [{ id: 'own-list', snippet: { title: 'watch later - propia' } }] : [] })
      }
      expect(url.searchParams.get('videoId')).toBe('video-1')
      expect(url.searchParams.get('playlistId')).toBe('own-list')
      return jsonResponse({ items: writes.length === 2 ? [{ id: 'saved' }] : [] })
    })
    const client = createClient(fetcher)
    await client.addToPlaylist('watch later - propia', 'video-1')
    await client.addToPlaylist('watch later - propia', 'video-1')
    expect(writes).toEqual([
      { snippet: { title: 'watch later - propia' }, status: { privacyStatus: 'private' } },
      { snippet: { playlistId: 'own-list', resourceId: { kind: 'youtube#video', videoId: 'video-1' } } }
    ])
  })

  it('uses the existing Podcasts playlist across pages and reports a missing list before writing', async () => {
    const writes: unknown[] = []
    let available = true
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input))
      if (url.pathname.endsWith('/playlists')) {
        if (!url.searchParams.has('pageToken')) return jsonResponse({ items: [], nextPageToken: 'two' })
        return jsonResponse({ items: available ? [{ id: 'pod-list', snippet: { title: 'podcasts' } }] : [] })
      }
      if (init?.method === 'POST') writes.push(JSON.parse(String(init.body)))
      return jsonResponse({ items: [] })
    })
    const client = createClient(fetcher)
    await client.addToPlaylist('Podcasts', 'episode')
    available = false
    await expect(client.addToPlaylist('Podcasts', 'other')).rejects.toThrow(/No se encontró/)
    expect(writes).toEqual([{ snippet: { playlistId: 'pod-list', resourceId: { kind: 'youtube#video', videoId: 'episode' } } }])
  })

  it('reads ratings and moves or removes only the selected entry when a podcast appears twice', async () => {
    const playlist = [
      { id: 'one', videoId: 'episode', title: 'Episodio' },
      { id: 'private', videoId: 'unavailable', title: 'Vídeo privado' },
      { id: 'two', videoId: 'episode', title: 'Episodio' }
    ]
    const writes: unknown[] = []
    const removals: string[] = []
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input))
      if (url.pathname.endsWith('/playlists')) return jsonResponse({ items: [{ id: 'pod-list', snippet: { title: 'Podcasts' } }] })
      if (url.pathname.endsWith('/getRating')) {
        expect(url.searchParams.get('id')).toBe('episode,unavailable')
        return jsonResponse({ items: [{ videoId: 'episode', rating: 'like' }] })
      }
      if (init?.method === 'DELETE') {
        expect(url.pathname).toBe('/youtube/v3/playlistItems')
        const id = url.searchParams.get('id')!
        removals.push(id)
        const index = playlist.findIndex((entry) => entry.id === id)
        if (index === -1) return jsonResponse({ error: { errors: [{ reason: 'playlistItemNotFound' }] } }, 404)
        playlist.splice(index, 1)
        return new Response(null, { status: 204 })
      }
      if (url.pathname.endsWith('/videos')) return jsonResponse({ items: [videoItem('episode')] })
      if (init?.method === 'PUT') {
        const body = JSON.parse(String(init.body))
        writes.push(body)
        const index = playlist.findIndex(({ id }) => id === body.id)
        playlist.splice(body.snippet.position, 0, playlist.splice(index, 1)[0]!)
        return jsonResponse(body)
      }
      const items = playlist.map(({ id, videoId, title }, position) => ({ id, snippet: { title, position, resourceId: { videoId } } }))
      return url.searchParams.has('pageToken')
        ? jsonResponse({ items: [items[1], items[2]] })
        : jsonResponse({ items: [items[0]], nextPageToken: 'next' })
    })
    const client = createClient(fetcher)
    const initial = await client.podcastPlaylist()
    expect(initial?.entries.map(({ id }) => id)).toEqual(['one', 'private', 'two'])
    expect(initial?.entries.map(({ likedByMe }) => likedByMe)).toEqual([true, undefined, true])
    expect(initial?.entries[1]).toMatchObject({ title: 'Vídeo privado', video: null })

    expect((await client.movePodcast('pod-list', 'two', 'first')).entries.map(({ id }) => id)).toEqual(['two', 'one', 'private'])
    await client.movePodcast('pod-list', 'two', 'first')
    expect((await client.movePodcast('pod-list', 'two', { before: null })).entries.map(({ id }) => id)).toEqual(['one', 'private', 'two'])
    expect(writes).toEqual([0, 2].map((position) => ({
      id: 'two', snippet: { playlistId: 'pod-list', position, resourceId: { kind: 'youtube#video', videoId: 'episode' } }
    })))

    await client.removePodcast('two')
    await client.removePodcast('two')
    expect(removals).toEqual(['two', 'two'])
    expect(playlist.map(({ id }) => id)).toEqual(['one', 'private'])
  })

  it.each([[true, 'like'], [false, 'none']] as const)('sets liked to %s using the YouTube rating %s', async (liked, rating) => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }))
    await createClient(fetcher).setVideoLiked('vertical', liked)
    const [input, init] = fetcher.mock.calls[0]!
    const url = new URL(String(input))
    expect(init?.method).toBe('POST')
    expect(url.pathname).toBe('/youtube/v3/videos/rate')
    expect(Object.fromEntries(url.searchParams)).toEqual({ id: 'vertical', rating })
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer memory-token')
  })

  it('reads account likes in deduplicated batches and keeps missing ratings unknown', async () => {
    const ids = Array.from({ length: 51 }, (_, index) => `video-${index}`)
    const batches: string[][] = []
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input))
      expect(url.pathname).toBe('/youtube/v3/videos/getRating')
      batches.push(url.searchParams.get('id')!.split(','))
      return jsonResponse({ items: [
        { videoId: 'video-0', rating: 'like' },
        { videoId: 'video-1', rating: 'dislike' },
        { videoId: 'video-2', rating: 'none' },
        { videoId: 'video-3', rating: 'unspecified' }
      ] })
    })
    const likes = await createClient(fetcher).getVideoLikes([...ids, ids[0]!])

    expect(batches).toEqual([ids.slice(0, 50), ids.slice(50)])
    expect([...likes]).toEqual([['video-0', true], ['video-1', false], ['video-2', false]])
  })

  it('rejects an aborted request even when the fetcher resolves late', async () => {
    let resolveResponse: ((response: Response) => void) | undefined
    const fetcher = vi.fn(() => new Promise<Response>((resolve) => {
      resolveResponse = resolve
    }))
    const client = createClient(fetcher)
    const controller = new AbortController()

    const result = client.listMySubscriptions({ signal: controller.signal })
    controller.abort()
    resolveResponse?.(jsonResponse({ items: [subscriptionItem('late', 'Late')] }))

    await expect(result).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('returns useful authorization, quota and invalid-response errors', async () => {
    const disconnectedClient = createYouTubeApiClient({
      getAccessToken: () => null,
      fetcher: vi.fn()
    })

    await expect(disconnectedClient.listMySubscriptions()).rejects.toMatchObject({
      name: 'YouTubeApiError',
      kind: 'authorization'
    })

    const quotaClient = createClient(vi.fn(async () => jsonResponse({
      error: {
        message: 'Quota exceeded',
        errors: [{ reason: 'quotaExceeded' }]
      }
    }, 403)))

    await expect(quotaClient.listMySubscriptions()).rejects.toMatchObject({
      name: 'YouTubeApiError',
      kind: 'quota',
      status: 403,
      reason: 'quotaExceeded'
    })

    const invalidClient = createClient(vi.fn(async () => jsonResponse({ pageInfo: {} })))

    await expect(invalidClient.listMySubscriptions()).rejects.toBeInstanceOf(YouTubeApiError)
    await expect(invalidClient.listMySubscriptions()).rejects.toMatchObject({
      kind: 'invalid_response'
    })
  })
})

function createClient(fetcher: typeof fetch) {
  return createYouTubeApiClient({
    getAccessToken: () => 'memory-token',
    fetcher,
    now: () => new Date(now)
  })
}

function subscriptionItem(channelId: string, title: string) {
  return {
    snippet: {
      title,
      resourceId: { channelId },
      thumbnails: {
        high: { url: `https://example.com/${channelId}.jpg` }
      }
    }
  }
}

function channelItem(channelId: string) {
  return {
    id: channelId,
    snippet: { title: channelId },
    contentDetails: {
      relatedPlaylists: { uploads: `uploads-${channelId}` }
    }
  }
}

function uploadItem(id: string, channelId: string, publishedAt: string) {
  return {
    snippet: {
      publishedAt,
      videoOwnerChannelId: channelId,
      resourceId: { videoId: id }
    },
    contentDetails: {
      videoId: id,
      videoPublishedAt: publishedAt
    }
  }
}

function videoItem(
  id: string,
  overrides: {
    publishedAt?: string
    liveBroadcastContent?: string
    liveStreamingDetails?: Record<string, string>
  } = {}
) {
  return {
    id,
    snippet: {
      channelId: 'channel-a',
      title: `Title ${id}`,
      publishedAt: overrides.publishedAt ?? '2026-09-18T08:00:00Z',
      liveBroadcastContent: overrides.liveBroadcastContent ?? 'none',
      thumbnails: {
        high: { url: `https://example.com/${id}.jpg` }
      }
    },
    contentDetails: { duration: 'PT1H2M3S' },
    ...(overrides.liveStreamingDetails
      ? { liveStreamingDetails: overrides.liveStreamingDetails }
      : {})
  }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  })
}
