import * as h3 from 'h3'
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose'
import { afterAll, expect, it, vi } from 'vitest'

vi.mock('jose', async (original) => ({ ...await original<typeof import('jose')>(), createRemoteJWKSet: vi.fn() }))
afterAll(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

it('selects each profile from its verified Access token', async () => {
  const issuer = 'https://identity.example.test'
  const origin = 'https://app.example.test'
  const audience = 'application'
  vi.stubEnv('NET_ORIGIN', origin)
  vi.stubEnv('NET_ACCESS_ISSUER', issuer)
  vi.stubEnv('NET_ACCESS_AUD', audience)
  vi.stubGlobal('isPersonalDevelopment', () => false)
  for (const name of ['createError', 'defineEventHandler', 'getHeader', 'getRequestURL', 'setHeader'] as const) vi.stubGlobal(name, h3[name])
  const keys = await generateKeyPair('RS256')
  const jwks = createLocalJWKSet({ keys: [await exportJWK(keys.publicKey)] })
  const { createRemoteJWKSet } = await import('jose')
  vi.mocked(createRemoteJWKSet).mockImplementation(() => Object.assign(jwks, {
    coolingDown: false, fresh: true, reloading: false, reload: async () => {}
  }))
  const app = h3.createApp().use((await import('../server/middleware/personal-access')).default)
    .use(h3.defineEventHandler((event) => {
      if (event.method === 'POST' && h3.getHeader(event, 'content-type')?.startsWith('application/')) return h3.readBody(event)
      return { profile: event.context.personalProfile }
    }))
  const serve = h3.toWebHandler(app)
  const call = (jwt?: string, init: RequestInit = {}) => serve(new Request(origin + '/api/personal/session', {
    ...init, headers: { ...(jwt && { 'cf-access-jwt-assertion': jwt }), ...init.headers }
  }))
  const sign = (email?: string, options: { aud?: string, iss?: string, exp?: number, key?: CryptoKey } = {}) => new SignJWT({ email })
    .setProtectedHeader({ alg: 'RS256' }).setIssuer(options.iss ?? issuer).setAudience(options.aud ?? audience)
    .setExpirationTime(options.exp ?? '1h').sign(options.key ?? keys.privateKey)
  const otherKeys = await generateKeyPair('RS256')
  const missing = await call()
  expect(missing.status).toBe(401)
  expect(missing.headers.get('x-net-origin')).toBe('1')
  expect((await missing.json()).statusMessage).toBe('Access session required')
  expect((await call(await sign('owner@example.test', { exp: 1 }))).status).toBe(401)
  for (const invalid of [{ aud: 'other-app' }, { iss: 'https://other.example.test' }, { key: otherKeys.privateKey }]) {
    expect((await call(await sign('owner@example.test', invalid))).status).toBe(403)
  }
  expect((await call(await sign())).status).toBe(403)
  const token = await sign('owner@example.test')
  expect((await call(token, { method: 'POST' })).status).toBe(403)
  expect((await call(token, { method: 'POST', headers: { origin: 'https://other.example.test' } })).status).toBe(403)
  const post = (body: string, headers = {}) => call(token, { method: 'POST', headers: { origin, ...headers }, body })
  const ok = await post('{}')
  expect(ok.status).toBe(200)
  expect(ok.headers.get('cache-control')).toBe('private, no-store')
  expect(ok.headers.get('content-security-policy')).toContain('frame-ancestors \'none\'')
  expect((await post('{}', { 'content-length': '65537' })).status).toBe(413)
  expect((await post('x'.repeat(65537))).status).toBe(413)
  expect((await post('x'.repeat(65536))).status).toBe(200)
  expect(await (await post('{"minutes":5}', { 'content-type': 'application/json' })).json()).toEqual({ minutes: 5 })
  expect(await (await post('ticket=example', { 'content-type': 'application/x-www-form-urlencoded' })).json()).toEqual({ ticket: 'example' })
  for (const email of ['Owner@example.test', 'Guest@example.test']) {
    expect(await (await call(await sign(email))).json()).toEqual({ profile: email.toLowerCase() })
  }
  vi.stubEnv('NET_ACCESS_AUD', '')
  expect((await call(token)).status).toBe(503)
})
