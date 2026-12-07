import { videoOrientation } from './contentRules'
import { isWithinWindow, WATCHLOAD_WINDOWS } from './watchload'
import type { PublishedVideo } from './youtubeTypes'

import type { ShortPublication, VerticalProgress } from '../../shared/personal'

export type { VerticalProgress } from '../../shared/personal'

export function comparePublication(a: ShortPublication, b: ShortPublication) {
  return Date.parse(a.publishedAt) - Date.parse(b.publishedAt) || a.id.localeCompare(b.id, 'en')
}

export function getVerticalVideos(videos: PublishedVideo[], now: Date) {
  return videos.filter((video) => videoOrientation(video) === 'vertical' && video.liveStatus === 'none'
    && isWithinWindow(video.publishedAt, now, WATCHLOAD_WINDOWS.month)).sort(comparePublication)
}

export function laterPublication(a: ShortPublication | null, b: ShortPublication | null) {
  return a && (!b || comparePublication(a, b) > 0) ? a : b
}

export function latestLikedShort(ordered: PublishedVideo[]) {
  return ordered.findLast((video) => video.likedByMe ?? Boolean(video.verticalLikedAt)) ?? null
}

export function cachedVerticalReference(ordered: PublishedVideo[]) {
  const liked = latestLikedShort(ordered)
  if (ordered.some((video) => video.likedByMe === undefined && video.verticalLikedAt === undefined
    && (!liked || comparePublication(video, liked) > 0))) return undefined
  return liked
}

export function manualShortMark(progress: VerticalProgress | null) {
  if (!progress) return null
  // A finished checkpoint in older accounts records an explicit press of Next.
  const completed = progress.finished ? { id: progress.id, publishedAt: progress.publishedAt } : null
  return laterPublication(progress.watchedThrough ?? null, completed)
}

export function resetToLikedShort({ id, publishedAt }: ShortPublication): VerticalProgress {
  return { id, publishedAt, seconds: 0, finished: true, reference: { id }, watchedThrough: { id, publishedAt }, resetId: crypto.randomUUID() }
}

export function mergeVerticalProgress(previous: VerticalProgress | null, next: VerticalProgress, mode: 'checkpoint' | 'reset' = 'checkpoint'): VerticalProgress {
  if (mode === 'reset') return next
  // An older player can still send a checkpoint after another tab has reset the queue.
  if (previous && previous.resetId !== next.resetId) return previous
  const watchedThrough = laterPublication(manualShortMark(previous), manualShortMark(next))
  const keepsLegacyPosition = !watchedThrough && previous?.watchedThrough === undefined && previous?.id === next.id
    && previous.reference?.id === next.reference?.id
  return { ...next, watchedThrough: keepsLegacyPosition ? undefined : watchedThrough }
}

export function pendingVerticals(ordered: PublishedVideo[], progress: VerticalProgress | null, liked: ShortPublication | null) {
  const manual = manualShortMark(progress)
  const cutoff = laterPublication(manual, liked)
  const pending = cutoff ? ordered.filter((video) => comparePublication(video, cutoff) > 0) : ordered
  if (progress && progress.watchedThrough === undefined && !progress.finished && progress.reference?.id === liked?.id) {
    // Older accounts only had a playback position; keep it until they change Shorts.
    return pending.filter((video) => comparePublication(video, progress) >= 0)
  }
  return pending
}

export function currentShort(pending: PublishedVideo[], progress: VerticalProgress | null, liked: ShortPublication | null) {
  const manual = manualShortMark(progress)
  // A sync can insert older pending Shorts before the one already playing.
  // Keep the position without advancing the watched boundary until Next.
  if (progress && !progress.finished && progress.seconds > 0 && manual && (!liked || comparePublication(manual, liked) >= 0)) {
    return pending.find((video) => video.id === progress.id) ?? pending[0]
  }
  return pending[0]
}
