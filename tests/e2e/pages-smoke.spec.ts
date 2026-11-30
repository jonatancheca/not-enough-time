import { expect, test } from '@playwright/test'

const basePath = normalizeBasePath(process.env.PLAYWRIGHT_BASE_PATH ?? '/not-enough-time/')
const viewports = [
  { height: 800, name: 'desktop', width: 1280 },
  { height: 844, name: 'mobile-390', width: 390 },
  { height: 800, name: 'mobile-320', width: 320 }
]

test('generated Pages site loads from its subpath without real OAuth or YouTube calls', async ({ page }) => {
  const youtubeRequests = []

  page.on('request', (request) => {
    if (request.url().startsWith('https://www.googleapis.com/youtube/')) {
      youtubeRequests.push(request.url())
    }
  })
  await page.route('https://accounts.google.com/**', async (route) => {
    await route.fulfill({ body: '', contentType: 'text/javascript', status: 200 })
  })

  for (const viewport of viewports) {
    await test.step(viewport.name, async () => {
      await page.setViewportSize({ height: viewport.height, width: viewport.width })
      const response = await page.goto('./', { waitUntil: 'networkidle' })

      expect(response?.ok()).toBe(true)
      await expect(page.getByRole('heading', {
        name: 'Horas publicadas por tus suscripciones'
      })).toBeVisible()
      await expect(page.getByRole('heading', {
        name: 'Conexión con YouTube'
      })).toBeVisible()
      await expect(page.getByText(/Uso personal/i)).toHaveCount(0)
      await expect(page.getByRole('contentinfo').getByRole('link', { name: /Datos obtenidos mediante YouTube Data API/ }))
        .toHaveAttribute('href', 'https://www.youtube.com/')
      await expect(page.getByRole('link', { name: 'Aviso de privacidad', exact: true }))
        .toHaveAttribute('href', `${basePath}privacy/`)
      await expect(page.getByRole('link', { name: 'Términos de uso', exact: true }))
        .toHaveAttribute('href', `${basePath}terms/`)

      const geometry = await page.evaluate(() => {
        const main = document.querySelector('main')
        const bounds = main?.getBoundingClientRect()

        return {
          documentWidth: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
          left: bounds?.left ?? -1,
          right: bounds?.right ?? Number.POSITIVE_INFINITY,
          viewportWidth: window.innerWidth
        }
      })

      expect(geometry.documentWidth).toBeLessThanOrEqual(geometry.viewportWidth + 1)
      expect(geometry.left).toBeGreaterThanOrEqual(0)
      expect(geometry.right).toBeLessThanOrEqual(geometry.viewportWidth + 1)

      const misplacedResources = await page.evaluate((expectedBasePath) => {
        return performance.getEntriesByType('resource')
          .map((entry) => new URL(entry.name))
          .filter((url) => url.origin === window.location.origin)
          .filter((url) => !url.pathname.startsWith(expectedBasePath))
          .map((url) => url.pathname)
      }, basePath)

      expect(misplacedResources).toEqual([])
    })
  }

  expect(youtubeRequests).toEqual([])
})

