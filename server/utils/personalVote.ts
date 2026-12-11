import { createHash, randomBytes, randomUUID } from 'node:crypto'
import type { H3Event } from 'h3'
import { YOUTUBE_VOTE_SCOPE } from '../../app/lib/youtubeAuth'
import { createYouTubeApiClient } from '../../app/lib/youtubeApi'
import { withYoutubeCapacity } from './personalLimits'
import { readConnection, type Connection } from './personalDatabase'
import { encryptRefreshToken, refreshPersonalToken, exchangePersonalCode, googleAuthorizationUrl, personalDb, personalStateCookieOptions, PERSONAL_STATE_MAX_AGE_SECONDS } from './personalYoutube'

// Only the originating player has the ticket. Google and the consent window see its digest.
function voteState(ticket: unknown) {
  if (typeof ticket !== 'string' || !/^[0-9a-f-]{36}$/.test(ticket)) throw createError({ statusCode: 400 })
  return 'vote-' + createHash('sha256').update(ticket).digest('hex')
}

const weekMs = 7 * 24 * 60 * 60 * 1000

type VoteResult = { error: string } | { access_token: string, scope: string, expires: number }
const launchLifetimeMs = 120_000
const maxAttemptsPerProfile = 8

interface VoteAttempt {
  generation: string
  state: string
  verifier: string
  openUntil: number
  claimed: boolean
  result?: VoteResult
  timer: NodeJS.Timeout
}
const attempts = new Map<string, Map<string, VoteAttempt>>()

function forgetAttempt(profile: string, launch: string) {
  const bucket = attempts.get(profile)
  const attempt = bucket?.get(launch)
  if (!bucket || !attempt) return
  clearTimeout(attempt.timer)
  bucket.delete(launch)
  if (!bucket.size) attempts.delete(profile)
}

function registerVoteConsent(ticket: unknown, connection: Connection) {
  const state = voteState(ticket)
  const { profile, generation } = connection
  const bucket = attempts.get(profile) ?? new Map<string, VoteAttempt>()
  for (const [launch, attempt] of bucket) {
    if (attempt.generation !== generation) forgetAttempt(profile, launch)
    else if (attempt.state === state) throw createError({ statusCode: 409, statusMessage: 'Vote already prepared' })
  }
  if (bucket.size >= maxAttemptsPerProfile) throw createError({ statusCode: 429, statusMessage: 'Too many pending votes' })
  const launch = randomUUID()
  const timer = setTimeout(() => forgetAttempt(profile, launch), launchLifetimeMs + PERSONAL_STATE_MAX_AGE_SECONDS * 1000).unref()
  bucket.set(launch, { generation, state, verifier: randomBytes(32).toString('base64url'), openUntil: Date.now() + launchLifetimeMs, claimed: false, timer })
  attempts.set(profile, bucket)
  return launch
}

// Share a refresh in flight when two devices request a token for the same connection.
const renewals = new Map<string, Promise<Awaited<ReturnType<typeof refreshPersonalToken>>>>()

export async function savedPersonalVoteGrant(connection: Connection) {
  const db = personalDb()
  const row = db.prepare('SELECT credential, expires_at FROM youtube_write_grant WHERE owner=?').get(connection.owner)
  if (!row) return null
  const credential = String(row.credential)
  const discard = () => db.prepare('DELETE FROM youtube_write_grant WHERE owner=? AND credential=?').run(connection.owner, credential)
  const expiresAt = Number(row.expires_at)
  if (expiresAt <= Date.now()) {
    discard()
    return null
  }

  let pending = renewals.get(connection.generation)
  if (!pending) {
    pending = withYoutubeCapacity(connection.profile, () => refreshPersonalToken(credential))
      .finally(() => renewals.delete(connection.generation))
    renewals.set(connection.generation, pending)
  }
  let token
  try {
    token = await pending
  } catch (error) {
    if ((error as { statusCode?: number }).statusCode !== 401) throw error
    discard()
    return null
  }
  const current = readConnection(db, connection.profile)
  if (!current?.credential || current.generation !== connection.generation) throw createError({ statusCode: 409 })
  const seconds = Math.floor((Math.min(expiresAt, token.expires) - Date.now()) / 1000)
  if (seconds <= 0 || (token.scope !== undefined && !token.scope.split(/\s+/).includes(YOUTUBE_VOTE_SCOPE))) {
    discard()
    return null
  }
  if (token.refresh) db.prepare('UPDATE youtube_write_grant SET credential=? WHERE owner=? AND credential=?')
    .run(encryptRefreshToken(token.refresh), connection.owner, credential)
  return { access_token: token.access, scope: YOUTUBE_VOTE_SCOPE, expires_in: seconds }
}

export function preparePersonalVoteConsent(ticket: unknown, connection: Connection) {
  return { url: '/api/personal/vote-consent/' + registerVoteConsent(ticket, connection) }
}

function retryVotePage(event: H3Event, status: 409 | 410) {
  const message = status === 409 ? 'La conexión de YouTube ha cambiado.' : 'Este enlace de autorización ya no está disponible.'
  setResponseStatus(event, status)
  setHeader(event, 'Content-Type', 'text/html; charset=utf-8')
  return send(event, `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Votar en YouTube</title><main><h1>${message}</h1><p>Vuelve a Mis Shorts y pulsa «Me gusta» para iniciar una nueva autorización.</p><a href="/shorts/">Volver a Mis Shorts</a></main></html>`)
}

