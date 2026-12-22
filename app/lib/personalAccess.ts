import { shallowRef } from 'vue'
import type { PersonalSession } from '../../shared/personal'

export type AccessProfile = PersonalSession & { clientId?: string, profileKey: string, accessEmail?: string }

const writeActions = [
  'connect', 'disconnect', 'refresh', 'ranking-order', 'minutes', 'progress', 'reset-progress', 'position',
  'rule', 'undo-new-exclusion', 'liked', 'hidden-video', 'undo-discard', 'invalidate-catalog-lists'
] as const
type WriteAction = typeof writeActions[number]
interface PendingWrite {
  action: WriteAction
  profileKey: string
  generation: string | null
  body?: Record<string, unknown>
}
interface PendingIntent {
  name: string
  arguments: unknown[]
  profileKey: string
  generation: string | null
}

const storageKey = 'not-enough-time:access-pending'
const intentKey = 'not-enough-time:access-intents'
const notice = shallowRef('')
const needsLogin = shallowRef(false)
const resumingIntents = new Set<string>()
let writes: PendingWrite[] | undefined
let intents: PendingIntent[] | undefined
let restoring: Promise<boolean> | undefined
let blocked = false
let activeProfile: AccessProfile | undefined

export const personalAccessNotice = notice
export const personalAccessNeedsLogin = needsLogin

export class PersonalAccessExpired extends Error {
  constructor() {
    super('La sesión de Cloudflare ha caducado.')
  }
}

function showLogin() {
  needsLogin.value = true
  notice.value = 'Vuelve a iniciar sesión para continuar.'
}

export async function personalRequest<T>(
  action: string,
  options?: { method?: 'GET' | 'POST', headers?: Record<string, string>, body?: Record<string, unknown>, signal?: AbortSignal, keepalive?: boolean },
  interactive = true
): Promise<T> {
  const response = await $fetch.raw<T>('/api/personal/' + action, {
    ...options,
    headers: { ...options?.headers, 'X-Requested-With': 'XMLHttpRequest' },
    credentials: 'same-origin',
    redirect: 'manual',
    retry: 0,
    ignoreResponseError: true
  })
  if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)
    || (response.status === 401 && (!response.headers.has('X-NET-Origin')
      || response.statusText === 'Access session required'
      || (response._data as { statusMessage?: string } | undefined)?.statusMessage === 'Access session required'))) {
    blocked = true
    if (interactive) showLogin()
    throw new PersonalAccessExpired()
  }
  if (!response.ok) {
    const data = response._data as { message?: string } | undefined
    throw Object.assign(new Error(data?.message || response.statusText), { statusCode: response.status, data })
  }
  return response._data as T
}

function pendingWrites() {
  if (writes) return writes
  try {
    const stored: PendingWrite[] = JSON.parse(sessionStorage.getItem(storageKey) ?? '[]')
    writes = stored.filter(({ action }) => writeActions.includes(action))
  } catch {
    writes = []
  }
  return writes
}

function persistWrites() {
  const pending = pendingWrites()
  if (pending.length) sessionStorage.setItem(storageKey, JSON.stringify(pending))
  else sessionStorage.removeItem(storageKey)
}

function pendingIntents() {
  if (intents) return intents
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(intentKey) ?? '[]')
    intents = Array.isArray(stored) ? stored : []
  } catch {
    intents = []
  }
  return intents
}

function persistIntents() {
  const pending = pendingIntents()
  if (pending.length) sessionStorage.setItem(intentKey, JSON.stringify(pending))
  else sessionStorage.removeItem(intentKey)
}

export function deferPersonalIntent(cause: unknown, name: string, ...args: unknown[]) {
  if (!(cause instanceof PersonalAccessExpired) || !activeProfile?.profileKey) return
  const pending = pendingIntents()
  const previous = pending.findLast((intent) => intent.name === name)
  if (previous && JSON.stringify(previous.arguments) === JSON.stringify(args)
    && previous.profileKey === activeProfile.profileKey && previous.generation === activeProfile.generation) return
  pending.push({ name, arguments: args, profileKey: activeProfile.profileKey, generation: activeProfile.generation })
  try {
    persistIntents()
  } catch {
    // Keep the in-memory copy, and try again before leaving the page.
  }
}

