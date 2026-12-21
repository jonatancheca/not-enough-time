import { expect, test } from '@playwright/test'
import type { PersonalDashboard, VerticalProgress } from '../../shared/personal'
import { changeChannelRule, createChannelContentRule } from '../../app/lib/contentRules'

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
        name: 'Not Enough Time'
      })).toBeVisible()
      await expect(page.getByRole('heading', { name: 'Horas publicadas por tus suscripciones' })).toHaveCount(0)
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
  let sessionAvailable = false
  let releaseSession!: () => void
  const sessionGate = new Promise<void>((resolve) => {
    releaseSession = resolve
  })
  // Load the personal configuration before navigating to the dashboard on the client.
  await page.route('**/terms/', async (route) => {
    const response = await route.fetch()
    const html = (await response.text()).replace('personalServer:false', 'personalServer:true')
    await route.fulfill({ response, body: html })
  })
  await page.route('https://accounts.google.com/**', (route) => route.fulfill({ body: '' }))
  await page.route('**/api/personal/session', async (route) => {
    await sessionGate
    if (!sessionAvailable) return route.fulfill({ status: 403 })
    return route.fulfill({ json: { status: connected ? 'connected' : 'disconnected', accountId: connected ? 'owner' : null, generation: 'test', profileKey: 'owner-profile' } })
  })
  await page.route(/\/api\/personal\/(dashboard|refresh)$/, (route) => route.fulfill({
    json: {
      settings: { rankingByName: true, hiddenVideoIds: [], discardedVideoIds: [], preferences: { accountId: 'owner', channelRules: {} }, minutes: 30, progress: null },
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
  const savedMinutes: Array<number | null> = []
  await page.route('**/api/personal/minutes', (route) => {
    savedMinutes.push(route.request().postDataJSON().minutes)
    return route.fulfill({ status: 204 })
  })
  await page.goto('./terms/', { waitUntil: 'networkidle' })
  await page.getByRole('link', { name: 'Volver a Not Enough Time' }).click()

  await expect(page.getByRole('status').filter({ hasText: /cargando/i })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Conectar cuenta' })).toHaveCount(0)
  releaseSession()
  await expect(page.getByRole('alert')).toContainText('No se pudieron cargar')
  await expect(page.getByRole('button', { name: 'Conectar cuenta' })).toHaveCount(0)
  sessionAvailable = true
  await page.getByRole('button', { name: 'Reintentar' }).click()

  const initialViewport = page.viewportSize()!
  await page.setViewportSize({ width: 320, height: 800 })
  const header = page.locator('header').first()
  const controls = [
    header.getByRole('button', { name: /Cambiar a tema/ }),
    header.getByRole('link', { name: 'Ver mis vídeos' }),
    header.getByRole('link', { name: 'Ver mis Shorts' }),
    header.getByRole('link', { name: 'Ver mis podcasts' }),
    header.getByRole('button', { name: 'Actualizar', exact: true })
  ]
  const bounds = await Promise.all(controls.map(async (control) => {
    await expect(control).toBeInViewport({ ratio: 1 })
    return (await control.boundingBox())!
  }))
  expect(new Set(bounds.map(({ y }) => y)).size).toBe(1)
  await page.setViewportSize(initialViewport)

  const footer = page.getByRole('contentinfo')
  await expect(page.getByRole('button', { name: 'ordenado por nombre', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(footer.getByText('Cuenta de YouTube conectada')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Borrar todos mis datos', exact: true })).toHaveCount(0)
  await expect(footer.getByRole('status')).toContainText('Resultado parcial')
  await expect(page.getByText('Resultado parcial')).toHaveCount(1)
  await page.getByText('Actividad y capacidad diaria', { exact: true }).click()
  const capacity = page.getByRole('region', { name: 'Capacidad diaria' })
  const minutes = capacity.getByRole('spinbutton')
  await expect(minutes).toHaveValue('30')
  const estimate = page.getByRole('article', { name: 'Capacidad diaria estimada' })
  await expect(estimate.getByText('Sin estimación')).toBeVisible()
  await minutes.fill('')
  await minutes.blur()
  await expect(capacity.getByText('Sin estimación', { exact: true })).toBeVisible()
  await expect(capacity.getByText(/Cobertura:/)).toHaveCount(0)
  await minutes.fill('0')
  await minutes.blur()
  await expect(capacity.getByText('Capacidad justa', { exact: true })).toBeVisible()
  expect(savedMinutes).toEqual([null, 0])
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

// These fixtures replace the runtime configuration on every visit, including reloads.
const routedPlayerTest = test.extend({ serviceWorkers: 'block' })

test.describe('Media navigation', () => {
  test.use({ hasTouch: true })

  test('Vídeos, Shorts and podcasts share the same back link', async ({ page }) => {
    await page.route('https://accounts.google.com/**', (route) => route.fulfill({ body: '', contentType: 'text/javascript' }))
    for (const route of ['./videos/', './shorts/', './podcasts/']) {
      await page.setViewportSize({ width: 1280, height: 800 })
      await page.goto(route)
      const back = page.getByRole('link', { name: 'Volver al panel', exact: true })
      await expect(back).toHaveAttribute('href', basePath)
      await expect(back).toHaveCSS('border-top-width', '1px')
      const label = back.getByText('Volver al panel')
      await expect(label).toBeVisible()
      const desktopWidth = (await back.boundingBox())!.width

      for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 844, height: 390 }]) {
        await page.setViewportSize(viewport)
        await expect(back.locator('svg')).toBeVisible()
        await expect(back).toHaveCSS('height', '44px')
        if (route === './shorts/' && viewport.height > viewport.width) {
          await expect(label).toBeVisible()
          const button = (await back.boundingBox())!
          const heading = (await page.getByRole('heading', { name: 'Mis Shorts', exact: true }).boundingBox())!
          expect(button.width).toBeCloseTo(desktopWidth, 0)
          expect(button.x).toBeGreaterThanOrEqual(heading.x + heading.width)
          expect(Math.abs(button.y + button.height / 2 - heading.y - heading.height / 2)).toBeLessThan(2)
        } else {
          await expect(label).toBeHidden()
          await expect(back).toHaveCSS('width', '44px')
        }
      }
      await back.press('Enter')
      await expect(page.getByRole('heading', { name: 'Not Enough Time' })).toBeVisible()
    }
  })
})

routedPlayerTest('personal Podcasts remembers the player and restores a dropped episode if YouTube rejects the move', async ({ page }) => {
  let items = ['uno', 'dos']
  let manual = false
  const writes: unknown[] = []
  const episode = {
    id: 'dos', title: 'dos', channelId: 'owner', publishedAt: new Date(2021, 5, 8, 12).toISOString(),
    durationIso: 'PT25M', durationSeconds: 1500, liveStatus: 'none', thumbnailUrl: `${basePath}favicon.ico`, url: 'https://youtu.be/dos'
  }
  let failMove!: () => void
  const waitingForYouTube = new Promise<void>((resolve) => {
    failMove = resolve
  })
  await page.route('**/podcasts/', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, body: (await response.text()).replace('personalServer:false', 'personalServer:true') })
  })
  await page.route('https://accounts.google.com/**', (route) => route.fulfill({ body: '', contentType: 'text/javascript' }))
  await page.context().route(episode.url, (route) => route.fulfill({ contentType: 'text/html', body: '<title>YouTube</title>' }))
  await page.route('**/api/personal/session', (route) => route.fulfill({
    json: { status: 'connected', accountId: 'owner', generation: 'podcasts', profileKey: 'owner-profile', clientId: 'fixture' }
  }))
  await page.route('**/api/personal/positions', (route) => route.fulfill({ json: { dos: 300 } }))
  await page.route('**/api/personal/podcasts', (route) => {
    expect(route.request().headers()['x-net-generation']).toBe('podcasts')
    const entries = items.map((id) => ({ id, videoId: id, title: id, video: id === episode.id ? episode : null }))
    return route.fulfill({ json: { playlist: { id: 'list', entries } } })
  })
  await page.route('**/api/personal/vote-prepare', (route) => route.fulfill({ json: { url: 'about:blank' } }))
  await page.route('**/api/personal/vote-grant', (route) => route.fulfill({ json: { grant: {
    access_token: 'fixture', expires_in: 3600, scope: 'https://www.googleapis.com/auth/youtube.force-ssl'
  } } }))
  await page.route('https://www.googleapis.com/youtube/v3/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/channels')) return route.fulfill({ json: { items: [{ id: 'owner' }] } })
    if (url.pathname.endsWith('/videos')) return route.fulfill({ json: { items: [{
      id: episode.id,
      snippet: { ...episode, thumbnails: { default: { url: episode.thumbnailUrl } } },
      contentDetails: { duration: episode.durationIso }
    }] } })
    if (route.request().method() === 'PUT') {
      writes.push(route.request().postDataJSON())
      if (!manual) {
        await waitingForYouTube
        return route.fulfill({ status: 400, json: { error: { errors: [{ reason: 'manualSortRequired' }] } } })
      }
      items = ['dos', 'uno']
      return route.fulfill({ json: {} })
    }
    return route.fulfill({ json: { items: items.map((id, position) => ({ id, snippet: { position, title: id, resourceId: { videoId: id } } })) } })
  })
  await page.goto('./podcasts/')
  const rows = page.getByRole('list', { name: 'Episodios de Podcasts' }).getByRole('listitem')
  const move = page.getByRole('button', { name: 'Mover al primero · dos' })
  const grip = page.getByRole('button', { name: 'Reordenar dos' })
  const saving = page.getByText('Guardando el orden en YouTube…', { exact: true })
  await expect(rows.first()).toHaveAttribute('data-podcast-entry', 'uno')
  const player = page.getByRole('button', { name: 'Reproducir dos' })
  await expect(player.locator('time')).toHaveAttribute('datetime', episode.publishedAt)
  await expect(player.locator('time')).toHaveText('08/06/21')
  await expect(player).toHaveAccessibleDescription('Posición guardada en la app: 5 min. Publicado el 08/06/21')

  const heading = page.getByRole('heading', { name: 'Mis podcasts' })
  const here = page.getByRole('button', { name: 'Abrir aquí', exact: true })
  const refresh = page.getByRole('button', { name: 'Actualizar lista', exact: true })
  await expect(here).toBeVisible()
  const [titleBox, toggleBox, refreshBox] = await Promise.all([heading.boundingBox(), here.boundingBox(), refresh.boundingBox()])
  expect(toggleBox!.y).toBeCloseTo(refreshBox!.y)
  expect(toggleBox!.y + toggleBox!.height / 2).toBeCloseTo(titleBox!.y + titleBox!.height / 2)
  await here.click()
  const external = page.getByRole('link', { name: 'Abrir en YouTube · dos' })
  await expect(external).toHaveAttribute('href', episode.url)
  const opened = page.waitForEvent('popup')
  await external.click()
  const popup = await opened
  await expect(popup).toHaveURL(episode.url)
  await popup.close()
  await expect(rows.first()).toHaveAttribute('data-podcast-entry', 'uno')
  expect(writes).toEqual([])
  await page.reload()
  await expect(external).toBeVisible()
  await page.getByRole('button', { name: 'Abrir en YouTube', exact: true }).click()
  await expect(player).toBeVisible()

  const source = (await grip.boundingBox())!
  const target = (await rows.first().boundingBox())!
  const x = source.x + source.width / 2
  await page.mouse.move(x, source.y + source.height / 2)
  await page.mouse.down()
  await page.mouse.move(x, target.y + 5, { steps: 10 })
  await page.mouse.up()
  try {
    await expect.poll(() => writes.length).toBe(1)
    await expect(saving).toBeVisible()
    await expect(rows.first()).toHaveAttribute('data-podcast-entry', 'dos')
    await expect.poll(async () => {
      const [first, second] = await Promise.all([rows.first().boundingBox(), rows.last().boundingBox()])
      return first !== null && second !== null && first.y < second.y
    }).toBe(true)
    await expect(grip).toBeFocused()
  } finally {
    failMove()
  }
  await expect(page.getByRole('alert')).toContainText('Elige el orden manual')
  await expect(rows.first()).toHaveAttribute('data-podcast-entry', 'uno')
  await expect(grip).toBeFocused()
  manual = true
  await move.click()
  await expect(rows.first()).toHaveAttribute('data-podcast-entry', 'dos')
  await expect(saving).toHaveCount(0)
  await page.reload()
  await expect(rows.first()).toHaveAttribute('data-podcast-entry', 'dos')
  expect(writes).toEqual(Array(2).fill({ id: 'dos', snippet: { playlistId: 'list', position: 0, resourceId: { kind: 'youtube#video', videoId: 'dos' } } }))
})

