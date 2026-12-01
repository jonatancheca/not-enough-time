import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { personalConfigDir, personalDatabaseFile } from './personalStorage'
import { join } from 'node:path'
import type { H3Event } from 'h3'
import { createYouTubeApiClient } from '../../app/lib/youtubeApi'
import { createYouTubeSnapshotLoader } from '../../app/lib/youtubeLoader'
import { createYouTubeSyncManager, type YouTubeSyncManager } from '../../app/lib/youtubeSync'
import { YOUTUBE_READONLY_SCOPE } from '../../app/lib/youtubeAuth'
import { openPersonalDatabase, openToken, personalCache, readConnection, sealToken, type Connection } from './personalDatabase'

let database: ReturnType<typeof openPersonalDatabase>
export function personalDb() {
  database ??= openPersonalDatabase(personalDatabaseFile())
  return database
}

function key() {
  const value = Buffer.from(readFileSync(join(personalConfigDir(), 'token.key'), 'utf8').trim(), 'base64')
  if (value.length !== 32) throw new Error('Clave de cifrado no válida')
  return value
}

export function personalGoogle() {
  const path = join(personalConfigDir(), 'google.json')
  if (!existsSync(path) || !existsSync(join(personalConfigDir(), 'token.key'))) return null
  const json = JSON.parse(readFileSync(path, 'utf8'))
  const value = json.web ?? json
  if (typeof value.client_id !== 'string' || typeof value.client_secret !== 'string') return null
  return { client_id: value.client_id as string, client_secret: value.client_secret as string }
}

const callbackPath = '/api/personal/callback'
const redirectUri = (event: H3Event) => new URL(callbackPath, event.context.personalOrigin).href
const stateCookie = 'net_oauth_state'
export const PERSONAL_STATE_MAX_AGE_SECONDS = 600
export const personalStateCookieOptions = (event: H3Event) => ({
  path: callbackPath, httpOnly: true, secure: event.context.personalOrigin.startsWith('https:'),
  sameSite: 'lax' as const, maxAge: PERSONAL_STATE_MAX_AGE_SECONDS
})

export function googleAuthorizationUrl(event: H3Event, state: string, verifier: string, scope: string, offline: boolean) {
  const google = personalGoogle()
  if (!google) throw createError({ statusCode: 503, statusMessage: 'Google OAuth pending configuration' })
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
  url.search = new URLSearchParams({
    client_id: google.client_id, redirect_uri: redirectUri(event), response_type: 'code',
    scope, access_type: offline ? 'offline' : 'online', prompt: offline ? 'consent' : 'select_account',
    state, code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url')
  }).toString()
  return url.href
}

export function personalAuthorization(event: H3Event) {
  const verifier = randomBytes(32).toString('base64url')
  const state = randomBytes(32).toString('base64url')
  setCookie(event, stateCookie, state + '.' + verifier, personalStateCookieOptions(event))
  return { url: googleAuthorizationUrl(event, state, verifier, YOUTUBE_READONLY_SCOPE, true) }
}

interface TokenReply { access_token?: string, expires_in?: number, refresh_token?: string, error?: string, scope?: string }
async function exchange(fields: Record<string, string>) {
  const google = personalGoogle()
  if (!google) throw createError({ statusCode: 503 })
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', body: new URLSearchParams({ ...google, ...fields }), signal: AbortSignal.timeout(15000)
  })
  const result: TokenReply = await response.json()
  if (!response.ok || !result.access_token) {
    throw createError({ statusCode: result.error === 'invalid_grant' ? 401 : 502, statusMessage: 'Google authorization failed' })
  }
  return { access: result.access_token, scope: result.scope, refresh: result.refresh_token, expires: Date.now() + Number(result.expires_in ?? 3600) * 1000 }
}

export function exchangePersonalCode(event: H3Event, code: string, verifier: string) {
  return exchange({ grant_type: 'authorization_code', code, redirect_uri: redirectUri(event), code_verifier: verifier })
}

