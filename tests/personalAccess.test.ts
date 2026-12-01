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
    .use(h3.defineEventHandler((event) => ({ profile: event.context.personalProfile })))
  const serve = h3.toWebHandler(app)
  const call = (jwt?: string) => serve(new Request(origin + '/api/personal/session', {
    headers: jwt ? { 'cf-access-jwt-assertion': jwt } : {}
  }))
  const sign = (email: string, aud = audience) => new SignJWT({ email }).setProtectedHeader({ alg: 'RS256' })
    .setIssuer(issuer).setAudience(aud).setExpirationTime('1h').sign(keys.privateKey)
  expect((await call()).status).toBe(403)
  expect((await call(await sign('other@example.test', 'other-app'))).status).toBe(403)
  for (const email of ['Owner@example.test', 'Guest@example.test']) {
    expect(await (await call(await sign(email))).json()).toEqual({ profile: email.toLowerCase() })
  }
})
