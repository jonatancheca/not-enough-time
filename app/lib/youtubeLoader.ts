import { normalizeYouTubeSyncError, type YouTubeSnapshotLoader } from './youtubeSync'
import type { YouTubeClient } from './youtubeTypes'
import { WATCHLOAD_WINDOWS } from './watchload'
import { getVerticalVideos } from './verticalQueue'

const LOAD_CONCURRENCY = 4

export interface YouTubeLoaderOptions {
  getClient: () => YouTubeClient
  now?: () => Date
}

export async function loadYouTubeAccountId(
  client: YouTubeClient,
  signal?: AbortSignal
): Promise<string> {
  return client.getMyChannelId({ signal })
}

export function createYouTubeSnapshotLoader(
  options: YouTubeLoaderOptions
): YouTubeSnapshotLoader {
  const now = options.now ?? (() => new Date())

  return async ({ previous, signal, channelIds }) => {
    const client = options.getClient()
    const subscriptions = channelIds
      ? previous?.subscriptions ?? []
      : await client.listMySubscriptions({ signal })
    const requestedChannelIds = channelIds ?? subscriptions.map((channel) => channel.id)
    const publishedAfter = new Date(
      now().getTime() - WATCHLOAD_WINDOWS.month * 1000
    ).toISOString()
    const channels = await mapWithConcurrency(
      requestedChannelIds,
      LOAD_CONCURRENCY,
      async (channelId) => {
        try {
          const uploads = await client.listRecentUploads([channelId], publishedAfter, { signal })
          const videos = uploads.length > 0
            ? await client.listVideoDetails(uploads.map((video) => video.id), { signal })
            : []

          return {
            channelId,
            videos: videos.filter((video) => video.channelId === channelId)
          }
        } catch (error) {
          if (signal.aborted) {
            throw signal.reason ?? new DOMException('The operation was aborted.', 'AbortError')
          }

          return { channelId, error }
        }
      }
    )

    const videos = channels.flatMap((channel) => channel.videos ?? [])
    if (videos.length) {
      try {
        const likes = await client.getVideoLikes(videos.map((video) => video.id), { signal })
        for (const video of videos) {
          video.likedByMe = likes.get(video.id)
        }
      } catch (error) {
        const { kind } = normalizeYouTubeSyncError(error)
        if (signal.aborted || kind === 'token_expired' || kind === 'permission_revoked') {
          throw error
        }
        // Las publicaciones siguen disponibles aunque YouTube no devuelva los votos.
      }
    }

    const verticals = getVerticalVideos(videos, now())
    const candidates = verticals.filter((video) => video.likedByMe !== false)
    for (const video of verticals) {
      if (video.likedByMe === false) video.verticalLikedAt = null
    }
    if (candidates.length) {
      try {
        const votes = await client.listVerticalLikes(candidates.map((video) => video.id), { signal })
        const dates = new Map(votes.map((vote) => [vote.id, vote.likedAt]))
        for (const video of candidates) {
          video.verticalLikedAt = dates.get(video.id) ?? null
          video.likedByMe = dates.has(video.id)
        }
      } catch (error) {
        const { kind } = normalizeYouTubeSyncError(error)
        const savedQueue = previous && getVerticalVideos(previous.videos, now())
        if (signal.aborted || kind === 'token_expired' || kind === 'permission_revoked'
          || (savedQueue?.length && savedQueue.every((video) => video.verticalLikedAt !== undefined))) throw error
        // On first sync the dashboard can still show publications while Shorts offers a retry.
      }
    }

    return {
      ...(!channelIds ? { subscriptions } : {}),
      channels
    }
  }
}

async function mapWithConcurrency<T, R>(
  values: readonly T[],
  concurrency: number,
  map: (value: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(values.length)
  let nextIndex = 0

  async function worker() {
    while (nextIndex < values.length) {
      const index = nextIndex
      nextIndex += 1
      results[index] = await map(values[index]!)
    }
  }

  const workerCount = Math.min(concurrency, values.length)
  await Promise.all(Array.from({ length: workerCount }, worker))
  return results
}