routedPlayerTest('late position is loaded before playback and pause saves to the active profile', async ({ page }) => {
  const pending = Promise.withResolvers<boolean>()
  const writes: unknown[] = []
  await page.route('**/videos/', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, body: (await response.text()).replace('personalServer:false', 'personalServer:true') })
  })
  await page.route('**/api/personal/session', (route) => route.fulfill({
    json: { status: 'connected', accountId: 'owner', generation: 'current', profileKey: 'profile' }
  }))
  await page.route('**/api/personal/videos', (route) => route.fulfill({ json: { next: null, videos: [{
    id: 'vid', title: 'Episodio', channelId: 'canal', publishedAt: '2021-01-01T10:05:42Z',
    thumbnailUrl: '', url: 'https://youtu.be/vid', durationSeconds: 100, durationIso: 'PT100S', liveStatus: 'none'
  }] } }))
  await page.route('**/api/personal/positions', async (route) => {
    await pending.promise
    await route.fulfill({ json: { vid: 38 } })
  })
  await page.route('**/api/personal/position', (route) => {
    const request = route.request()
    writes.push([request.headers()['x-net-profile'], request.headers()['x-net-generation'], request.postDataJSON()])
    return route.fulfill({ status: 204 })
  })
  await page.route('https://www.youtube.com/embed/**', (route) => route.fulfill({ body: '<title>Test</title>' }))
  await page.route('https://www.youtube.com/iframe_api', (route) => route.fulfill({
    contentType: 'text/javascript',
    body: `window.YT = { Player: class {
      constructor(frame, { events }) {
        queueMicrotask(() => {
          events.onReady()
          events.onStateChange({ data: 1 })
          events.onStateChange({ data: 2 })
        })
      }
      getVideoUrl() { return 'https://www.youtube.com/watch?v=vid' }
      getCurrentTime() { return 53 }
      destroy() {}
    } }; window.onYouTubeIframeAPIReady()`
  }))
  await page.goto('./videos/')
  try {
    await page.getByRole('button', { name: 'Reproducir Episodio' }).click()
    await expect(page.getByText('Recuperando posición…')).toBeVisible()
    await expect(page.locator('dialog iframe')).toHaveCount(0)
  } finally {
    pending.resolve(true)
  }
  await expect(page.locator('dialog iframe')).toHaveAttribute('src', /[?&]start=38&/)
  await expect.poll(() => writes).toEqual([['profile', 'current', { id: 'vid', seconds: 53 }]])
})