export async function resumePersonalIntents<T extends unknown[]>(name: string, run: (...args: T) => Promise<void>) {
  const profile = activeProfile
  if (!profile?.profileKey || blocked || resumingIntents.has(name)) return false
  const pending = pendingIntents()
  let resumed = false
  resumingIntents.add(name)
  try {
    for (const intent of pending.filter((entry) => entry.name === name && belongsTo(entry, profile))) {
      if (blocked || !activeProfile || !belongsTo(intent, activeProfile)) break
      pending.splice(pending.indexOf(intent), 1)
      persistIntents()
      resumed = true
      await run(...intent.arguments as T)
    }
  } catch {
    notice.value = 'Una acción pendiente no se pudo recuperar. Vuelve a intentarlo.'
  } finally {
    resumingIntents.delete(name)
  }
  return resumed
}

function belongsTo(candidate: Pick<PendingWrite, 'profileKey' | 'generation'>, profile: AccessProfile) {
  return candidate.profileKey === profile.profileKey && candidate.generation === profile.generation
}

function remember(write: PendingWrite) {
  const pending = pendingWrites()
  const previous = pending.at(-1)
  // Every checkpoint carries the latest mark as well as the playback position.
  if (write.action === 'progress' && previous?.action === 'progress'
    && previous.generation === write.generation && previous.profileKey === write.profileKey) pending.pop()
  if (write.action === 'position' && previous?.action === 'position' && previous.body?.id === write.body?.id
    && previous.generation === write.generation && previous.profileKey === write.profileKey) pending.pop()
  pending.push(write)
  try {
    persistWrites()
  } catch {
    // Keep the in-memory copy, and try again before leaving the page.
  }
}

function sendWrite<T>({ action, body, generation, profileKey }: PendingWrite, interactive: boolean) {
  return personalRequest<T>(action, {
    method: 'POST',
    headers: { 'x-net-generation': generation ?? '', 'x-net-profile': profileKey },
    body,
    keepalive: action !== 'refresh'
  }, interactive)
}

export async function personalWrite<T>(
  action: WriteAction,
  profile: AccessProfile | undefined,
  body?: Record<string, unknown>,
  interactive = true
): Promise<T> {
  const write = profile && { action, body, profileKey: profile.profileKey, generation: profile.generation }
  if (!write?.profileKey) throw new Error('No se pudo identificar el perfil personal.')
  try {
    if (blocked) {
      if (interactive) showLogin()
      throw new PersonalAccessExpired()
    }
    return await sendWrite<T>(write, interactive)
  } catch (error) {
    if (error instanceof PersonalAccessExpired) remember(write)
    throw error
  }
}

export function restorePersonalWrites(profile: AccessProfile) {
  if (restoring) return restoring
  restoring = (async () => {
    const pending = pendingWrites()
    const changed = pending.length > 0
    while (pending.length) {
      const write = pending[0]!
      if (!belongsTo(write, profile)) {
        notice.value = 'La conexión ha cambiado. Quedaron cambios sin guardar.'
      } else {
        try {
          const result = await sendWrite<{ url?: string }>(write, true)
          if (write.action === 'connect' && result?.url) {
            pending.shift()
            persistWrites()
            window.location.assign(result.url)
            return changed
          }
        } catch (error) {
          if (error instanceof PersonalAccessExpired) throw error
          notice.value = 'Un cambio pendiente no se pudo guardar. Vuelve a intentarlo.'
        }
      }
      pending.shift()
      persistWrites()
    }
    return changed
  })().finally(() => { restoring = undefined })
  return restoring
}

export function renewPersonalAccess() {
  try {
    persistWrites()
    persistIntents()
  } catch {
    notice.value = 'El navegador no pudo conservar los cambios pendientes. Permite el almacenamiento y vuelve a intentarlo.'
    return
  }
  // A normal navigation lets Access authenticate the window that owns this storage.
  window.location.reload()
}

export function personalAccessSucceeded(profile: AccessProfile) {
  activeProfile = profile
  blocked = false
  if (needsLogin.value) notice.value = ''
  needsLogin.value = false
  const pending = pendingIntents()
  const current = pending.filter((intent) => belongsTo(intent, profile))
  if (current.length !== pending.length) {
    intents = current
    persistIntents()
    notice.value = 'La conexión ha cambiado. Quedaron acciones pendientes.'
  }
}