test('connected account and partial sync appear in the footer', async ({ page }) => {
  let connected = true
  // Load the personal configuration before navigating to the dashboard on the client.
  await page.route('**/terms/', async (route) => {
    const response = await route.fetch()
    const html = (await response.text()).replace('personalServer:false', 'personalServer:true')
    await route.fulfill({ response, body: html })
  })
  await page.route('https://accounts.google.com/**', (route) => route.fulfill({ body: '' }))
  await page.route('**/api/personal/session', (route) => route.fulfill({
    json: { status: connected ? 'connected' : 'disconnected', accountId: connected ? 'owner' : null, generation: 'test' }
  }))
  await page.route('**/api/personal/dashboard', (route) => route.fulfill({
    json: {
      settings: { preferences: { accountId: 'owner', channelRules: {} }, minutes: 30, progress: null },
      snapshot: {
        version: 1, accountId: 'owner', videos: [],
        subscriptions: [{ id: 'channel', title: 'Canal de prueba', avatarUrl: '', url: 'https://www.youtube.com/channel/channel' }],
        channelUpdatedAt: {}, lastCompleteSyncAt: null, failedChannelIds: ['channel'], updatedAt: new Date().toISOString()
      },
      status: 'partial', error: null
    }
  }))
  await page.route('**/api/personal/disconnect', (route) => {
    connected = false
    return route.fulfill({ status: 204 })
  })
  await page.goto('./terms/', { waitUntil: 'networkidle' })
  await page.getByRole('link', { name: 'Volver a Not Enough Time' }).click()

  const footer = page.getByRole('contentinfo')
  await expect(footer.getByText('Cuenta de YouTube conectada')).toBeVisible()
  await expect(footer.getByRole('status')).toContainText('Resultado parcial')
  await expect(page.getByText('Resultado parcial')).toHaveCount(1)
  await footer.getByRole('button', { name: 'Cómo funciona' }).click()
  await footer.getByRole('button', { name: 'Cerrar ayuda' }).click()
  await footer.getByRole('button', { name: 'Desconectar' }).click()
  await expect(page.getByRole('main').getByRole('button', { name: 'Conectar cuenta' })).toBeVisible()
  await expect(footer.getByRole('status')).toHaveCount(0)
})

test('privacy notice is generated, public and usable from the Pages subpath', async ({ page }) => {
  await page.route('https://accounts.google.com/**', async (route) => {
    await route.fulfill({ body: '', contentType: 'text/javascript', status: 200 })
  })

  for (const viewport of viewports) {
    await test.step(viewport.name, async () => {
      await page.setViewportSize({ height: viewport.height, width: viewport.width })
      const response = await page.goto('./privacy/', { waitUntil: 'networkidle' })

      expect(response?.ok()).toBe(true)
      await expect(page).toHaveURL(new RegExp(`${escapeRegExp(basePath)}privacy/$`))
      await expect(page.getByRole('heading', { level: 1, name: 'Aviso de privacidad' }))
        .toBeVisible()
      await expect(page.getByText('Este aviso no supone que Google o YouTube hayan aprobado'))
        .toBeVisible()
      await expect(page.getByRole('link', { name: 'Volver a Not Enough Time' }))
        .toHaveAttribute('href', basePath)
      await expect(page.getByRole('link', { name: 'repositorio de Not Enough Time' }))
        .toHaveAttribute('href', 'https://github.com/jonatancheca/not-enough-time/issues')
      await expect(page.getByRole('link', { name: 'Términos de uso de Not Enough Time', exact: true }))
        .toHaveAttribute('href', `${basePath}terms/`)
      await expect(page.getByRole('link', { name: /configuración de seguridad de Google/ }))
        .toHaveAttribute('href', 'https://security.google.com/settings/security/permissions')

      const geometry = await page.evaluate(() => ({
        documentWidth: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
        viewportWidth: window.innerWidth
      }))

      expect(geometry.documentWidth).toBeLessThanOrEqual(geometry.viewportWidth + 1)
    })
  }
})

test('terms are generated, public and linked to governing policies', async ({ page }) => {
  await page.route('https://accounts.google.com/**', async (route) => {
    await route.fulfill({ body: '', contentType: 'text/javascript', status: 200 })
  })

  for (const viewport of viewports) {
    await test.step(viewport.name, async () => {
      await page.setViewportSize({ height: viewport.height, width: viewport.width })
      const response = await page.goto('./terms/', { waitUntil: 'networkidle' })

      expect(response?.ok()).toBe(true)
      await expect(page).toHaveURL(new RegExp(`${escapeRegExp(basePath)}terms/$`))
      await expect(page.getByRole('heading', { level: 1, name: 'Términos de uso' }))
        .toBeVisible()
      await expect(page.getByText('Compliance Audit está preparada, pero no enviada'))
        .toBeVisible()
      await expect(page.getByRole('link', { name: 'aviso de privacidad' }))
        .toHaveAttribute('href', `${basePath}privacy/`)
      await expect(page.getByRole('link', { name: /Términos del Servicio de YouTube/ }).first())
        .toHaveAttribute('href', 'https://www.youtube.com/t/terms')
      await expect(page.getByRole('link', {
        name: /Política de datos de usuario de los servicios API de Google/
      })).toHaveAttribute('href', 'https://developers.google.com/terms/api-services-user-data-policy')

      const geometry = await page.evaluate(() => ({
        documentWidth: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
        viewportWidth: window.innerWidth
      }))

      expect(geometry.documentWidth).toBeLessThanOrEqual(geometry.viewportWidth + 1)
    })
  }
})