routedPlayerTest('personal mosaic pages on scroll and retries playlist removal without voting twice', async ({ page }) => {
  const cursors: (string | null)[] = []
  let votes = 0
  let removals = 0
  let inWatchLater = false
  let savedOnly = true
  let invalidations = 0
  let cached = false
  const longTitle = 'Título completo que necesita más de dos líneas en esta tarjeta. '.repeat(5).trim()
  await page.route('**/videos/', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, body: (await response.text()).replace('personalServer:false', 'personalServer:true') })
  })
  await page.route('**/api/personal/session', (route) => route.fulfill({
    json: { status: 'connected', accountId: 'owner', generation: 'mosaic', profileKey: 'owner-profile', clientId: 'fixture' }
  }))
  await page.route('**/api/personal/positions', (route) => {
    expect(route.request().headers()['x-net-generation']).toBe('mosaic')
    return route.fulfill({ json: { v0: 42 } })
  })
  await page.route('**/api/personal/videos', (route) => {
    const { cursor } = route.request().postDataJSON()
    expect(route.request().headers()['x-net-generation']).toBe('mosaic')
    cursors.push(cursor)
    const titles = cursor ? ['Antiguo'] : Array.from({ length: 36 }, (_, i) => i === 1 ? longTitle : 'Contenido ' + i)
    return route.fulfill({ json: { next: cursor ? null : 'next', videos: titles.map((title, i) => ({
      id: cursor ? 'old' : 'v' + i, title, channelId: 'canal', channelTitle: 'Canal', publishedAt: '2021-01-01T10:05:42Z',
      inWatchLater: cursor ? inWatchLater : i === 2 && savedOnly, watchLaterOnly: !cursor && i === 2,
      thumbnailUrl: '', url: 'https://youtu.be/old', durationSeconds: 100, durationIso: 'PT100S', liveStatus: 'none', orientation: 'horizontal'
    })) } })
  })
  await page.route('**/api/personal/vote-prepare', (route) => route.fulfill({ json: { url: 'about:blank' } }))
  await page.route('**/api/personal/vote-grant', (route) => route.fulfill({ json: { grant: {
    access_token: 'fixture', expires_in: 3600, scope: 'https://www.googleapis.com/auth/youtube.force-ssl'
  } } }))
  await page.route('**/api/personal/hidden-video', (route) => {
    const change = route.request().postDataJSON()
    expect(change).toEqual(change.playlist ? { id: 'old', hidden: true, playlist: true } : { id: 'old', hidden: true })
    return route.fulfill({ json: { hiddenVideoIds: ['old'], discardedVideoIds: change.playlist ? [] : ['old'], previous: change.playlist ? null : 'playlist' } })
  })
  await page.route('**/api/personal/undo-discard', (route) => {
    expect(route.request().postDataJSON()).toEqual({ id: 'old', previous: 'playlist' })
    return route.fulfill({ json: { hiddenVideoIds: ['old'], discardedVideoIds: [] } })
  })
  await page.route('**/api/personal/invalidate-catalog-lists', (route) => {
    invalidations++
    return route.fulfill({ status: 204 })
  })
  await page.route('**/api/personal/liked', (route) => {
    cached = route.request().postDataJSON().id === 'old'
    return route.fulfill({ status: 204 })
  })
  await page.route('https://www.googleapis.com/youtube/v3/**', (route) => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/channels')) return route.fulfill({ json: { items: [{ id: 'owner' }] } })
    if (url.pathname.endsWith('/rate')) {
      expect(url.searchParams.get('id')).toBe('old')
      votes++
      return route.fulfill({ status: 204 })
    }
    if (url.pathname.endsWith('/playlists')) return route.fulfill({ json: { items: [{ id: 'saved', snippet: { title: 'watch later - propia' } }] } })
    if (route.request().method() === 'DELETE') {
      if (url.searchParams.get('id') === 'saved-only-entry') {
        savedOnly = false
        return route.fulfill({ status: 204 })
      }
      expect(url.searchParams.get('id')).toBe('entry')
      removals++
      return route.fulfill(removals === 1 ? { status: 503, json: {} } : { status: 204 })
    }
    if (route.request().method() === 'POST') {
      expect(route.request().postDataJSON().snippet).toEqual({ playlistId: 'saved', resourceId: { kind: 'youtube#video', videoId: 'old' } })
      inWatchLater = true
      return route.fulfill({ json: { id: 'entry' } })
    }
    expect(url.searchParams.get('playlistId')).toBe('saved')
    if (url.searchParams.get('videoId') === 'v2') return route.fulfill({ json: { items: savedOnly ? [{ id: 'saved-only-entry' }] : [] } })
    expect(url.searchParams.get('videoId')).toBe('old')
    return route.fulfill({ json: { items: inWatchLater ? [{ id: 'entry' }] : [] } })
  })
  await page.goto('./videos/')
  await expect(page.getByRole('button', { name: 'Reproducir Contenido 0', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Reproducir Contenido 0', exact: true }).locator('.bg-red-600')).toHaveAttribute('style', /width: 42%/)
  expect(cursors).toEqual([null])
  const first = page.getByRole('listitem').first()
  const long = page.getByRole('button', { name: 'Reproducir ' + longTitle })
  for (const title of [first.getByText('Contenido 0', { exact: true }).first(), long.getByText(longTitle, { exact: true })]) {
    expect(await title.evaluate((el) => el.clientHeight / parseFloat(getComputedStyle(el).lineHeight))).toBeCloseTo(2)
  }
  await long.hover()
  await expect(page.getByRole('tooltip', { name: longTitle })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('tooltip', { name: longTitle })).toBeHidden()
  const date = first.getByRole('button').filter({ has: page.locator('time') })
  await date.click()
  const localTime = await date.locator('time').evaluate((el) => new Date(el.dateTime).toLocaleTimeString('es-ES', { hour12: false }))
  await expect(first.getByRole('tooltip')).toHaveText(localTime)
  await page.keyboard.press('Escape')
  const onlySavedCard = page.getByRole('listitem').filter({ has: page.getByRole('button', { name: 'Reproducir Contenido 2', exact: true }) })
  await onlySavedCard.getByRole('button', { name: 'En watch later' }).click()
  await expect(onlySavedCard).toHaveCount(0)
  expect(savedOnly).toBe(false)
  expect(invalidations).toBe(1)
  expect(votes).toBe(0)
  await page.getByRole('button', { name: 'Cargar más vídeos' }).scrollIntoViewIfNeeded()
  const like = page.getByRole('button', { name: 'Me gusta · Antiguo' })
  await expect(like).toBeVisible()
  expect(cursors).toEqual([null, 'next'])
  const oldCard = page.getByRole('listitem').filter({ has: like })
  await oldCard.getByRole('button', { name: '+ watch later', exact: true }).click()
  await expect(oldCard.getByRole('button', { name: 'En watch later' })).toBeEnabled()
  expect(inWatchLater).toBe(true)
  await oldCard.getByRole('button', { name: 'No quiero verlo' }).click()
  const undo = page.getByRole('button', { name: 'Deshacer', exact: true })
  await expect(undo).toBeInViewport()
  await undo.click()
  await expect(oldCard.getByRole('button', { name: 'En watch later' })).toBeVisible()
  await like.click()
  await expect(page.getByRole('alert')).toContainText('El «Me gusta» está guardado')
  await expect(like).toHaveCount(0)
  await page.getByRole('button', { name: /Completar retirada/ }).click()
  await expect.poll(() => cached).toBe(true)
  expect(votes).toBe(1)
  expect(removals).toBe(2)
})

routedPlayerTest('recent videos stay visible until the chosen playlist and hidden state are saved', async ({ page }) => {
  const hidden = new Set<string>()
  const discarded = new Set<string>()
  const hiddenSettings = () => ({ hiddenVideoIds: [...hidden], discardedVideoIds: [...discarded] })
  const saved: string[] = []
  const now = new Date().toISOString()
  const titles = ['Podcasts', 'watch later - propia']
  let playlistAvailable = false
  let hideAvailable = false
  await page.route('**/terms/', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, body: (await response.text()).replace('personalServer:false', 'personalServer:true') })
  })
  await page.route('https://accounts.google.com/gsi/client', (route) => route.fulfill({
    contentType: 'text/javascript',
    body: `window.google = { accounts: { oauth2: { initTokenClient(config) {
      return { requestAccessToken() { config.callback({ access_token: 'fixture', expires_in: 3600, scope: config.scope }) } }
    } } } }`
  }))
  await page.route('**/api/personal/session', (route) => route.fulfill({
    json: { status: 'connected', accountId: 'owner', generation: 'test', profileKey: 'owner-profile', clientId: 'fixture' }
  }))
  await page.route('**/api/personal/dashboard', (route) => route.fulfill({
    json: {
      settings: { rankingByName: false, ...hiddenSettings(), preferences: { accountId: 'owner', channelRules: {} }, minutes: 0, progress: null },
      snapshot: {
        version: 1, accountId: 'owner', subscriptions: [{ id: 'sub', title: 'Canal', avatarUrl: '', url: '' }],
        videos: ['first', 'second'].map((id) => ({
          id, title: id, channelId: 'sub', orientation: 'horizontal', durationIso: 'PT30M', durationSeconds: 1800,
          publishedAt: now, liveStatus: 'none', thumbnailUrl: '', url: 'https://youtu.be/' + id
        })),
        failedChannelIds: [], updatedAt: now, channelUpdatedAt: {}, lastCompleteSyncAt: now
      }, status: 'current', error: null
    } satisfies PersonalDashboard
  }))
  await page.route('**/api/personal/hidden-video', async (route) => {
    if (!hideAvailable) return route.fulfill({ status: 503 })
    const change = route.request().postDataJSON()
    if (change.hidden) {
      hidden.add(change.id)
      if (!change.playlist) discarded.add(change.id)
    } else {
      hidden.delete(change.id)
      discarded.delete(change.id)
    }
    return route.fulfill({ json: hiddenSettings() })
  })
  await page.route('https://www.googleapis.com/youtube/v3/**', async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/channels')) return route.fulfill({ json: { items: [{ id: 'owner' }] } })
    if (url.pathname.endsWith('/playlists')) {
      const items = playlistAvailable ? titles.map((title) => ({ id: title, snippet: { title } })) : []
      return route.fulfill({ json: { items } })
    }
    if (route.request().method() === 'POST') {
      const { playlistId, resourceId } = route.request().postDataJSON().snippet
      saved.push(playlistId + '/' + resourceId.videoId)
      return route.fulfill({ json: { id: 'inserted' } })
    }
    const key = url.searchParams.get('playlistId') + '/' + url.searchParams.get('videoId')
    return route.fulfill({ json: { items: saved.includes(key) ? [{ id: 'inserted' }] : [] } })
  })
  await page.goto('./terms/')
  await page.getByRole('link', { name: 'Volver a Not Enough Time' }).click()
  const first = page.locator('#video-first')
  const podcasts = first.getByRole('button', { name: '+ Podcasts', exact: true })
  await podcasts.click()
  await expect(page.getByRole('alert')).toContainText('No se encontró la lista')
  await expect(first).toBeVisible()
  expect([...hidden]).toEqual([])
  playlistAvailable = true
  await podcasts.click()
  await expect(page.getByRole('alert').filter({ hasText: 'no se pudo ocultar' })).toBeVisible()
  await expect(first).toBeVisible()
  hideAvailable = true
  await podcasts.press('Enter')
  await expect(first).toHaveCount(0)
  await page.locator('#video-second').getByRole('button', { name: '+ watch later', exact: true }).click()
  await expect(page.locator('#video-second')).toHaveCount(0)
  expect(saved).toEqual(['Podcasts/first', 'watch later - propia/second'])
  expect([...hidden]).toEqual(['first', 'second'])
  const activity = page.locator('details').filter({ has: page.getByRole('heading', { name: 'Actividad y capacidad diaria' }) })
  await activity.locator(':scope > summary').click()
  const pace = activity.getByText('Ritmo diario requerido', { exact: true }).locator('../..')
  const periodCards = activity.getByRole('article')
  await expect(periodCards.getByText('1,0 h', { exact: true })).toHaveCount(3)
  await expect(periodCards.getByText('2 vídeos sin descartar', { exact: true })).toHaveCount(3)
  await expect(pace).toContainText('2 min')
  const formats = page.getByRole('group', { name: 'Formato de vídeos recientes' })
  await formats.getByRole('button', { name: 'Ocultados' }).click()
  await first.getByRole('button', { name: 'Volver a mostrar' }).click()
  await formats.getByRole('button', { name: 'Vídeos', exact: true }).click()
  await first.getByRole('button', { name: 'No quiero verlo' }).click()
  await expect(pace).toContainText('1 min')
  await expect(periodCards.getByText('0,5 h', { exact: true })).toHaveCount(3)
  await expect(periodCards.getByText('1 vídeo sin descartar', { exact: true })).toHaveCount(3)
  await page.getByRole('button', { name: 'Deshacer' }).click()
  await expect(pace).toContainText('2 min')
  await expect(periodCards.getByText('1,0 h', { exact: true })).toHaveCount(3)
  await expect(periodCards.getByText('2 vídeos sin descartar', { exact: true })).toHaveCount(3)

  await test.step('discard is recovered after Cloudflare Access redirects an API request', async () => {
    let restored = false
    await page.route('**' + basePath, async (route) => {
      const response = await route.fetch()
      await route.fulfill({ response, body: (await response.text()).replace('personalServer:false', 'personalServer:true') })
    })
    await page.route('**/api/personal/hidden-video', async (route) => {
      if (!restored) return route.fulfill({ status: 302, headers: { location: 'https://test.cloudflareaccess.com/login' } })
      expect(route.request().headers()['x-requested-with']).toBe('XMLHttpRequest')
      expect(route.request().postDataJSON()).toEqual({ id: 'first', hidden: true })
      hidden.add('first')
      discarded.add('first')
      return route.fulfill({ json: hiddenSettings() })
    })
    await first.getByRole('button', { name: 'No quiero verlo' }).click()
    const login = page.getByRole('button', { name: 'Volver a iniciar sesión' })
    await expect(login).toBeVisible()
    expect(discarded.has('first')).toBe(false)
    restored = true
    await login.click()
    await expect.poll(() => discarded.has('first')).toBe(true)
    await expect(login).toHaveCount(0)
    await expect(first).toHaveCount(0)
  })
})

