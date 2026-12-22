import { APP_STORAGE_PREFIX, getBrowserLocalStorage } from './contentPreferences'

export type PlaybackHistory = Record<string, number | { seconds: number, updated: number }>

export function playbackUrl(url: string, seconds?: number) {
  if (!seconds) return url
  const target = new URL(url)
  target.searchParams.set('t', seconds + 's')
  return target.href
}

export function lastPlayed<T>(items: readonly T[], history: PlaybackHistory, getId: (item: T) => string | undefined) {
  let latest: T | undefined
  let time = -1
  for (const item of items) {
    const id = getId(item)
    const saved = id && history[id]
    if (!saved) continue
    const updated = typeof saved === 'number' ? 0 : saved.updated
    if (updated > time) {
      time = updated
      latest = item
    }
  }
  return latest
}

function key(owner: string) {
  return APP_STORAGE_PREFIX + 'positions:' + encodeURIComponent(owner)
}

export function readPositions(owner: string): PlaybackHistory {
  const raw = getBrowserLocalStorage()?.getItem(key(owner))
  if (!raw) return {}
  return Object.fromEntries(Object.entries(JSON.parse(raw) as PlaybackHistory)
    .filter(([, value]) => {
      const seconds = typeof value === 'number' ? value : value?.seconds
      return Number.isSafeInteger(seconds) && seconds > 0
    }))
}

export function writePosition(owner: string, id: string, seconds: number) {
  const storage = getBrowserLocalStorage()
  if (!storage) throw new Error('Almacenamiento no disponible.')
  const positions = { ...readPositions(owner), [id]: { seconds, updated: Date.now() } }
  if (!seconds) Reflect.deleteProperty(positions, id)
  storage.setItem(key(owner), JSON.stringify(positions))
}

export function clearPositions(owner: string) {
  try {
    getBrowserLocalStorage()?.removeItem(key(owner))
  } catch { /* El navegador no permite acceder al almacenamiento. */ }
}
