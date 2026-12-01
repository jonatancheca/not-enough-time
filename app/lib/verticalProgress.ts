import { APP_STORAGE_PREFIX, getBrowserLocalStorage } from './contentPreferences'
import type { VerticalProgress } from '../../shared/personal'
import { mergeVerticalProgress } from './verticalQueue'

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
    const mark = value.watchedThrough
    if (mark && (typeof mark.id !== 'string' || !mark.id || typeof mark.publishedAt !== 'string'
      || !Number.isFinite(Date.parse(mark.publishedAt)))) delete value.watchedThrough
    return value
  } catch {
    return null
  }
}

export function writeVerticalProgress(accountId: string, progress: VerticalProgress | null, mode: 'checkpoint' | 'reset' = 'checkpoint') {
  try {
    const storage = getBrowserLocalStorage()
    if (!storage) return false
    if (progress) storage.setItem(verticalProgressKey(accountId), JSON.stringify(mergeVerticalProgress(readVerticalProgress(accountId), progress, mode)))
    else storage.removeItem(verticalProgressKey(accountId))
    return true
  } catch {
    return false
  }
}

export function clearVerticalProgress(accountId: string) {
  return writeVerticalProgress(accountId, null)
}