routedPlayerTest('connected player reads subscriptions, asks to vote on demand and keeps navigation independent', async ({ page }) => {
  const votes = new Set<string>()
  let failRemoval = true
  const ids = ['older', 'reference', 'current', 'later', 'horizontal']
  const startedAt = Date.now()
  const date = (id: string) => new Date(startedAt - (5 - ids.indexOf(id)) * 86400000).toISOString()
  await page.route('**/shorts/', async (route) => {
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
      items = url.searchParams.has('mine') ? [{ id: 'owner', contentDetails: { relatedPlaylists: { likes: 'likes' } } }] : [{ id: 'channel', contentDetails: { relatedPlaylists: { uploads: 'uploads' } } }]
    } else if (endpoint === 'subscriptions') {
      items = [{ snippet: { resourceId: { channelId: 'channel' }, title: 'Canal', thumbnails: { default: { url: 'https://example.org/avatar' } } } }]
    } else if (endpoint === 'playlistItems') {
      items = url.searchParams.get('playlistId') === 'likes'
        ? ['reference', ...votes].map((id) => ({ snippet: { resourceId: { videoId: id }, publishedAt: date(id) } }))
        : ids.map((id) => ({ contentDetails: { videoId: id, videoPublishedAt: date(id) } }))
    } else if (endpoint === 'videos') {
      items = ids.map((id) => ({
        id, snippet: { channelId: 'channel', title: id, publishedAt: date(id), thumbnails: { default: { url: 'https://example.org/video' } } },
        contentDetails: { duration: 'PT8M' }, player: { embedWidth: id === 'horizontal' ? '1280' : '405', embedHeight: '720' }
      }))
    } else if (endpoint === 'getRating') {
      items = ids.map((id) => ({ videoId: id, rating: ['reference', 'horizontal', ...votes].includes(id) ? 'like' : 'none' }))
    } else if (endpoint === 'rate') {
      expect(request.method()).toBe('POST')
      expect(request.headers().authorization).toBe('Bearer vote-fixture')
      const id = url.searchParams.get('id')!
      if (url.searchParams.get('rating') === 'none') {
        if (failRemoval) {
          failRemoval = false
          await route.fulfill({ status: 503 })
          return
        }
        votes.delete(id)
      } else {
        expect(url.searchParams.get('rating')).toBe('like')
        votes.add(id)
      }
      await route.fulfill({ status: 204 })
      return
    }
    await route.fulfill({ json: { items } })
  })
  await page.goto('./shorts/')
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Conectar cuenta' }).click()
  await expect(page.locator('#playing-title')).toHaveText('current')
  const like = page.getByRole('button', { name: 'Me gusta en YouTube' })
  await like.click()
  await expect(page.getByRole('alert')).toContainText('Google no concedió')
  expect(votes.size).toBe(0)
  await like.click()
  await expect(like).toHaveAttribute('aria-pressed', 'true')
  await like.click()
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(like).toHaveAttribute('aria-pressed', 'true')
  await like.click()
  await expect(like).toHaveAttribute('aria-pressed', 'false')
  expect(votes.size).toBe(0)
  await like.click()
  await expect(like).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('#playing-title')).toHaveText('current')
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.locator('#playing-title')).toHaveText('later')
  await page.getByRole('button', { name: 'No ver Shorts de este canal' }).click()
  await expect(page.getByText('No quedan Shorts pendientes de los canales que has elegido ver.')).toBeVisible()
  await page.getByRole('link', { name: 'Canales ocultos (1)' }).click()
  await expect(page.getByRole('heading', { name: 'Canales ocultos' })).toBeVisible()
  await page.getByRole('button', { name: 'Volver a ver Shorts de Canal' }).click()
  await expect(page.getByText('No hay canales ocultos en Mis Shorts.')).toBeVisible()
  await page.getByRole('link', { name: 'Volver a Mis Shorts' }).click()
  await expect(page.locator('#playing-title')).toHaveText('later')
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.getByText('Estás al día.', { exact: false })).toBeVisible()
  expect([...votes]).toEqual(['current'])
  await page.getByRole('link', { name: 'Volver al panel' }).click()
  await expect(page.locator('#ranking-channel').getByRole('img', { name: /100 % visto estimado/ })).toBeVisible()
  await page.goto('./shorts/')
  await page.getByRole('checkbox').check()
  await page.getByRole('button', { name: 'Conectar cuenta' }).click()
  await expect(page.getByText('Estás al día.', { exact: false })).toBeVisible()
  await expect(page.locator('#playing-title')).toHaveCount(0)
})

