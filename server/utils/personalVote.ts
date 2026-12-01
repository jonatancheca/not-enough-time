import { createHash, randomBytes, randomUUID } from 'node:crypto'
import type { H3Event } from 'h3'
import { YOUTUBE_VOTE_SCOPE } from '../../app/lib/youtubeAuth'
import { readConnection } from './personalDatabase'
import { exchangePersonalCode, googleAuthorizationUrl, personalDb, personalStateCookieOptions, PERSONAL_STATE_MAX_AGE_SECONDS } from './personalYoutube'

// Only the originating player has the ticket. Google and the consent window see its digest.
function voteState(ticket: unknown) {
  if (typeof ticket !== 'string' || !/^[0-9a-f-]{36}$/.test(ticket)) throw createError({ statusCode: 400 })
  return 'vote-' + createHash('sha256').update(ticket).digest('hex')
}

type VoteResult = { error: string } | { access_token: string, scope: string, expires: number }
const completed = new Map<string, { generation: string, result: VoteResult }>()
const launchLifetimeMs = 120_000
const pending = new Map<string, { generation: string, state: string, verifier: string, openUntil: number }>()

function registerVoteConsent(ticket: unknown, generation: string) {
  const state = voteState(ticket)
  const launch = randomUUID()
  pending.set(launch, { generation, state, verifier: randomBytes(32).toString('base64url'), openUntil: Date.now() + launchLifetimeMs })
  // A browser that already reached Google can still return while its callback cookie is valid.
  setTimeout(() => pending.delete(launch), launchLifetimeMs + PERSONAL_STATE_MAX_AGE_SECONDS * 1000).unref()
  return launch
}

export function preparePersonalVoteConsent(ticket: unknown, generation: string) {
  return { url: '/api/personal/vote-consent/' + registerVoteConsent(ticket, generation) }
}

function retryVotePage(event: H3Event, status: 409 | 410) {
  const message = status === 409 ? 'La conexión de YouTube ha cambiado.' : 'Este enlace de autorización ya no está disponible.'
  setResponseStatus(event, status)
  setHeader(event, 'Content-Type', 'text/html; charset=utf-8')
  return send(event, `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Votar en YouTube</title><main><h1>${message}</h1><p>Vuelve a Mis Shorts y pulsa «Me gusta» para iniciar una nueva autorización.</p><a href="/shorts/">Volver a Mis Shorts</a></main></html>`)
}

export function openPersonalVoteConsent(event: H3Event, launch: unknown) {
  if (!event.context.personalOrigin) throw createError({ statusCode: 404 })
  const attempt = typeof launch === 'string' && pending.get(launch)
  if (!attempt || Date.now() >= attempt.openUntil) return retryVotePage(event, 410)
  const connection = readConnection(personalDb(), event.context.personalProfile)
  if (!connection?.credential || connection.generation !== attempt.generation) return retryVotePage(event, 409)
  const { generation, state, verifier } = attempt
  const options = personalStateCookieOptions(event)
  setCookie(event, (options.secure ? '__Secure-' : '') + state, [generation, verifier, launch].join('.'), options)
  return sendRedirect(event, googleAuthorizationUrl(event, state, verifier, YOUTUBE_VOTE_SCOPE, false), 303)
}

export async function startPersonalVoteConsent(event: H3Event) {
  const body = await readBody(event)
  const connection = readConnection(personalDb(), event.context.personalProfile)
  if (!connection?.credential || connection.generation !== body?.generation) throw createError({ statusCode: 409 })
  return openPersonalVoteConsent(event, registerVoteConsent(body.ticket, connection.generation))
}

export async function finishPersonalVoteConsent(event: H3Event, state: string) {
  const options = personalStateCookieOptions(event)
  const cookie = (options.secure ? '__Secure-' : '') + state
  const [generation, verifier, launch] = (getCookie(event, cookie) ?? '').split('.')
  deleteCookie(event, cookie, { path: options.path })
  if (!generation || !verifier) throw createError({ statusCode: 400, statusMessage: 'Invalid OAuth state' })
  // A cookie from a previous server version has no matching pending attempt.
  if (!launch) return retryVotePage(event, 410)
  const attempt = pending.get(launch)
  if (attempt?.state !== state || attempt.generation !== generation || attempt.verifier !== verifier) return retryVotePage(event, 410)
  if (readConnection(personalDb(), event.context.personalProfile)?.generation !== generation) return retryVotePage(event, 409)
  // Both browsers may open the URL. Only one callback may exchange the authorization code.
  pending.delete(launch)

  const { code } = getQuery(event)
  let result: VoteResult = { error: 'Google no concedió el permiso para votar.' }
  if (typeof code === 'string' && readConnection(personalDb(), event.context.personalProfile)?.generation === generation) {
    try {
      const token = await exchangePersonalCode(event, code, verifier)
      if (token.scope?.split(/\s+/).includes(YOUTUBE_VOTE_SCOPE) && token.expires > Date.now()) {
        result = { access_token: token.access, scope: token.scope, expires: token.expires }
      }
    } catch {
      result = { error: 'No se pudo completar la autorización de Google. Vuelve a intentarlo.' }
    }
  }
  completed.set(state, { generation, result })
  setTimeout(() => completed.delete(state), options.maxAge * 1000).unref()

  const message = 'error' in result ? 'No se completó la autorización.' : 'Autorización recibida.'
  setHeader(event, 'Content-Type', 'text/html; charset=utf-8')
  return send(event, `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Votar en YouTube</title><main><h1>${message}</h1><p>Puedes cerrar esta ventana y volver a Mis Shorts.</p></main><script>window.close()</script></html>`)
}

export function takePersonalVoteGrant(ticket: unknown, generation: string) {
  const state = voteState(ticket)
  const entry = completed.get(state)
  if (!entry || entry.generation !== generation) return null
  completed.delete(state)
  const result = entry.result
  if ('error' in result) return result
  return { access_token: result.access_token, scope: result.scope, expires_in: Math.floor((result.expires - Date.now()) / 1000) }
}
