import { createHash, randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as h3 from 'h3'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { YOUTUBE_VOTE_SCOPE } from '../app/lib/youtubeAuth'
import { personalDb } from '../server/utils/personalYoutube'

const origin = 'https://personal.example'
const generation = randomUUID()
let request: h3.WebHandler
let configDir: string

beforeAll(async () => {
  for (const name of ['createError', 'defineEventHandler', 'deleteCookie', 'getCookie', 'getHeader', 'getQuery', 'getRouterParam',
    'readBody', 'send', 'sendNoContent', 'sendRedirect', 'setCookie', 'setHeader', 'setResponseStatus'] as const) vi.stubGlobal(name, h3[name])
  vi.stubEnv('NET_DATABASE', ':memory:')
  configDir = mkdtempSync(join(tmpdir(), 'vote-consent-'))
  vi.stubEnv('NET_CONFIG_DIR', configDir)
  writeFileSync(join(configDir, 'google.json'), JSON.stringify({ client_id: 'test', client_secret: 'fixture' }))
  writeFileSync(join(configDir, 'token.key'), Buffer.alloc(32).toString('base64'))
  personalDb().prepare('INSERT INTO connection(profile,owner,generation,credential) VALUES(\'local\',?,?,?)').run('owner', generation, 'read-grant')
  const router = h3.createRouter().use('/api/personal/:action', (await import('../server/api/personal/[action]')).default)
    .use('/api/personal/vote-consent', (await import('../server/api/personal/vote-consent/index')).default)
    .get('/api/personal/vote-consent/:launch', (await import('../server/api/personal/vote-consent/[launch].get')).default)
  request = h3.toWebHandler(h3.createApp().use(router))
})
afterAll(() => {
  personalDb().close()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  rmSync(configDir, { recursive: true, force: true })
})

const call = (path: string, init?: RequestInit) => request(new Request(origin + '/api/personal/' + path, init), { personalOrigin: origin, personalProfile: 'local' })
const prepare = (ticket: string, session = generation) => call('vote-prepare', {
  method: 'POST', headers: { 'x-net-generation': session, 'Content-Type': 'application/json' }, body: JSON.stringify({ ticket })
})

it('keeps already-open players using form POST working', async () => {
  const start = await call('vote-consent', { method: 'POST', body: new URLSearchParams({ ticket: randomUUID(), generation }) })
  expect(start.status).toBe(303)
})

it('requires the same connection at preparation and at browser handoff', async () => {
  const ticket = randomUUID()
  expect((await prepare(ticket, randomUUID())).status).toBe(409)
  const { url } = await (await prepare(ticket)).json()
  personalDb().prepare('UPDATE connection SET generation=?').run(randomUUID())
  try {
    expect((await request(new Request(origin + url), { personalOrigin: origin, personalProfile: 'local' })).status).toBe(409)
  } finally {
    personalDb().prepare('UPDATE connection SET generation=?').run(generation)
  }
})

it('gives the player a recovery link when a navigation loses its launch identifier', async () => {
  for (const path of ['vote-consent', 'vote-consent?launch=' + randomUUID()]) {
    const response = await call(path)
    expect(response.status).toBe(410)
    expect(response.headers.get('set-cookie')).toBeNull()
    expect(await response.text()).toContain('href="/shorts/"')
  }
})

it('expires navigation without interrupting consent already opened at Google', async () => {
  vi.useFakeTimers()
  try {
    const { url } = await (await prepare(randomUUID())).json()
    const open = () => request(new Request(origin + url), { personalOrigin: origin, personalProfile: 'local' })
    const start = await open()
    expect(start.status).toBe(303)
    vi.advanceTimersByTime(120_000)
    const expired = await open()
    expect(expired.status).toBe(410)
    expect(await expired.text()).toContain('Volver a Mis Shorts')
    expect(expired.headers.get('set-cookie')).toBeNull()
    const state = new URL(start.headers.get('location')!).searchParams.get('state')
    const cookie = start.headers.get('set-cookie')!.split(';')[0]!
    expect((await call('callback?error=access_denied&state=' + state, { headers: { cookie } })).status).toBe(200)
  } finally {
    vi.useRealTimers()
  }
})

it.each(['owner', 'other-channel', 'denied', 'reconnected'])('delivers only a valid grant from the connected channel (%s)', async (scenario) => {
  const allowed = scenario !== 'denied'
  const ticket = randomUUID()
  const poll = (session = generation) => call('vote-grant', {
    method: 'POST', headers: { 'x-net-generation': session, 'Content-Type': 'application/json' }, body: JSON.stringify({ ticket })
  })
  const prepared = await prepare(ticket)
  expect(prepared.status).toBe(200)
  const { url: handoff } = await prepared.json()
  expect(handoff).not.toContain(ticket)
  expect(handoff).not.toContain(generation)
  expect(new URL(handoff, origin).search).toBe('')
  const open = () => request(new Request(origin + handoff), { personalOrigin: origin, personalProfile: 'local' })
  const start = await open()
  expect(start.status).toBe(303)
  // The installed app and the external browser can navigate the same URL with independent cookie jars.
  const reopened = await open()
  expect(reopened.status).toBe(303)
  expect(reopened.headers.get('location')).toBe(start.headers.get('location'))
  const oldLink = 'vote-consent?launch=' + handoff.split('/').pop()
  expect((await call(oldLink)).headers.get('location')).toBe(start.headers.get('location'))
  const url = new URL(start.headers.get('location')!)
  expect(url.searchParams.get('scope')).toBe(YOUTUBE_VOTE_SCOPE)
  expect(url.searchParams.get('access_type')).toBe('offline')
  expect(url.searchParams.get('redirect_uri')).toBe(origin + '/api/personal/callback')
  expect(url.href).not.toContain(ticket)
  const cookie = reopened.headers.get('set-cookie')!
  expect(cookie).toMatch(/HttpOnly/i)
  expect(cookie).toMatch(/SameSite=Lax/i)
  expect(await (await poll()).json()).toEqual({ grant: null })
  const exchange = vi.fn(async (init: RequestInit) => {
    const fields = init.body as URLSearchParams
    expect(fields.get('code')).toBe('test-code')
    expect(createHash('sha256').update(fields.get('code_verifier')!).digest('base64url')).toBe(url.searchParams.get('code_challenge'))
    return Response.json({ access_token: 'write-grant', scope: YOUTUBE_VOTE_SCOPE, expires_in: 3600 })
  })
  vi.stubGlobal('fetch', async (input: string | URL, init: RequestInit) => {
    if (String(input) === 'https://oauth2.googleapis.com/token') return exchange(init)
    expect(String(input)).toMatch(/^https:\/\/www\.googleapis\.com\/youtube\/v3\/channels\?/)
    if (scenario === 'reconnected') personalDb().prepare('UPDATE connection SET generation=? WHERE profile=?').run(randomUUID(), 'local')
    return Response.json({ items: [{ id: scenario }] })
  })
  const callback = 'callback?state=' + url.searchParams.get('state') + (allowed ? '&code=test-code' : '&error=access_denied')
  expect((await call(callback)).status).toBe(400)
  const returned = await call(callback, { headers: { cookie: cookie.split(';')[0]! } })
  if (scenario === 'reconnected') {
    try {
      expect(returned.status).toBe(409)
      expect((await poll()).status).toBe(409)
    } finally {
      personalDb().prepare('UPDATE connection SET generation=? WHERE profile=?').run(generation, 'local')
    }
    expect((await (await poll()).json()).grant).toBeNull()
    return
  }
  expect(returned.status).toBe(200)
  const text = await returned.text()
  expect(text).toContain('volver a Mis Shorts')
  expect(text).not.toContain('write-grant')
  expect((await open()).status).toBe(410)
  expect(exchange).toHaveBeenCalledTimes(allowed ? 1 : 0)
  expect((await poll(randomUUID())).status).toBe(409)
  const { grant } = await (await poll()).json()
  if (scenario === 'other-channel') expect(grant).toEqual({ error: expect.stringContaining('misma cuenta') })
  else if (allowed) expect(grant).toMatchObject({ access_token: 'write-grant', scope: YOUTUBE_VOTE_SCOPE })
  else expect(grant.error).toContain('no concedió')
  const replay = await call(callback, { headers: { cookie: start.headers.get('set-cookie')!.split(';')[0]! } })
  expect(replay.status).toBe(410)
  expect(exchange).toHaveBeenCalledTimes(allowed ? 1 : 0)
  expect(await (await poll()).json()).toEqual({ grant: null })
  expect(personalDb().prepare('SELECT credential FROM connection').get()?.credential).toBe('read-grant')
})

it('remembers write consent across visits and asks again on use after expiry or revocation', async () => {
  const requestGrant = () => call('vote-prepare', {
    method: 'POST', headers: { 'x-net-generation': generation, 'content-type': 'application/json' },
    body: JSON.stringify({ ticket: randomUUID(), reuse: true })
  })
  const day = 86400_000
  const grantedAt = Date.now()
  const clock = vi.spyOn(Date, 'now').mockReturnValue(grantedAt)
  const db = personalDb()
  let refreshStatus = 200
  const fetcher = vi.fn(async (input: string | URL, init: RequestInit) => {
    if (String(input).startsWith('https://www.googleapis.com/youtube/v3/channels')) return Response.json({ items: [{ id: 'owner' }] })
    const fields = init.body as URLSearchParams
    if (fields.get('grant_type') === 'authorization_code') {
      return Response.json({ access_token: 'initial', refresh_token: 'renewable', scope: YOUTUBE_VOTE_SCOPE })
    }
    expect(fields.get('refresh_token')).toBe('renewable')
    return refreshStatus === 200
      ? Response.json({ access_token: 'renewed', expires_in: 3600 })
      : Response.json({ error: refreshStatus === 400 ? 'invalid_grant' : 'temporarily_unavailable' }, { status: refreshStatus })
  })
  vi.stubGlobal('fetch', fetcher)
  try {
    const { url } = await (await requestGrant()).json()
    const handoff = await call(url.replace('/api/personal/', ''))
    const state = new URL(handoff.headers.get('location')!).searchParams.get('state')
    const cookie = handoff.headers.get('set-cookie')!.split(';')[0]!
    expect((await call('callback?code=ok&state=' + state, { headers: { cookie } })).status).toBe(200)
    const saved = db.prepare('SELECT * FROM youtube_write_grant WHERE owner=?').get('owner')!
    expect(saved).toMatchObject({ granted_at: grantedAt, expires_at: grantedAt + 7 * day })
    expect(saved.credential).not.toBe('renewable')

    clock.mockReturnValue(grantedAt + 7 * day - 5000)
    expect(await (await requestGrant()).json()).toEqual({ grant: { access_token: 'renewed', scope: YOUTUBE_VOTE_SCOPE, expires_in: 5 } })
    refreshStatus = 503
    expect((await requestGrant()).status).toBe(502)
    expect(db.prepare('SELECT 1 FROM youtube_write_grant').get()).toBeTruthy()
    refreshStatus = 400
    expect(await (await requestGrant()).json()).toMatchObject({ url: expect.stringContaining('vote-consent') })
    expect(db.prepare('SELECT 1 FROM youtube_write_grant').get()).toBeUndefined()
    expect(db.prepare('SELECT credential FROM connection WHERE owner=?').get('owner')?.credential).toBe('read-grant')

    db.prepare('INSERT INTO youtube_write_grant(owner,credential,granted_at,expires_at) VALUES(?,?,?,?)')
      .run('owner', saved.credential!, grantedAt, grantedAt + 7 * day)
    clock.mockReturnValue(grantedAt + 7 * day)
    fetcher.mockClear()
    expect(await (await requestGrant()).json()).toMatchObject({ url: expect.stringContaining('vote-consent') })
    expect(fetcher).not.toHaveBeenCalled()
  } finally {
    clock.mockRestore()
    db.exec('DELETE FROM youtube_write_grant')
  }
})

it('rejects an oversized reference before contacting YouTube', async () => {
  const fetcher = vi.fn()
  vi.stubGlobal('fetch', fetcher)
  const response = await call('vertical-reference', {
    method: 'POST', headers: { 'x-net-generation': generation, 'content-type': 'application/json' },
    body: JSON.stringify({ videoIds: Array.from({ length: 501 }, (_, i) => String(i)) })
  })
  expect(response.status).toBe(400)
  expect(fetcher).not.toHaveBeenCalled()
})

it('bounds open consent per profile and frees expired attempts', async () => {
  vi.useFakeTimers()
  try {
    const { preparePersonalVoteConsent } = await import('../server/utils/personalVote')
    const { readConnection } = await import('../server/utils/personalDatabase')
    const connection = { ...readConnection(personalDb(), 'local')!, profile: 'first-fixture' }
    for (let i = 0; i < 8; i++) preparePersonalVoteConsent(randomUUID(), connection)
    expect(() => preparePersonalVoteConsent(randomUUID(), connection)).toThrow(/Too many/)
    expect(preparePersonalVoteConsent(randomUUID(), { ...connection, profile: 'second-fixture' }).url).toBeTruthy()
    vi.advanceTimersByTime(720_001)
    expect(preparePersonalVoteConsent(randomUUID(), connection).url).toBeTruthy()
    vi.advanceTimersByTime(720_001)
  } finally { vi.useRealTimers() }
})

it('keeps YouTube work bounded per profile and releases capacity after failures', async () => {
  const { withYoutubeCapacity } = await import('../server/utils/personalLimits')
  const work = Promise.withResolvers<string>()
  const pending = Array.from({ length: 3 }, () => withYoutubeCapacity('first', () => work.promise))
  const extra = vi.fn()
  await expect(withYoutubeCapacity('first', extra)).rejects.toMatchObject({ statusCode: 429 })
  expect(extra).not.toHaveBeenCalled()
  await expect(withYoutubeCapacity('second', async () => 'ok')).resolves.toBe('ok')
  work.reject(new Error('fixture'))
  await Promise.allSettled(pending)
  await expect(withYoutubeCapacity('first', async () => 'ok')).resolves.toBe('ok')
})

it('isolates OAuth callbacks, channel ownership and mutations between two profiles', async () => {
  const guest = (path: string, init?: RequestInit) => request(new Request(origin + '/api/personal/' + path, init), {
    personalOrigin: origin, personalProfile: 'guest'
  })
  const post = (body: object, version: string) => ({
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-net-generation': version }, body: JSON.stringify(body)
  })
  expect(await (await guest('session')).json()).toMatchObject({ status: 'disconnected', accountId: null, generation: null })
  expect((await guest('minutes', post({ minutes: 99 }, generation))).status).toBe(409)
  const { url } = await (await prepare(randomUUID())).json()
  expect((await guest(url.replace('/api/personal/', ''))).status).toBe(409)

  let channel = 'owner'
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
    if (String(input).startsWith('https://www.googleapis.com/youtube/v3/channels')) return Response.json({ items: [{ id: channel }] })
    if (String(input) === 'https://oauth2.googleapis.com/token') return Response.json({ access_token: 'read', refresh_token: 'refresh' })
    if (String(input) === 'https://oauth2.googleapis.com/revoke') return new Response(null, { status: 200 })
    throw new Error('Unexpected request')
  }))
  const start = await guest('connect', { method: 'POST' })
  const state = new URL((await start.json()).url).searchParams.get('state')
  const callback = 'callback?code=test&state=' + state
  const headers = { cookie: start.headers.get('set-cookie')!.split(';')[0]! }
  expect((await call(callback, { headers })).status).toBe(409)
  expect((await guest(callback, { headers })).headers.get('location')).toBe('/?youtube=linked')
  expect((await (await guest('session')).json()).accountId).toBeNull()

  channel = 'guest-channel'
  const second = await guest('connect', { method: 'POST' })
  const next = new URL((await second.json()).url).searchParams.get('state')
  const consent = await guest('callback?code=test&state=' + next, { headers: { cookie: second.headers.get('set-cookie')!.split(';')[0]! } })
  expect(consent.headers.get('location')).toBe('/')
  const session = await (await guest('session')).json()
  expect(session.accountId).toBe('guest-channel')
  expect((await call('minutes', post({ minutes: 99 }, session.generation))).status).toBe(409)
  expect((await guest('minutes', post({ minutes: 15 }, session.generation))).status).toBe(204)
  expect((await guest('disconnect', post({}, session.generation))).status).toBe(204)
  expect(await (await call('session')).json()).toMatchObject({ accountId: 'owner', generation })
})