routedPlayerTest('personal queue combines manual advances and likes by publication while preserving player position', async ({ page }) => {
  const now = Date.now()
  const published = (hours: number) => new Date(now - hours * 3600000).toISOString()
  const video = (id: string, hours: number, channelId = 'sub') => ({
    id, title: id, channelId, publishedAt: published(hours), isVertical: true, liveStatus: 'none' as const,
    durationIso: 'PT1M', durationSeconds: 60, url: 'https://youtu.be/' + id, thumbnailUrl: ''
  })
  const anchor = video('e2sUEzgvOxs', 48)
  const expected = video('lifvcMFafUs', 47)
  const olderLike = { ...video('older-like', 75), likedByMe: true }
  const skipped = video('unliked', 60)
  const saved = video('F2F0bWrZa2I', 30)
  const newest = video('newest', 10)
  const videos = [olderLike, skipped, anchor, expected, saved, newest, video('hidden', 20, 'hidden'), video('unsubscribed', 15, 'other'), video('expired', 750)]
  let reference = { id: anchor.id, likedAt: published(1) }
  let likesAvailable = true
  let progress: VerticalProgress = { id: saved.id, publishedAt: saved.publishedAt, seconds: 2, finished: false }
  // Hydrate an identical public page before entering the simulated personal deployment.
  async function visitVerticals() {
    await page.goto('./terms/')
    await page.getByRole('link', { name: 'Volver a Not Enough Time' }).click()
    await page.getByRole('link', { name: 'Ver mis Shorts' }).click()
  }
  await page.route('**/terms/', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, body: (await response.text()).replace('personalServer:false', 'personalServer:true') })
  })
  await page.route('https://accounts.google.com/**', (route) => route.fulfill({ body: '' }))
  await page.route('https://www.youtube.com/**', (route) => route.fulfill({ body: '' }))
  await page.route('**/api/personal/session', (route) => route.fulfill({
    json: { status: 'connected', accountId: 'owner', generation: 'test', profileKey: 'owner-profile' }
  }))
  await page.route(/\/api\/personal\/(dashboard|refresh)$/, (route) => {
    if (!likesAvailable && route.request().method() === 'POST') return route.fulfill({ status: 503 })
    return route.fulfill({ json: {
      settings: { rankingByName: false, hiddenVideoIds: [], discardedVideoIds: [], preferences: { accountId: 'owner', channelRules: { hidden: { ...createChannelContentRule(), selectedCategories: { short: false, long: true, live: false } } } }, minutes: 0, progress },
      snapshot: {
        version: 1, accountId: 'owner', subscriptions: ['sub', 'hidden'].map((id) => ({ id, title: id, avatarUrl: '', url: '' })),
        videos: videos.map((item) => ({ ...item,
          likedByMe: likesAvailable ? item.id === olderLike.id || item.id === reference.id : undefined,
          verticalLikedAt: !likesAvailable ? undefined : item.id === reference.id ? reference.likedAt : null })),
        failedChannelIds: [], updatedAt: new Date(now).toISOString(), channelUpdatedAt: { sub: published(0) }, lastCompleteSyncAt: null
      },
      status: 'current', error: null
    } satisfies PersonalDashboard })
  })
  await page.route('**/api/personal/progress', (route) => {
    progress = route.request().postDataJSON()
    return route.fulfill({ status: 204 })
  })
  await visitVerticals()
  await expect(page.locator('#playing-title')).toHaveText(expected.id)
  await expect.poll(() => progress.reference).toEqual({ id: anchor.id })
  expect(progress.watchedThrough).toBeNull()
  const previous = page.getByRole('button', { name: 'Anterior' })
  const next = page.getByRole('button', { name: 'Siguiente' })
  const title = page.locator('#playing-title')
  await previous.click()
  await expect(title).toHaveText(anchor.id)
  await expect(page.getByRole('button', { name: 'Me gusta en YouTube', pressed: true })).toBeEnabled()
  await previous.click()
  await expect(title).toHaveText(olderLike.id)
  await expect(previous).toBeDisabled()
  expect(progress.id).toBe(expected.id)
  await next.click()
  await expect(title).toHaveText(anchor.id)
  await next.click()
  await expect(title).toHaveText(expected.id)
  await next.click()
  await expect.poll(() => progress.id).toBe(saved.id)
  expect(progress.watchedThrough).toEqual({ id: expected.id, publishedAt: expected.publishedAt })
  await page.getByRole('link', { name: 'Volver al panel' }).click()
  const ranking = page.locator('#ranking-sub')
  await expect(ranking.getByRole('img', { name: /67 % visto estimado/ })).toBeVisible()
  await ranking.getByRole('button', { name: 'Detalles estimación' }).click()
  await expect(ranking.getByText(/2 min pendientes. Shorts vistos hasta/).locator('time')).toHaveAttribute('datetime', expected.publishedAt)
  progress.seconds = 17
  await test.step('cold start resumes after Next even if sync fills a gap before the playing Short', async () => {
    await page.route('**/shorts/', async (route) => {
      const response = await route.fetch()
      await route.fulfill({ response, body: (await response.text()).replace('personalServer:false', 'personalServer:true') })
    })
    videos.push(video('late-arrival', 40))
    await page.goto('./shorts/')
    await expect(title).toHaveText(saved.id)
    await expect(page.locator('iframe[title^="Reproductor"]')).toHaveAttribute('src', /[?&]start=17(&|$)/)
    expect(progress.watchedThrough?.id).toBe(expected.id)
    videos.pop()
  })
  await visitVerticals()
  await expect(page.locator('#playing-title')).toHaveText(saved.id)
  await expect(page.locator('iframe[title^="Reproductor"]')).toHaveAttribute('src', /[?&]start=17(&|$)/)
  await previous.click()
  await expect(title).toHaveText(anchor.id)
  expect(progress).toMatchObject({ id: saved.id, seconds: 17 })
  await next.click()
  await expect(title).toHaveText(saved.id)
  likesAvailable = false
  await visitVerticals()
  await expect(page.getByText(/Se conserva tu posición guardada/)).toBeVisible()
  await expect(page.locator('iframe[title^="Reproductor"]')).toHaveAttribute('src', /[?&]start=17(&|$)/)
  likesAvailable = true
  reference = { id: anchor.id, likedAt: published(0) }
  await visitVerticals()
  await expect(title).toHaveText(saved.id)
  reference = { id: olderLike.id, likedAt: published(0) }
  await page.getByRole('button', { name: 'Actualizar', exact: true }).click()
  await expect(title).toHaveText(saved.id)
  reference = { id: saved.id, likedAt: published(3) }
  await page.getByRole('button', { name: 'Actualizar', exact: true }).click()
  await expect(title).toHaveText(newest.id)

  await test.step('vote from a player whose Google consent window has no opener', async () => {
    const tickets: string[] = []
    const votes: string[] = []
    const cached: string[] = []
    let approved: string | undefined
    let activeOwner = 'another-channel'
    await page.route('**/api/personal/session', (route) => route.fulfill({
      json: { status: 'connected', accountId: activeOwner, generation: 'renewed', profileKey: 'owner-profile' }
    }))
    await page.route('**/api/personal/vote-prepare', (route) => {
      expect(route.request().method()).toBe('POST')
      expect(route.request().headers()['x-net-generation']).toBe('renewed')
      tickets.push(route.request().postDataJSON().ticket)
      return route.fulfill({ json: { url: '/api/personal/vote-consent/' + tickets.length } })
    })
    await page.context().route('**/api/personal/vote-consent/*', async (route) => {
      expect(route.request().method()).toBe('GET')
      expect(route.request().postData()).toBeNull()
      await route.fulfill({ contentType: 'text/html', body: '<title>Consentimiento de prueba</title>' })
    })
    await page.route('**/api/personal/vote-grant', (route) => {
      expect(route.request().headers()['x-net-generation']).toBe('renewed')
      const grant = route.request().postDataJSON().ticket === approved
        ? { access_token: 'fixture', expires_in: 3600, scope: 'https://www.googleapis.com/auth/youtube.force-ssl' }
        : null
      return route.fulfill({ json: { grant } })
    })
    await page.route('https://www.googleapis.com/youtube/v3/channels?*', (route) => route.fulfill({ json: { items: [{ id: 'owner' }] } }))
    await page.route('https://www.googleapis.com/youtube/v3/videos/rate?*', (route) => {
      const { searchParams } = new URL(route.request().url())
      expect(searchParams.get('id')).toBe(newest.id)
      votes.push(searchParams.get('rating')!)
      return route.fulfill({ status: 204 })
    })
    await page.route('**/api/personal/liked', (route) => {
      expect(route.request().headers()['x-net-generation']).toBe('renewed')
      const { id, likedAt } = route.request().postDataJSON()
      expect(id).toBe(newest.id)
      cached.push(likedAt === null ? 'none' : 'like')
      return route.fulfill({ status: 204 })
    })
    const like = page.getByRole('button', { name: 'Me gusta en YouTube' })
    await like.click()
    await expect(page.getByRole('alert').filter({ hasText: 'La conexión de YouTube ha cambiado' })).toBeVisible()
    expect(tickets).toEqual([])
    activeOwner = 'owner'
    async function openConsent(manual = false) {
      const popup = page.context().waitForEvent('page')
      await like.click()
      if (manual) await page.getByRole('link', { name: 'Abrir autorización de Google' }).click()
      const consent = await popup
      await expect(consent).toHaveTitle('Consentimiento de prueba')
      expect(await consent.evaluate(() => window.opener === null)).toBe(true)
      return consent
    }
    await (await openConsent()).close()
    await page.getByRole('button', { name: 'Cancelar autorización' }).click()
    await expect(like).toBeEnabled()
    expect(votes).toEqual([])
    await page.evaluate(() => {
      window.open = () => null
    })
    const second = await openConsent(true)
    expect(tickets[1]).toBeTruthy()
    expect(tickets[1]).not.toBe(tickets[0])
    approved = tickets[1]
    await second.close()
    await expect(like).toHaveAttribute('aria-pressed', 'true')
    await like.click()
    await expect(like).toHaveAttribute('aria-pressed', 'false')
    await expect(title).toHaveText(newest.id)
    await expect.poll(() => cached).toEqual(['like', 'none'])
    expect(votes).toEqual(['like', 'none'])
  })

  await test.step('Next keeps moving while Access is expired and restores the latest mark', async () => {
    await page.unroute('**/api/personal/session')
    await page.route('**/api/personal/session', (route) => route.fulfill({
      json: { status: 'connected', accountId: 'owner', generation: 'test', profileKey: 'owner-profile' }
    }))
    reference = { id: anchor.id, likedAt: published(3) }
    progress = { id: anchor.id, publishedAt: anchor.publishedAt, seconds: 0, finished: true }
    let expired = true
    let rejected = 0
    await page.route('**/api/personal/progress', (route) => {
      if (expired) {
        rejected++
        return route.fulfill({ status: 401 })
      }
      progress = route.request().postDataJSON()
      return route.fulfill({ status: 204 })
    })
    await page.goto('./shorts/')
    await expect(title).toHaveText(expected.id)
    await expect.poll(() => rejected).toBeGreaterThan(0)
    const login = page.getByRole('button', { name: 'Volver a iniciar sesión' })
    await expect(login).toHaveCount(0)
    await next.click()
    await expect(title).toHaveText(saved.id)
    await expect(login).toBeVisible()
    await next.click()
    await expect(title).toHaveText(newest.id)
    expect(progress.id).toBe(anchor.id)
    expired = false
    await login.click()
    await expect(title).toHaveText(newest.id)
    await expect.poll(() => progress.watchedThrough?.id).toBe(saved.id)
    await expect(login).toHaveCount(0)
  })
})

