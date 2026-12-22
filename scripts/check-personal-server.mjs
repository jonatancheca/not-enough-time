import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, readFile, rmdir, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from '@playwright/test'
import { Readable } from 'node:stream'
import { test } from 'node:test'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'

const environment = {
  SystemRoot: process.env.SystemRoot, NODE_ENV: 'production', NITRO_HOST: '127.0.0.1', NITRO_PORT: '0',
  NUXT_PUBLIC_PERSONAL_SERVER: 'true', NET_DATABASE: ':memory:'
}
const access = {
  NET_ORIGIN: 'https://app.example.test', NET_ACCESS_ISSUER: 'https://identity.example.test', NET_ACCESS_AUD: 'fixture'
}
const entry = '.output/server/index.mjs'

test('personal server refuses incomplete or insecure production configuration', async () => {
  for (const invalid of [{ NET_ORIGIN: '' }, { NET_ORIGIN: 'http://127.0.0.1' }, { NET_ACCESS_ISSUER: 'http://issuer.test' }, { NET_ACCESS_AUD: '' }]) {
    const child = spawn(process.execPath, [entry], { env: { ...environment, ...access, ...invalid }, timeout: 8000 })
    let error = ''
    child.stderr.on('data', (data) => {
      error += data
    })
    const [code] = await once(child, 'close')
    assert.notEqual(code, null, 'Server stayed alive with invalid configuration')
    assert.notEqual(code, 0)
    assert.match(error, /Production requires HTTPS origins/)
  }
})

test('personal SSR enforces Access and authorizes only its own inline scripts', async (t) => {
  const config = await mkdtemp(join(tmpdir(), 'personal-server-test-'))
  await writeFile(join(config, 'google.json'), JSON.stringify({ client_id: 'fixture', client_secret: 'fixture' }))
  await writeFile(join(config, 'token.key'), Buffer.alloc(32, 1).toString('base64'))
  t.after(async () => {
    await unlink(join(config, 'google.json'))
    await unlink(join(config, 'token.key'))
    await rmdir(config)
  })
  const keys = await generateKeyPair('RS256')
  const jwk = await exportJWK(keys.publicKey)
  const discovery = access.NET_ACCESS_ISSUER + '/cdn-cgi/access/certs'
  // Stub key discovery and Gravatar. The compiled middleware verifies a real signature.
  const keyFixture = `globalThis.fetch = async (url) => {
    if (String(url).startsWith('https://gravatar.com/avatar/')) {
      const expected = (await import('node:crypto')).createHash('sha256').update('person@example.test').digest('hex')
      if (String(url) !== 'https://gravatar.com/avatar/' + expected + '?s=96&d=404') throw new Error('Unexpected avatar lookup')
      return new Response('fixture', { headers: { 'Content-Type': 'image/png' } })
    }
    if (String(url) !== ${JSON.stringify(discovery)}) throw new Error('Unexpected external request in fixture');
    return Response.json({ keys: [${JSON.stringify(jwk)}] })
  }`
  const preload = 'data:text/javascript,' + encodeURIComponent(keyFixture)
  const child = spawn(process.execPath, ['--import', preload, entry], { env: { ...environment, ...access, NET_CONFIG_DIR: config }, timeout: 60000 })
  const closed = once(child, 'close')
  t.after(async () => {
    child.kill()
    await closed
  })
  let log = ''
  child.stderr.on('data', (data) => {
    log += data
  })
  const origin = await new Promise((resolve, reject) => {
    child.stdout.on('data', (data) => {
      log += data
      const match = /Listening on (http:\/\/127\.0\.0\.1:\d+)/.exec(log)
      if (match) resolve(match[1])
    })
    closed.then(() => reject(new Error(log)))
  })
  const token = await new SignJWT({ email: 'person@example.test' }).setProtectedHeader({ alg: 'RS256' })
    .setIssuer(access.NET_ACCESS_ISSUER).setAudience(access.NET_ACCESS_AUD).setExpirationTime('1m').sign(keys.privateKey)
  const headers = { 'cf-access-jwt-assertion': token }
  const sessionUrl = origin + '/api/personal/session'
  const anonymous = await fetch(sessionUrl)
  assert.equal(anonymous.status, 401)
  assert.equal(anonymous.headers.get('x-net-origin'), '1')
  const session = await fetch(sessionUrl, { headers })
  assert.equal(session.status, 200)
  assert.equal(session.headers.get('cache-control'), 'private, no-store')
  const { profileKey, accessEmail } = await session.json()
  assert.equal(accessEmail, 'person@example.test')
  const avatarUrl = origin + '/api/personal/avatar'
  assert.equal((await fetch(avatarUrl)).status, 401)
  const avatar = await fetch(avatarUrl, { headers })
  assert.equal(avatar.headers.get('cache-control'), 'private, no-store')
  assert.equal(avatar.headers.get('content-type'), 'image/png')
  assert.equal(await avatar.text(), 'fixture')
  assert.match(profileKey, /^[a-f0-9]{64}$/)
  const connect = (body, expectedProfile = profileKey) => fetch(origin + '/api/personal/connect', {
    method: 'POST', headers: { ...headers, 'origin': access.NET_ORIGIN, 'x-net-profile': expectedProfile }, body
  })
  const oversized = Readable.toWeb(Readable.from([Buffer.alloc(32768), Buffer.alloc(32769)]))
  assert.equal((await fetch(origin + '/api/personal/connect', {
    method: 'POST', headers: { ...headers, origin: access.NET_ORIGIN }, body: oversized, duplex: 'half'
  })).status, 413)
  assert.equal((await connect('{}', 'previous-profile')).status, 409)
  const authorization = await connect('{}')
  assert.equal(authorization.status, 200)
  assert.equal(new URL((await authorization.json()).url).hostname, 'accounts.google.com')

  let previousNonce
  for (const path of ['/', '/shorts/', '/podcasts/', '/videos/', '/configuracion/']) {
    const page = await fetch(origin + path, { headers })
    assert.equal(page.status, 200)
    const policy = page.headers.get('content-security-policy')
    assert.ok(policy.includes(`frame-ancestors 'none'`))
    const nonce = /'nonce-([^']+)'/.exec(policy)?.[1]
    assert.ok(nonce && nonce !== previousNonce)
    previousNonce = nonce
    const html = await page.text()
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
    const inline = scripts.filter(([, attrs, code]) => code.trim() && !/\bsrc=|type="application\/json"/i.test(attrs))
    assert.ok(inline.length)
    for (const [, attrs] of inline) assert.ok(attrs.includes(`nonce="${nonce}"`), 'SSR emitted a blocked inline script')
  }
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ serviceWorkers: 'block' })
  await page.route('**/*', (route) => {
    if (new URL(route.request().url()).origin === origin) {
      return route.continue({ headers: { ...route.request().headers(), ...headers } })
    }
    return route.fulfill({ contentType: 'application/javascript', body: '' })
  })
  await page.addInitScript(() => {
    window.blockedScripts = []
    document.addEventListener('securitypolicyviolation', (event) => {
      if (event.effectiveDirective.startsWith('script-src')) window.blockedScripts.push(event.blockedURI)
    })
  })
  const hydrated = page.waitForResponse((response) => response.url() === sessionUrl && response.status() === 200)
  await page.goto(origin)
  await hydrated
  assert.deepEqual(await page.evaluate(() => window.blockedScripts), [])
  const inventory = JSON.parse(await readFile('.output/server/package.json', 'utf8'))
  console.log('External server packages:', Object.keys(inventory.dependencies).sort().join(', '))
})
