import { createRemoteJWKSet, jwtVerify } from 'jose'

let keys: ReturnType<typeof createRemoteJWKSet> | undefined

export default defineEventHandler(async (event) => {
  const host = getHeader(event, 'host')
  const local = isPersonalDevelopment()
  const origin = process.env.NET_ORIGIN || (local && loopbackOrigin(host))
  if (!origin) {
    if (getRequestURL(event).pathname.startsWith('/api/personal/')) throw createError({ statusCode: 404 })
    return
  }
  const endpoint = new URL(origin)
  if (endpoint.protocol === 'https:') {
    const issuer = process.env.NET_ACCESS_ISSUER
    const audience = process.env.NET_ACCESS_AUD
    if (!issuer || !audience) throw createError({ statusCode: 503, statusMessage: 'Access pending configuration' })
    const token = getHeader(event, 'cf-access-jwt-assertion')
    if (!token) throw createError({ statusCode: 403 })
    try {
      keys ??= createRemoteJWKSet(new URL('/cdn-cgi/access/certs', issuer))
      const { payload } = await jwtVerify(token, keys, { issuer, audience, algorithms: ['RS256'], requiredClaims: ['exp', 'email'] })
      if (typeof payload.email !== 'string' || !payload.email.trim()) throw new Error()
      event.context.personalProfile = payload.email.trim().toLowerCase()
    } catch {
      throw createError({ statusCode: 403 })
    }
  } else {
    const peer = local ? getHeader(event, 'x-net-dev-peer') : event.node.req.socket.remoteAddress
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
  if (event.path.startsWith('/api/personal/')) {
    setHeader(event, 'Cache-Control', 'private, no-store')
    setHeader(event, 'Referrer-Policy', 'no-referrer')
    const requestOrigin = getHeader(event, 'origin')
    if ((requestOrigin || !['GET', 'HEAD'].includes(event.method)) && requestOrigin !== endpoint.origin) {
      throw createError({ statusCode: 403 })
    }
  }
})