export function openPersonalVoteConsent(event: H3Event, launch: unknown) {
  if (!event.context.personalOrigin) throw createError({ statusCode: 404 })
  const profile = event.context.personalProfile
  const connection = readConnection(personalDb(), profile)
  if (!connection?.credential) return retryVotePage(event, 409)
  const attempt = typeof launch === 'string' && attempts.get(profile)?.get(launch)
  if (!attempt || attempt.claimed || Date.now() >= attempt.openUntil) return retryVotePage(event, 410)
  if (connection.generation !== attempt.generation) return retryVotePage(event, 409)
  const { generation, state, verifier } = attempt
  const options = personalStateCookieOptions(event)
  setCookie(event, (options.secure ? '__Secure-' : '') + state, [generation, verifier, launch].join('.'), options)
  return sendRedirect(event, googleAuthorizationUrl(event, state, verifier, YOUTUBE_VOTE_SCOPE), 303)
}

export async function startPersonalVoteConsent(event: H3Event) {
  const body = await readBody(event)
  const connection = readConnection(personalDb(), event.context.personalProfile)
  if (!connection?.credential || connection.generation !== body?.generation) throw createError({ statusCode: 409 })
  return openPersonalVoteConsent(event, registerVoteConsent(body.ticket, connection))
}

export async function finishPersonalVoteConsent(event: H3Event, state: string) {
  const options = personalStateCookieOptions(event)
  const cookie = (options.secure ? '__Secure-' : '') + state
  const [generation, verifier, launch] = (getCookie(event, cookie) ?? '').split('.')
  deleteCookie(event, cookie, { path: options.path })
  if (!generation || !verifier) throw createError({ statusCode: 400, statusMessage: 'Invalid OAuth state' })
  // A cookie from a previous server version has no matching pending attempt.
  if (!launch) return retryVotePage(event, 410)
  const profile = event.context.personalProfile
  const attempt = attempts.get(profile)?.get(launch)
  if (!attempt || attempt.claimed || attempt.state !== state || attempt.generation !== generation || attempt.verifier !== verifier) return retryVotePage(event, 410)
  const connection = readConnection(personalDb(), profile)
  if (!connection?.credential || connection.generation !== generation) return retryVotePage(event, 409)
  attempt.claimed = true

  const { code } = getQuery(event)
  const denied = { error: 'Google no concedió el permiso para votar.' }
  let saved: { credential: string, grantedAt: number, expiresAt: number } | undefined
  let result: VoteResult = denied
  if (typeof code === 'string') {
    try {
      result = await withYoutubeCapacity(profile, async (): Promise<VoteResult> => {
        const token = await exchangePersonalCode(event, code, verifier)
        if (!token.scope?.split(/\s+/).includes(YOUTUBE_VOTE_SCOPE) || !(token.expires > Date.now())) return denied
        const client = createYouTubeApiClient({ getAccessToken: () => token.access })
        const channel = await client.getMyChannelId({ signal: AbortSignal.timeout(15000) })
        if (channel !== connection.owner) return { error: 'Elige la misma cuenta de YouTube que abriste en la aplicación.' }
        const grantedAt = Date.now()
        const expiresAt = grantedAt + Math.min(weekMs, (token.refreshLifetime ?? weekMs / 1000) * 1000)
        if (token.refresh && expiresAt > grantedAt) {
          saved = { credential: encryptRefreshToken(token.refresh), grantedAt, expiresAt }
        }
        return { access_token: token.access, scope: token.scope, expires: Math.min(token.expires, expiresAt) }
      })
    } catch {
      result = { error: 'No se pudo completar la autorización de Google. Vuelve a intentarlo.' }
    }
  }
  const current = readConnection(personalDb(), profile)
  if (!current?.credential || current.generation !== generation) {
    forgetAttempt(profile, launch)
    return retryVotePage(event, 409)
  }
  if (attempts.get(profile)?.get(launch) !== attempt) return retryVotePage(event, 410)
  if (saved && !('error' in result)) {
    personalDb().prepare(`INSERT INTO youtube_write_grant(owner,credential,granted_at,expires_at) VALUES(?,?,?,?)
      ON CONFLICT(owner) DO UPDATE SET credential=excluded.credential,granted_at=excluded.granted_at,expires_at=excluded.expires_at`)
      .run(current.owner, saved.credential, saved.grantedAt, saved.expiresAt)
  }
  attempt.result = result
  clearTimeout(attempt.timer)
  attempt.timer = setTimeout(() => forgetAttempt(profile, launch), options.maxAge * 1000).unref()

  const message = 'error' in result ? 'No se completó la autorización.' : 'Autorización recibida.'
  setHeader(event, 'Content-Type', 'text/html; charset=utf-8')
  return send(event, `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Votar en YouTube</title><main><h1>${message}</h1><p>Puedes cerrar esta ventana y volver a Mis Shorts.</p></main><script nonce="${event.context.scriptNonce ?? ''}">window.close()</script></html>`)
}

export function takePersonalVoteGrant(ticket: unknown, connection: Connection) {
  const state = voteState(ticket)
  for (const [launch, attempt] of attempts.get(connection.profile) ?? []) {
    if (attempt.state !== state || attempt.generation !== connection.generation || !attempt.result) continue
    const result = attempt.result
    forgetAttempt(connection.profile, launch)
    if ('error' in result) return result
    const seconds = Math.floor((result.expires - Date.now()) / 1000)
    if (seconds <= 0) return { error: 'La autorización de Google ha caducado.' }
    return { access_token: result.access_token, scope: result.scope, expires_in: seconds }
  }
  return null
}