test('the Premium trial switches embeds and accepts shared links without OAuth', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 })
  await page.route('https://accounts.google.com/**', (route) =>
    route.fulfill({ body: '', contentType: 'text/javascript' }))
  await page.route('https://www.youtube.com/embed/**', (route) =>
    route.fulfill({ body: '<html lang="es"><title>Reproductor de prueba</title></html>', contentType: 'text/html' }))
  await page.goto('./')
  await page.getByRole('link', { name: 'Probar YouTube Premium' }).click()
  await expect(page).toHaveURL(new RegExp(`${escapeRegExp(basePath)}prueba-premium/$`))
  expect((await page.reload())?.ok()).toBe(true)

  const player = page.locator('iframe[title^="Reproductor de YouTube"]')
  const previous = page.getByRole('button', { name: 'Anterior' })
  const next = page.getByRole('button', { name: 'Siguiente' })
  const input = page.getByLabel('Probar otro vídeo o Short')
  const load = page.getByRole('button', { name: 'Cargar vídeo' })
  const expectVideo = (id: string) => expect(player)
    .toHaveAttribute('src', `https://www.youtube.com/embed/${id}?playsinline=1`)

  await expect(previous).toBeDisabled()
  await expectVideo('MFzDaBzBlL0')
  await next.click()
  await expectVideo('FKsghZt8bLs')
  await expect(next).toBeDisabled()
  await previous.click()
  await expectVideo('MFzDaBzBlL0')

  await input.fill('https://example.org/watch?v=AbCd1234_Xy')
  await load.click()
  await expect(page.getByRole('alert')).toBeVisible()
  await expectVideo('MFzDaBzBlL0')

  await input.fill('https://m.youtube.com/shorts/AbCd1234_Xy?si=test')
  await load.click()
  await expectVideo('AbCd1234_Xy')
  await expect(page.getByRole('link', { name: /Ver en YouTube/ }))
    .toHaveAttribute('href', 'https://www.youtube.com/watch?v=AbCd1234_Xy')
  await expect(page.getByRole('alert')).toHaveCount(0)
  await input.fill('https://youtu.be/MFzDaBzBlL0?si=test')
  await load.click()
  await expect(previous).toBeDisabled()
  await expectVideo('MFzDaBzBlL0')
  await expect(page.getByRole('heading', { name: /1 de 3/ })).toBeVisible()
})

