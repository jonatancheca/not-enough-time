import { createHash, randomBytes, randomUUID } from 'node:crypto'
import type { H3Event } from 'h3'
import { YOUTUBE_VOTE_SCOPE } from '../../app/lib/youtubeAuth'
import { readConnection } from './personalDatabase'
import { exchangePersonalCode, googleAuthorizationUrl, personalDb, personalStateCookieOptions } from './personalYoutube'

// Only the originating player has the ticket. Google and the consent window see its digest.
function voteState(ticket: unknown) {
  if (typeof ticket !== 'string' || !/^[0-9a-f-]{36}$/.test(ticket)) throw createError({ statusCode: 400 })
  return 'vote-' + createHash('sha256').update(ticket).digest('hex')
}

type VoteResult = { error: string } | { access_token: string, scope: string, expires: number }
const completed = new Map<string, { generation: string, result: VoteResult }>()
const pending = new Map<string, { generation: string, state: string }>()

export function preparePersonalVoteConsent(ticket: unknown, generation: string) {
  const state = voteState(ticket)
  const launch = randomUUID()
  pending.set(launch, { generation, state })
  setTimeout(() => pending.delete(launch), 120_000).unref()
  return { url: '/api/personal/vote-consent?launch=' + launch }
}

export function openPersonalVoteConsent(event: H3Event) {
  const launch = getQuery(event).launch
  const key = typeof launch === 'string' ? launch : ''
  const attempt = pending.get(key)
  if (!attempt) throw createError({ statusCode: 410, statusMessage: 'Vote authorization expired' })
  pending.delete(key)
  const connection = readConnection(personalDb())
  if (!connection?.credential || connection.generation !== attempt.generation) throw createError({ statusCode: 409 })
  return redirectToVoteConsent(event, attempt.generation, attempt.state)
}

export async function startPersonalVoteConsent(event: H3Event) {
  const body = await readBody(event)
  const connection = readConnection(personalDb())
  if (!connection?.credential || connection.generation !== body?.generation) throw createError({ statusCode: 409 })
  return redirectToVoteConsent(event, connection.generation, voteState(body.ticket))
}

function redirectToVoteConsent(event: H3Event, generation: string, state: string) {
  const verifier = randomBytes(32).toString('base64url')
  const options = personalStateCookieOptions(event)
  setCookie(event, (options.secure ? '__Secure-' : '') + state, generation + '.' + verifier, options)
  return sendRedirect(event, googleAuthorizationUrl(event, state, verifier, YOUTUBE_VOTE_SCOPE, false), 303)
}

export async function finishPersonalVoteConsent(event: H3Event, state: string) {
  const options = personalStateCookieOptions(event)
  const cookie = (options.secure ? '__Secure-' : '') + state
  const [generation, verifier] = (getCookie(event, cookie) ?? '').split('.')
  deleteCookie(event, cookie, { path: options.path })
  if (!generation || !verifier) throw createError({ statusCode: 400, statusMessage: 'Invalid OAuth state' })

  const { code } = getQuery(event)
  let result: VoteResult = { error: 'Google no concedió el permiso para votar.' }
  if (typeof code === 'string' && readConnection(personalDb())?.generation === generation) {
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
