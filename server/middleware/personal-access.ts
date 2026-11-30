import { createRemoteJWKSet, jwtVerify } from 'jose'

let keys: ReturnType<typeof createRemoteJWKSet> | undefined

export default defineEventHandler(async (event) => {
  const origin = process.env.NET_ORIGIN
  if (!origin) {
    if (getRequestURL(event).pathname.startsWith('/api/personal/')) throw createError({ statusCode: 404 })
    return
  }
  const endpoint = new URL(origin)
  if (endpoint.protocol === 'https:') {
    const issuer = process.env.NET_ACCESS_ISSUER
    const audience = process.env.NET_ACCESS_AUD
    const email = process.env.NET_OWNER_EMAIL
    if (!issuer || !audience || !email) throw createError({ statusCode: 503, statusMessage: 'Access pending configuration' })
    const token = getHeader(event, 'cf-access-jwt-assertion')
    if (!token) throw createError({ statusCode: 403 })
    try {
      keys ??= createRemoteJWKSet(new URL('/cdn-cgi/access/certs', issuer))
      const { payload } = await jwtVerify(token, keys, { issuer, audience, algorithms: ['RS256'], requiredClaims: ['exp', 'email'] })
      if (typeof payload.email !== 'string' || payload.email.toLowerCase() !== email.toLowerCase()) throw new Error()
    } catch {
      throw createError({ statusCode: 403 })
    }
  } else if (endpoint.hostname !== '127.0.0.1' || getHeader(event, 'host') !== endpoint.host
    || !['127.0.0.1', '::ffff:127.0.0.1'].includes(event.node.req.socket.remoteAddress ?? '')) {
    throw createError({ statusCode: 403 })
  }
  if (event.path.startsWith('/api/personal/')) {
    setHeader(event, 'Cache-Control', 'private, no-store')
    setHeader(event, 'Referrer-Policy', 'no-referrer')
    if (!['GET', 'HEAD'].includes(event.method) && getHeader(event, 'origin') !== endpoint.origin) {
      throw createError({ statusCode: 403 })
    }
  }
})