test('partial vertical queue plays available videos and keeps its place when channels recover', async ({ page }) => {
  const failed = ['alpha', 'beta', 'gamma']
  const now = new Date()
  function video(id: string, daysAgo: number, channelId = 'available') {
    return {
      id, channelId, title: id, publishedAt: new Date(now.getTime() - daysAgo * 86400000).toISOString(),
      durationIso: 'PT1M', durationSeconds: 60, liveStatus: 'none', isVertical: true, likedByMe: false, verticalLikedAt: null,
      thumbnailUrl: '', url: `https://www.youtube.com/watch?v=${id}`
    }
  }
  const first = video('Primero', 6)
  const cached = video('En caché', 4, 'alpha')
  const cachedLater = video('Otro del mismo canal', 3, 'alpha')
  const older = video('Recuperado anterior', 8, 'beta')
  const newer = video('Recuperado posterior', 2, 'gamma')
  const subscriptions = ['available', ...failed].map((id) => ({ id, title: id, avatarUrl: '', url: '' }))
  let refreshes = 0
  const channelRules: Record<string, ReturnType<typeof createChannelContentRule>> = {}
  let progress: VerticalProgress | null = null
  await page.route('**/terms/', async (route) => {
    const response = await route.fetch()
    const body = (await response.text()).replace('personalServer:false', 'personalServer:true')
    await route.fulfill({ response, body })
  })
  await page.route('https://accounts.google.com/**', (route) => route.fulfill({ body: '' }))
  await page.route('https://www.youtube.com/**', (route) => route.fulfill({ body: '' }))
  await page.route('**/api/personal/session', (route) => route.fulfill({
    json: { status: 'connected', accountId: 'owner', generation: 'test', profileKey: 'owner-profile' }
  }))
  await page.route('**/api/personal/progress', (route) => {
    progress = route.request().postDataJSON()
    return route.fulfill({ status: 204 })
  })
  await page.route('**/api/personal/vertical-reference', (route) => route.fulfill({ json: { reference: null } }))
  await page.route('**/api/personal/rule', (route) => {
    const { channel, field, value } = route.request().postDataJSON()
    expect(route.request().headers()['x-net-generation']).toBe('test')
    channelRules[channel] = changeChannelRule(channelRules[channel] ?? createChannelContentRule(), field, value)
    return route.fulfill({ json: channelRules[channel] })
  })
  await page.route(/\/api\/personal\/(dashboard|refresh)$/, (route) => {
    if (route.request().method() === 'POST') refreshes++
    const partial = refreshes < 2
    const legacy = { ...older, isVertical: undefined, likedByMe: undefined }
    const videos = refreshes === 0 ? [] : partial ? [first, cached, cachedLater, legacy] : [first, cached, cachedLater, older, newer]
    return route.fulfill({
      json: {
        settings: { rankingByName: false, hiddenVideoIds: [], discardedVideoIds: [], preferences: { accountId: 'owner', channelRules }, minutes: 30, progress },
        snapshot: {
          version: 1, accountId: 'owner', subscriptions, videos, failedChannelIds: partial ? failed : [],
          channelUpdatedAt: {}, lastCompleteSyncAt: null, updatedAt: now.toISOString()
        },
        status: partial ? 'partial' : 'current',
        error: refreshes === 1 ? { kind: 'partial_channel', message: 'No se pudieron actualizar 3 canales.', recoverable: true } : null
      }
    })
  })

  await page.goto('./terms/', { waitUntil: 'networkidle' })
  await page.getByRole('link', { name: 'Volver a Not Enough Time' }).click()
  await page.getByRole('link', { name: 'Ver mis Shorts' }).click()
  const warning = page.getByRole('status').filter({ hasText: 'No se pudieron actualizar 3 canales.' })
  const refresh = page.getByRole('button', { name: 'Actualizar', exact: true })
  const next = page.getByRole('button', { name: 'Siguiente' })
  const title = page.locator('#playing-title')
  await expect(warning).toBeVisible()
  await expect(page.getByText('No quedan Shorts pendientes entre los vídeos disponibles.')).toBeVisible()
  await refresh.click()
  await expect(title).toHaveText(first.title)
  await expect(page.getByRole('button', { name: 'Anterior' })).toBeDisabled()
  await expect(warning).toBeVisible()
  const hide = page.getByRole('button', { name: 'No ver Shorts de este canal' })
  for (const viewport of [{ width: 320, height: 700 }, { width: 844, height: 390 }, { width: 1280, height: 800 }]) {
    await page.setViewportSize(viewport)
    await page.evaluate(() => window.scrollTo(0, 0))
    const player = page.locator('iframe[title^="Reproductor"]')
    await expect(player).toBeInViewport({ ratio: 1 })
    const frame = (await player.boundingBox())!
    expect(frame.y).toBe(0)
    expect(frame.width).toBe(viewport.width)
    expect(frame.height).toBeGreaterThan(viewport.height * 0.7)
    for (const name of ['Anterior', 'Me gusta en YouTube', 'Siguiente']) {
      await expect(page.getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 1 })
    }
    const detailsBox = (await title.boundingBox())!
    const queueBox = (await page.getByRole('heading', { name: 'Cola de Shorts' }).boundingBox())!
    if (viewport.width >= 844) expect(queueBox.x).toBeGreaterThan(detailsBox.x + detailsBox.width)
    else expect(queueBox.y).toBeGreaterThan(detailsBox.y + detailsBox.height)
    for (const secondary of [title, hide, warning, refresh, page.getByText('3 pendientes', { exact: true })]) {
      expect((await secondary.boundingBox())!.y).toBeGreaterThanOrEqual(viewport.height)
    }
  }
  await expect(page.getByRole('alert').filter({ hasText: '3 canales' })).toHaveCount(0)
  await next.click()
  await expect(title).toHaveText(cached.title)
  await refresh.click()
  await expect(warning).toHaveCount(0)
  await expect(title).toHaveText(cached.title)
  await next.click()
  await expect(title).toHaveText(cachedLater.title)
  const previous = page.getByRole('button', { name: 'Anterior' })
  await previous.click()
  await expect(title).toHaveText(cached.title)
  await hide.click()
  await expect(title).toHaveText(newer.title)
  await expect(next).toBeInViewport({ ratio: 1 })
  expect(refreshes).toBe(2)
  await refresh.click()
  await previous.click()
  await expect(title).toHaveText(first.title)
  await next.click()
  await expect(title).toHaveText(newer.title)
  await page.getByRole('link', { name: 'Canales ocultos (1)' }).click()
  await expect(page.getByRole('heading', { name: 'Canales ocultos' })).toBeVisible()
  await page.getByRole('button', { name: 'Volver a ver Shorts de alpha' }).click()
  await expect(page.getByText('No hay canales ocultos en Mis Shorts.')).toBeVisible()
  await page.getByRole('link', { name: 'Volver a Mis Shorts' }).click()
  await expect(page.getByText('Canales ocultos (1)')).toHaveCount(0)
  expect(channelRules.alpha?.selectedCategories).toEqual({ short: true, long: true, live: true })
  await expect(title).toHaveText(cachedLater.title)
  await next.click()
  await expect(title).toHaveText(newer.title)
  await next.click()
  await expect(page.getByText('Estás al día.', { exact: false })).toBeVisible()
})

