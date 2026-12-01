import type { HiddenReason } from './videoCatalog'
import { APP_STORAGE_PREFIX, getBrowserLocalStorage } from './contentPreferences'

export function hiddenVideoPrefix(accountId: string) {
  return APP_STORAGE_PREFIX + 'hidden-video:' + encodeURIComponent(accountId) + ':'
}

export function readHiddenVideos(accountId: string): Set<string> {
  const ids = new Set<string>()
  const storage = getBrowserLocalStorage()
  const prefix = hiddenVideoPrefix(accountId)
  for (let index = 0; storage && index < storage.length; index++) {
    const key = storage.key(index)
    if (key?.startsWith(prefix)) ids.add(key.slice(prefix.length))
  }
  return ids
}

export function hiddenReason(accountId: string, id: string): HiddenReason {
  const value = getBrowserLocalStorage()?.getItem(hiddenVideoPrefix(accountId) + id)
  return value === 'discard' || value === 'playlist' ? value : 'legacy'
}

export function storeHiddenVideo(accountId: string, id: string, hidden: boolean, playlist = false): HiddenReason | null {
  const storage = getBrowserLocalStorage()
  if (!storage) throw new Error('No se pudo acceder al almacenamiento de este navegador.')
  const key = hiddenVideoPrefix(accountId) + id
  const previous = storage.getItem(key) === null ? null : hiddenReason(accountId, id)
  if (hidden) storage.setItem(key, playlist && previous !== 'discard' ? 'playlist' : 'discard')
  else storage.removeItem(key)
  return previous
}

export function restoreDiscard(accountId: string, id: string, previous: HiddenReason | null) {
  const storage = getBrowserLocalStorage()
  if (!storage) throw new Error('No se pudo acceder al almacenamiento de este navegador.')
  const key = hiddenVideoPrefix(accountId) + id
  if (storage.getItem(key) !== 'discard') return
  if (previous === null) storage.removeItem(key)
  else storage.setItem(key, previous)
}
