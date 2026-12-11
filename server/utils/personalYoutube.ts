import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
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
  if (!database) {
    const legacyProfile = process.env.NET_ORIGIN?.startsWith('https:')
      ? process.env.NET_OWNER_EMAIL?.trim().toLowerCase()
      : 'local'
    database = openPersonalDatabase(personalDatabaseFile(), legacyProfile)
  }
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

export function googleAuthorizationUrl(event: H3Event, state: string, verifier: string, scope: string) {
  const google = personalGoogle()
  if (!google) throw createError({ statusCode: 503, statusMessage: 'Google OAuth pending configuration' })
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
  url.search = new URLSearchParams({
    client_id: google.client_id, redirect_uri: redirectUri(event), response_type: 'code',
    scope, access_type: 'offline', prompt: 'consent',
    state, code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url')
  }).toString()
  return url.href
}

function connectionState(profile: string, generation: string | undefined, verifier: string) {
  return createHmac('sha256', key()).update(JSON.stringify([profile, generation, verifier])).digest('base64url')
}

export function personalAuthorization(event: H3Event) {
  const verifier = randomBytes(32).toString('base64url')
  const profile = event.context.personalProfile
  const state = connectionState(profile, readConnection(personalDb(), profile)?.generation, verifier)
  setCookie(event, stateCookie, state + '.' + verifier, personalStateCookieOptions(event))
  return { url: googleAuthorizationUrl(event, state, verifier, YOUTUBE_READONLY_SCOPE) }
}

interface TokenReply { access_token?: string, expires_in?: number, refresh_token?: string, refresh_token_expires_in?: number, error?: string, scope?: string }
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
  return { access: result.access_token, scope: result.scope, refresh: result.refresh_token, refreshLifetime: result.refresh_token_expires_in, expires: Date.now() + Number(result.expires_in ?? 3600) * 1000 }
}

export function encryptRefreshToken(value: string) {
  return sealToken(value, key())
}

export function refreshPersonalToken(credential: string) {
  return exchange({ grant_type: 'refresh_token', refresh_token: openToken(credential, key()) })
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
  const profile = event.context.personalProfile
  const db = personalDb()
  const before = readConnection(db, profile)
  if (state !== connectionState(profile, before?.generation, verifier)) throw createError({ statusCode: 409, statusMessage: 'Session changed' })
  if (typeof query.code !== 'string') return sendRedirect(event, '/?youtube=denied', 303)
  const token = await exchangePersonalCode(event, query.code, verifier)
  const owner = await createYouTubeApiClient({ getAccessToken: () => token.access }).getMyChannelId()
  const current = readConnection(db, profile)
  if (before?.generation !== current?.generation || (current && current.owner !== owner)) {
    return sendRedirect(event, '/?youtube=account', 303)
  }
  const encrypted = token.refresh ? encryptRefreshToken(token.refresh) : current?.credential
  if (!encrypted) throw createError({ statusCode: 409, statusMessage: 'Google did not grant offline access' })
  const generation = randomUUID()
  const saved = db.prepare(`INSERT INTO connection(profile,owner,generation,credential) VALUES(?,?,?,?)
    ON CONFLICT(profile) DO UPDATE SET generation=excluded.generation,credential=excluded.credential
      WHERE connection.owner=excluded.owner
    ON CONFLICT(owner) DO NOTHING`).run(profile, owner, generation, encrypted)
  if (!saved.changes) return sendRedirect(event, '/?youtube=linked', 303)
  if (current) forgetSession(current.generation)
  access.set(generation, { value: token.access, expires: token.expires })
  return sendRedirect(event, '/', 303)
}

const access = new Map<string, { value: string, expires: number }>()
const refreshing = new Map<string, Promise<string>>()
const sync = new Map<string, YouTubeSyncManager>()

function forgetSession(generation: string) {
  access.delete(generation)
  refreshing.delete(generation)
  sync.delete(generation)
}

export async function accessToken(c: Connection): Promise<string> {
  const cached = access.get(c.generation)
  if (cached && cached.expires > Date.now() + 30000) return cached.value
  if (!c.credential) throw createError({ statusCode: 401 })
  const pending = refreshing.get(c.generation)
  if (pending) return pending
  const promise = refreshPersonalToken(c.credential)
    .then((token) => {
      if (readConnection(personalDb(), c.profile)?.generation !== c.generation) throw createError({ statusCode: 409 })
      if (token.refresh) personalDb().prepare('UPDATE connection SET credential=? WHERE generation=?').run(encryptRefreshToken(token.refresh), c.generation)
      access.set(c.generation, { value: token.access, expires: token.expires })
      return token.access
    })
    .catch((error) => {
      if (error.statusCode === 401) {
        access.delete(c.generation)
        personalDb().prepare('UPDATE connection SET credential=NULL WHERE generation=?').run(c.generation)
        personalDb().prepare('DELETE FROM video_catalog_cache WHERE owner=? AND EXISTS(SELECT 1 FROM connection WHERE generation=?)').run(c.owner, c.generation)
        personalDb().prepare('DELETE FROM cache WHERE owner=? AND EXISTS(SELECT 1 FROM connection WHERE generation=?)').run(c.owner, c.generation)
      }
      throw error
    })
    .finally(() => { refreshing.delete(c.generation) })
  refreshing.set(c.generation, promise)
  return promise
}

export async function personalVerticalReference(c: Connection, videoIds: string[]) {
  const token = await accessToken(c)
  const client = createYouTubeApiClient({ getAccessToken: () => token })
  const reference = await client.getVerticalReference(videoIds)
  if (readConnection(personalDb(), c.profile)?.generation !== c.generation) throw createError({ statusCode: 409 })
  return reference
}

export async function personalSnapshot(c: Connection, force: boolean) {
  let manager = sync.get(c.generation)
  if (!manager) {
    manager = createYouTubeSyncManager({
      store: personalCache(personalDb(), c),
      load: async (context) => {
        const current = readConnection(personalDb(), c.profile)
        if (current?.generation !== c.generation || !current.credential) throw createError({ statusCode: 409 })
        const token = await accessToken(current)
        return createYouTubeSnapshotLoader({ getClient: () => createYouTubeApiClient({ getAccessToken: () => token }) })(context)
      }
    })
    sync.set(c.generation, manager)
  }
  if (force) return manager.refresh(c.owner)
  const cached = await manager.open(c.owner, true)
  return cached.snapshot ? cached : manager.whenIdle(c.owner)
}

export async function clearPersonalConnection(c: Connection) {
  const writeGrant = personalDb().prepare('SELECT credential FROM youtube_write_grant WHERE owner=?').get(c.owner)
  const credentials = new Set([c.credential, writeGrant && String(writeGrant.credential)])
  for (const credential of credentials) {
    if (!credential) continue
    const response = await fetch('https://oauth2.googleapis.com/revoke', {
      method: 'POST', body: new URLSearchParams({ token: openToken(credential, key()) }), signal: AbortSignal.timeout(15000)
    })
    if (!response.ok && response.status !== 400) throw createError({ statusCode: 502, statusMessage: 'Google revocation failed' })
  }
  await sync.get(c.generation)?.disconnect(c.owner)
  personalDb().prepare('DELETE FROM connection WHERE generation=?').run(c.generation)
  forgetSession(c.generation)
}