test('old player bookmarks redirect to Shorts inside the Pages scope', async ({ page }) => {
  await page.goto('./verticales/')
  await expect(page).toHaveURL(new RegExp(`${escapeRegExp(basePath)}shorts/$`))
  await expect(page.getByRole('heading', { name: 'Mis Shorts' })).toBeVisible()
})

test('browser can install the fullscreen Shorts app behind a cookie-protected manifest', async ({ page, context, baseURL, request }) => {
  await context.addCookies([{ name: 'test_session', value: 'active', url: baseURL!, httpOnly: true }])
  await context.route('**/manifest.webmanifest', async (route) => {
    const cookie = await route.request().headerValue('cookie')
    if (cookie?.includes('test_session=active')) return route.continue()
    return route.fulfill({ status: 403 })
  })
  await page.route('https://accounts.google.com/**', (route) => route.fulfill({ body: '' }))
  await page.goto('./shorts/')
  await expect(page.getByRole('heading', { name: 'Mis Shorts' })).toBeVisible()
  const session = await context.newCDPSession(page)
  const { url, data, errors } = await session.send('Page.getAppManifest')
  expect(new URL(url).pathname).toBe(`${basePath}manifest.webmanifest`)
  expect((await request.head(url)).headers()['content-type']).toContain('application/manifest+json')
  expect(errors).toEqual([])
  const manifest = JSON.parse(data!)
  expect(manifest).toMatchObject({ id: basePath, scope: basePath, start_url: `${basePath}shorts/`, display: 'fullscreen', background_color: '#ffffff' })
  expect(manifest.icons.map((icon: { sizes: string }) => icon.sizes)).toEqual(['192x192', '512x512'])
  for (const icon of manifest.icons) expect((await request.get(icon.src)).ok()).toBe(true)
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  const { installabilityErrors } = await session.send('Page.getInstallabilityErrors')
  expect(installabilityErrors).toEqual([])
})

test('iPhone startup images resolve inside the Pages scope in both orientations', async ({ page, request }) => {
  await page.goto('./')
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', `${basePath}icon-192.png`)
  const images = page.locator('link[rel="apple-touch-startup-image"][media*="390px"][media*="844px"]')
  for (const [orientation, width, height] of [['portrait', 1170, 2532], ['landscape', 2532, 1170]] as const) {
    const image = images.and(page.locator(`[media*="${orientation}"]`))
    await expect(image).toHaveCount(1)
    const href = await image.getAttribute('href')
    expect(href).toMatch(new RegExp(`^${escapeRegExp(basePath)}`))
    const response = await request.get(href!)
    expect(response.headers()['content-type']).toContain('image/png')
    const png = await response.body()
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([width, height])
  }
})

function normalizeBasePath(value: string): string {
  const withLeadingSlash = value.startsWith('/') ? value : `/${value}`
  return withLeadingSlash.endsWith('/') ? withLeadingSlash : `${withLeadingSlash}/`
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