export async function personalCallback(event: H3Event) {
  const query = getQuery(event)
  const [state, verifier] = (getCookie(event, stateCookie) ?? '').split('.')
  deleteCookie(event, stateCookie, { path: callbackPath })
  if (!state || !verifier || typeof query.state !== 'string' || Buffer.byteLength(query.state) !== Buffer.byteLength(state)
    || !timingSafeEqual(Buffer.from(query.state), Buffer.from(state))) throw createError({ statusCode: 400, statusMessage: 'Invalid OAuth state' })
  if (typeof query.code !== 'string') return sendRedirect(event, '/?youtube=denied', 303)
  const db = personalDb()
  const before = readConnection(db)
  const token = await exchangePersonalCode(event, query.code, verifier)
  const owner = await createYouTubeApiClient({ getAccessToken: () => token.access }).getMyChannelId()
  const current = readConnection(db)
  if (before?.generation !== current?.generation || (current && current.owner !== owner)) {
    return sendRedirect(event, '/?youtube=account', 303)
  }
  const encrypted = token.refresh ? sealToken(token.refresh, key()) : current?.credential
  if (!encrypted) throw createError({ statusCode: 409, statusMessage: 'Google did not grant offline access' })
  const generation = randomUUID()
  db.prepare(`INSERT INTO connection(singleton,owner,generation,credential) VALUES(1,?,?,?)
    ON CONFLICT(singleton) DO UPDATE SET generation=excluded.generation,credential=excluded.credential`)
    .run(owner, generation, encrypted)
  access = { generation, value: token.access, expires: token.expires }
  return sendRedirect(event, '/', 303)
}

let access: { generation: string, value: string, expires: number } | undefined
let refreshing: { generation: string, promise: Promise<string> } | undefined
export async function accessToken(c: Connection): Promise<string> {
  if (access?.generation === c.generation && access.expires > Date.now() + 30000) return access.value
  if (!c.credential) throw createError({ statusCode: 401 })
  if (refreshing?.generation === c.generation) return refreshing.promise
  const promise = exchange({ grant_type: 'refresh_token', refresh_token: openToken(c.credential, key()) })
    .then((token) => {
      if (readConnection(personalDb())?.generation !== c.generation) throw createError({ statusCode: 409 })
      if (token.refresh) personalDb().prepare('UPDATE connection SET credential=? WHERE generation=?').run(sealToken(token.refresh, key()), c.generation)
      access = { generation: c.generation, value: token.access, expires: token.expires }
      return token.access
    })
    .catch((error) => {
      if (error.statusCode === 401) {
        personalDb().prepare('UPDATE connection SET credential=NULL WHERE generation=?').run(c.generation)
        personalDb().prepare('DELETE FROM video_catalog_cache WHERE owner=? AND EXISTS(SELECT 1 FROM connection WHERE generation=?)').run(c.owner, c.generation)
        personalDb().prepare('DELETE FROM cache WHERE owner=? AND EXISTS(SELECT 1 FROM connection WHERE generation=?)').run(c.owner, c.generation)
      }
      throw error
    })
    .finally(() => { if (refreshing?.generation === c.generation) refreshing = undefined })
  refreshing = { generation: c.generation, promise }
  return promise
}

export async function personalVerticalReference(c: Connection, videoIds: string[]) {
  const token = await accessToken(c)
  const client = createYouTubeApiClient({ getAccessToken: () => token })
  const reference = await client.getVerticalReference(videoIds)
  if (readConnection(personalDb())?.generation !== c.generation) throw createError({ statusCode: 409 })
  return reference
}

let sync: { generation: string, manager: YouTubeSyncManager } | undefined
export async function personalSnapshot(c: Connection, force: boolean, preferCache = false) {
  if (sync?.generation !== c.generation) {
    const load = createYouTubeSnapshotLoader({ getClient: () => createYouTubeApiClient({
      getAccessToken: () => access?.generation === c.generation ? access.value : null
    }) })
    const manager = createYouTubeSyncManager({
      store: personalCache(personalDb(), c),
      load: async (context) => {
        const current = readConnection(personalDb())
        if (current?.generation !== c.generation) throw createError({ statusCode: 409 })
        await accessToken(current)
        return load(context)
      }
    })
    sync = { generation: c.generation, manager }
  }
  const manager = sync.manager
  if (force) return manager.refresh(c.owner)
  const cached = await manager.open(c.owner, preferCache)
  if (preferCache && cached.snapshot) return cached
  return manager.whenIdle(c.owner)
}

export async function clearPersonalConnection(c: Connection) {
  if (c.credential) {
    const response = await fetch('https://oauth2.googleapis.com/revoke', {
      method: 'POST', body: new URLSearchParams({ token: openToken(c.credential, key()) }), signal: AbortSignal.timeout(15000)
    })
    if (!response.ok && response.status !== 400) throw createError({ statusCode: 502, statusMessage: 'Google revocation failed' })
  }
  if (sync?.generation === c.generation) await sync.manager.disconnect(c.owner)
  personalDb().prepare('DELETE FROM connection WHERE generation=?').run(c.generation)
  if (access?.generation === c.generation) access = undefined
  if (sync?.generation === c.generation) sync = undefined
}