test('connected player reads subscriptions, asks to vote on demand and keeps navigation independent', async ({ page }) => {
  const votes: string[] = []
  const ids = ['older', 'reference', 'current', 'later', 'horizontal']
  const date = (id: string) => new Date(Date.now() - (5 - ids.indexOf(id)) * 86400000).toISOString()
  await page.route('**/verticales/', async (route) => {
    const response = await route.fetch()
    const body = (await response.text()).replace('googleClientId:""', 'googleClientId:"fixture.apps.googleusercontent.com"')
    await route.fulfill({ response, body })
  })
  await page.route('https://accounts.google.com/gsi/client', (route) => route.fulfill({
    contentType: 'text/javascript',
    body: `let votesRequested = 0;
      window.google = { accounts: { oauth2: { initTokenClient(config) {
        return { requestAccessToken() {
          const vote = config.scope.endsWith('/youtube.force-ssl');
          if (vote && ++votesRequested === 1) return config.callback({error: 'access_denied'});
          config.callback({access_token: vote ? 'vote-fixture' : 'read-fixture', expires_in: 3600, scope: config.scope});
        }};
      } } } };`
  }))
  await page.route('https://www.youtube.com/**', (route) => route.fulfill({ body: '' }))
  await page.route('https://www.googleapis.com/youtube/v3/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const endpoint = url.pathname.split('/').at(-1)
    let items: unknown[] = []
    if (endpoint === 'channels') {
      items = url.searchParams.has('mine') ? [{ id: 'owner' }] : [{ id: 'channel', contentDetails: { relatedPlaylists: { uploads: 'uploads' } } }]
    } else if (endpoint === 'subscriptions') {
      items = [{ snippet: { resourceId: { channelId: 'channel' }, title: 'Canal', thumbnails: { default: { url: 'https://example.org/avatar' } } } }]
    } else if (endpoint === 'playlistItems') {
      items = ids.map((id) => ({ contentDetails: { videoId: id, videoPublishedAt: date(id) } }))
    } else if (endpoint === 'videos') {
      items = ids.map((id) => ({
        id, snippet: { channelId: 'channel', title: id, publishedAt: date(id), thumbnails: { default: { url: 'https://example.org/video' } } },
        contentDetails: { duration: 'PT8M' }, player: { embedWidth: id === 'horizontal' ? '1280' : '405', embedHeight: '720' }
      }))
    } else if (endpoint === 'getRating') {
      items = ids.map((id) => ({ videoId: id, rating: ['reference', 'horizontal'].includes(id) ? 'like' : 'none' }))
    } else if (endpoint === 'rate') {
      expect(request.method()).toBe('POST')
      expect(request.headers().authorization).toBe('Bearer vote-fixture')
      votes.push(url.searchParams.get('id')!)
      await route.fulfill({ status: 204 })
      return
    }
    await route.fulfill({ json: { items } })
  })
  await page.goto('./verticales/')
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Conectar cuenta' }).click()
  await expect(page.locator('#playing-title')).toHaveText('current')
  const like = page.getByRole('button', { name: 'Me gusta en YouTube' })
  await like.click()
  await expect(page.getByRole('alert')).toContainText('Google no concedió')
  expect(votes).toEqual([])
  await like.click()
  await expect(page.getByRole('button', { name: 'Te gusta en YouTube' })).toBeDisabled()
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.locator('#playing-title')).toHaveText('later')
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.getByText('Estás al día.', { exact: false })).toBeVisible()
  expect(votes).toEqual(['current'])
})

test('installed app opens the vertical queue inside the Pages scope', async ({ page, request }) => {
  await page.route('https://accounts.google.com/**', (route) => route.fulfill({ body: '' }))
  await page.goto('./verticales/')
  await expect(page.getByRole('heading', { name: 'Mis verticales' })).toBeVisible()
  const manifestPath = await page.locator('link[rel="manifest"]').getAttribute('href')
  expect(manifestPath).toBe(`${basePath}manifest.webmanifest`)
  const response = await request.get(manifestPath!)
  expect(response.headers()['content-type']).toContain('application/manifest+json')
  const manifest = await response.json()
  expect(manifest).toMatchObject({ id: basePath, scope: basePath, start_url: `${basePath}verticales/`, display: 'standalone' })
  expect(manifest.icons.map((icon: { sizes: string }) => icon.sizes)).toEqual(['192x192', '512x512'])
  for (const icon of manifest.icons) expect((await request.get(icon.src)).ok()).toBe(true)
  const session = await page.context().newCDPSession(page)
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  const { installabilityErrors } = await session.send('Page.getInstallabilityErrors')
  expect(installabilityErrors).toEqual([])
})

function normalizeBasePath(value: string): string {
  const withLeadingSlash = value.startsWith('/') ? value : `/${value}`
  return withLeadingSlash.endsWith('/') ? withLeadingSlash : `${withLeadingSlash}/`
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
