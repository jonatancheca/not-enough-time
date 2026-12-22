import { randomBytes } from 'node:crypto'
import { createRemoteJWKSet, jwtVerify } from 'jose'
import { productionAccessConfig } from '../utils/personalAccessConfig'
import { limitPersonalBody } from '../utils/personalLimits'

let keys: ReturnType<typeof createRemoteJWKSet> | undefined

export default defineEventHandler(async (event) => {
  const host = getHeader(event, 'host')
  const local = isPersonalDevelopment()
  const origin = process.env.NET_ORIGIN || (local && loopbackOrigin(host))
  if (!origin) {
    if (getRequestURL(event).pathname.startsWith('/api/personal/')) throw createError({ statusCode: 404 })
    return
  }
  const api = event.path.startsWith('/api/personal/')
  if (api) setHeader(event, 'X-NET-Origin', '1')
  if (api || !local) setHeader(event, 'Cache-Control', 'private, no-store')
  if (!local) {
    const nonce = randomBytes(18).toString('base64')
    event.context.scriptNonce = nonce
    setHeader(event, 'Content-Security-Policy', [
      'frame-ancestors \'none\'', 'object-src \'none\'', 'base-uri \'self\'',
      `script-src 'self' 'nonce-${nonce}' https://accounts.google.com/gsi/ https://www.youtube.com https://s.ytimg.com`
    ].join('; '))
    setHeader(event, 'X-Frame-Options', 'DENY')
    setHeader(event, 'X-Content-Type-Options', 'nosniff')
  }
  const endpoint = new URL(origin)
  if (!local || endpoint.protocol === 'https:') {
    let access
    try {
      access = productionAccessConfig()
    } catch {
      throw createError({ statusCode: 503, statusMessage: 'Invalid Access configuration' })
    }
    const { issuer, audience } = access
    const token = getHeader(event, 'cf-access-jwt-assertion')
    if (!token) throw createError({ statusCode: 401, statusMessage: 'Access session required' })
    try {
      keys ??= createRemoteJWKSet(new URL('/cdn-cgi/access/certs', issuer))
      const { payload } = await jwtVerify(token, keys, { issuer, audience, algorithms: ['RS256'], requiredClaims: ['exp', 'email'] })
      if (typeof payload.email !== 'string' || !payload.email.trim()) throw new Error()
      event.context.personalProfile = payload.email.trim().toLowerCase()
      event.context.accessEmail = event.context.personalProfile
    } catch (cause) {
      if ((cause as { code?: string })?.code === 'ERR_JWT_EXPIRED') {
        throw createError({ statusCode: 401, statusMessage: 'Access session required' })
      }
      throw createError({ statusCode: 403 })
    }
  } else {
    const peer = getHeader(event, 'x-net-dev-peer')
    if (loopbackOrigin(host) !== endpoint.origin || !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(peer ?? '')) {
      throw createError({ statusCode: 403 })
    }
    event.context.personalProfile = process.env.NET_LOCAL_PROFILE?.trim().toLowerCase() || 'local'
    // Set the OAuth state cookie on the same host that receives Google's callback.
    if (local && !process.env.NET_ORIGIN && endpoint.hostname !== '127.0.0.1') {
      if (event.method !== 'GET' && event.method !== 'HEAD') throw createError({ statusCode: 403 })
      const request = getRequestURL(event)
      endpoint.hostname = '127.0.0.1'
      endpoint.pathname = request.pathname
      endpoint.search = request.search
      return sendRedirect(event, endpoint.href, 302)
    }
  }
  event.context.personalOrigin = endpoint.origin
  if (api || !['GET', 'HEAD'].includes(event.method)) {
    setHeader(event, 'Referrer-Policy', 'no-referrer')
    const requestOrigin = getHeader(event, 'origin')
    if ((requestOrigin || !['GET', 'HEAD'].includes(event.method)) && requestOrigin !== endpoint.origin) {
      throw createError({ statusCode: 403 })
    }
    if (event.method === 'POST') await limitPersonalBody(event)
  }
})
