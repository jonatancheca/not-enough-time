import { APP_STORAGE_PREFIX, getBrowserLocalStorage } from './contentPreferences'

function key(owner: string) {
  return APP_STORAGE_PREFIX + 'positions:' + encodeURIComponent(owner)
}

export function readPositions(owner: string): Record<string, number> {
  const raw = getBrowserLocalStorage()?.getItem(key(owner))
  if (!raw) return {}
  return Object.fromEntries(Object.entries<number>(JSON.parse(raw))
    .filter(([, seconds]) => Number.isSafeInteger(seconds) && seconds > 0))
}

export function writePosition(owner: string, id: string, seconds: number) {
  const storage = getBrowserLocalStorage()
  if (!storage) throw new Error('Almacenamiento no disponible.')
  const positions = { ...readPositions(owner), [id]: seconds }
  if (!seconds) Reflect.deleteProperty(positions, id)
  storage.setItem(key(owner), JSON.stringify(positions))
}

export function clearPositions(owner: string) {
  try {
    getBrowserLocalStorage()?.removeItem(key(owner))
  } catch { /* El navegador no permite acceder al almacenamiento. */ }
}
