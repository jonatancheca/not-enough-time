import { videoOrientation } from './contentRules'
import { isWithinWindow, WATCHLOAD_WINDOWS } from './watchload'
import type { PublishedVideo, VerticalLike } from './youtubeTypes'

import type { VerticalProgress } from '../../shared/personal'

export type { VerticalProgress } from '../../shared/personal'

function comparePublication(a: Pick<PublishedVideo, 'id' | 'publishedAt'>, b: Pick<PublishedVideo, 'id' | 'publishedAt'>) {
  return Date.parse(a.publishedAt) - Date.parse(b.publishedAt) || a.id.localeCompare(b.id, 'en')
}

export function getVerticalVideos(videos: PublishedVideo[], now: Date) {
  return videos.filter((video) => videoOrientation(video) === 'vertical' && video.liveStatus === 'none'
    && isWithinWindow(video.publishedAt, now, WATCHLOAD_WINDOWS.month)).sort(comparePublication)
}

export function cachedVerticalReference(videos: PublishedVideo[]): VerticalLike | null | undefined {
  let latest: VerticalLike | null = null
  for (const video of videos) {
    if (video.verticalLikedAt === undefined) return undefined
    if (video.verticalLikedAt && (!latest || video.verticalLikedAt > latest.likedAt)) {
      latest = { id: video.id, likedAt: video.verticalLikedAt }
    }
  }
  return latest
}

export function matchingVerticalProgress(progress: VerticalProgress | null, reference: VerticalLike | null) {
  const saved = progress?.reference
  if (saved?.id !== reference?.id) return null
  if (saved?.likedAt === reference?.likedAt) return progress
  // YouTube timestamps a vote when it is processed, before the player receives confirmation.
  if (saved?.provisional && reference && Math.abs(Date.parse(saved.likedAt) - Date.parse(reference.likedAt)) <= 60_000) return progress
  return null
}

export function pendingVerticals(ordered: PublishedVideo[], progress: VerticalProgress | null, reference: VerticalLike | null) {
  if (progress) {
    const saved = ordered.findIndex((video) => video.id === progress.id)
    if (saved >= 0) return ordered.slice(saved + Number(progress.finished))
    return ordered.filter((video) => comparePublication(video, progress) > 0)
  }
  const anchor = ordered.find((video) => video.id === reference?.id)
  return anchor ? ordered.filter((video) => Date.parse(video.publishedAt) > Date.parse(anchor.publishedAt)) : ordered
}
