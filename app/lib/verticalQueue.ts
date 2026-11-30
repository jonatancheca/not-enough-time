import { videoOrientation } from './contentRules'
import { APP_STORAGE_PREFIX, getBrowserLocalStorage } from './contentPreferences'
import { isWithinWindow, WATCHLOAD_WINDOWS } from './watchload'
import type { PublishedVideo, VerticalLike } from './youtubeTypes'

import type { VerticalProgress } from '../../shared/personal'

export type { VerticalProgress } from '../../shared/personal'

export function verticalProgressKey(accountId: string) {
  return `${APP_STORAGE_PREFIX}vertical-progress:${encodeURIComponent(accountId)}`
}

export function readVerticalProgress(accountId: string): VerticalProgress | null {
  try {
    const raw = getBrowserLocalStorage()?.getItem(verticalProgressKey(accountId))
    if (!raw) return null
    const value = JSON.parse(raw)
    if (typeof value?.id !== 'string' || !value.id || typeof value.publishedAt !== 'string'
      || !Number.isFinite(Date.parse(value.publishedAt)) || !Number.isFinite(value.seconds)
      || value.seconds < 0 || typeof value.finished !== 'boolean') return null
    return value
  } catch {
    return null
  }
}

export function writeVerticalProgress(accountId: string, progress: VerticalProgress | null) {
  try {
    const storage = getBrowserLocalStorage()
    if (!storage) return false
    if (progress) storage.setItem(verticalProgressKey(accountId), JSON.stringify(progress))
    else storage.removeItem(verticalProgressKey(accountId))
    return true
  } catch {
    return false
  }
}

export function clearVerticalProgress(accountId: string) {
  return writeVerticalProgress(accountId, null)
}

function comparePublication(a: Pick<PublishedVideo, 'id' | 'publishedAt'>, b: Pick<PublishedVideo, 'id' | 'publishedAt'>) {
  return Date.parse(a.publishedAt) - Date.parse(b.publishedAt) || a.id.localeCompare(b.id, 'en')
}

export function getVerticalVideos(videos: PublishedVideo[], now: Date) {
  return videos.filter((video) => videoOrientation(video) === 'vertical' && video.liveStatus === 'none'
    && isWithinWindow(video.publishedAt, now, WATCHLOAD_WINDOWS.month)).sort(comparePublication)
}

export function matchingVerticalProgress(progress: VerticalProgress | null, reference: VerticalLike | null) {
  return progress?.reference?.id === reference?.id && progress?.reference?.likedAt === reference?.likedAt ? progress : null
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
