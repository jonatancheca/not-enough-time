import { APP_STORAGE_PREFIX, getBrowserLocalStorage } from './contentPreferences'

export function rankingOrderKey(accountId: string) {
  return `${APP_STORAGE_PREFIX}ranking-order:${encodeURIComponent(accountId)}`
}

export function readRankingByName(accountId: string) {
  try {
    return getBrowserLocalStorage()?.getItem(rankingOrderKey(accountId)) === 'name'
  } catch {
    return false
  }
}

export function writeRankingByName(accountId: string, byName: boolean): boolean {
  const storage = getBrowserLocalStorage()
  if (!storage) return false
  try {
    const key = rankingOrderKey(accountId)
    if (byName) storage.setItem(key, 'name')
    else storage.removeItem(key)
    return true
  } catch {
    return false
  }
}
