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

export function storeHiddenVideo(accountId: string, id: string, hidden: boolean) {
  const storage = getBrowserLocalStorage()
  if (!storage) throw new Error('No se pudo acceder al almacenamiento de este navegador.')
  const key = hiddenVideoPrefix(accountId) + id
  if (hidden) storage.setItem(key, '1')
  else storage.removeItem(key)
}
