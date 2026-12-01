import { expect, test, type Page } from '@playwright/test'
import {
  blockExternalTestRequests,
  expectAccessiblePage,
  expectMinimumInteractiveTargets,
  expectNoHorizontalOverflow,
  viewports
} from './accessibility-helpers'

test.beforeEach(async ({ page }) => {
  await blockExternalTestRequests(page)
})

async function mockPlayer(page: Page) {
  await page.route('https://www.youtube.com/embed/**', (route) => route.fulfill({
    contentType: 'text/html', body: '<html lang="es"><title>Vídeo</title></html>'
  }))
  await page.route('https://www.youtube.com/iframe_api', (route) => route.fulfill({
    contentType: 'text/javascript',
    body: `window.YT = { Player: class {
      constructor(frame, { events }) {
        this.videoId = new URL(frame.src).pathname.split('/').pop()
        queueMicrotask(() => events.onReady())
        this.listener = event => events.onStateChange({ data: event.detail })
        window.addEventListener('fixture-player-state', this.listener)
        frame.dataset.fixtureReady = 'true'
      }
      getVideoUrl() { return 'https://www.youtube.com/watch?v=' + this.videoId }
      loadVideoById({ videoId }) { this.videoId = videoId }
      cueVideoById({ videoId }) { this.videoId = videoId }
      getCurrentTime() { return 17 }
      destroy() { window.removeEventListener('fixture-player-state', this.listener) }
    } }; window.onYouTubeIframeAPIReady()`
  }))
}

test('Mis vídeos opens an old saved video and its card vote removes it from the playlist', async ({ page }) => {
  await mockPlayer(page)
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('seeded-mosaic')) {
      localStorage.setItem('not-enough-time:mock-list:watch later - propia', JSON.stringify(['science-old']))
      sessionStorage.setItem('seeded-mosaic', '1')
    }
  })
  await page.goto('./')
  await page.getByRole('link', { name: 'Ver mis vídeos' }).click()
  const title = 'Este vídeo queda fuera de la ventana mensual'
  const play = page.getByRole('button', { name: 'Reproducir ' + title })
  await expect(play).toBeVisible()
  await play.click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.getByTitle('Reproductor de YouTube · ' + title)).toBeVisible()
  await page.getByRole('button', { name: 'Cerrar', exact: true }).click()
  await expect(play).toBeFocused()
  await play.click()
  await expect(page.locator('iframe[data-fixture-ready]')).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('fixture-player-state', { detail: 0 })))
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(play).toBeFocused()
  await page.getByRole('button', { name: 'Me gusta · ' + title }).click()
  await expect(play).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => localStorage.getItem('not-enough-time:mock-list:watch later - propia'))).toBe('[]')
  await page.reload()
  await expect(page.getByRole('button', { name: /^Reproducir / }).first()).toBeVisible()
  await expect(play).toHaveCount(0)
})

test('dashboard fixture is accessible and responsive without real YouTube requests', async ({ page }) => {
  const youtubeRequests: string[] = []
  page.on('request', (request) => {
    if (request.url().startsWith('https://www.googleapis.com/youtube/')) {
      youtubeRequests.push(request.url())
    }
  })

  for (const viewport of viewports) {
    await test.step(viewport.name, async () => {
      await page.emulateMedia({ colorScheme: viewport.name === 'mobile-390' ? 'dark' : 'light' })
      await page.setViewportSize(viewport)
      await page.goto('./', { waitUntil: 'domcontentloaded' })
      await expect(page.getByText('Fixture de desarrollo')).toBeVisible()
      await expect(page.getByText(/Uso personal/i)).toHaveCount(0)
      await expect(page.getByRole('contentinfo').getByText(/calcula sus propias métricas/)).toBeVisible()
      await expect(page.getByRole('heading', { name: 'Vídeos recientes' })).toBeVisible()

      const periods = page.getByRole('group', {
        name: 'Periodo de publicación de los vídeos recientes'
      })
      await expect(periods.getByRole('button', { name: '30 días' })).toHaveAttribute('aria-pressed', 'true')
      await expect(periods.getByRole('button', { name: '7 días' })).toHaveAttribute('aria-pressed', 'false')
      await expect(page.getByRole('link', {
        name: /Ver en YouTube: Arquitectura limpia en un proyecto Nuxt real de Dev Pragmático \(se abre en una pestaña nueva\)/
      })).toBeVisible()

      await page.getByText('Actividad y capacidad diaria', { exact: true }).click()
      await expectAccessiblePage(page)
      await expectMinimumInteractiveTargets(page)
      await expectNoHorizontalOverflow(page)
    })
  }

  expect(youtubeRequests).toEqual([])
})

test('keeps header actions on one row with an icon-only refresh button on portrait phones', async ({ page }) => {
  await page.goto('./')
  const header = page.locator('header').first()
  const theme = header.getByRole('button', { name: /Cambiar a tema/ })
  const shorts = header.getByRole('link', { name: 'Ver mis Shorts' })
  const refresh = header.getByRole('button', { name: 'Actualizar', exact: true })
  const label = refresh.getByText('Actualizar')
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 })
    await expect(label).toHaveCSS('width', '1px')
    await expect(refresh).toHaveCSS('width', '44px')
    await expect(refresh).toHaveCSS('height', '44px')
    const [themeBox, shortsBox, refreshBox] = await Promise.all([theme.boundingBox(), shorts.boundingBox(), refresh.boundingBox()])
    expect(shortsBox!.y).toBe(themeBox!.y)
    expect(refreshBox!.y).toBe(themeBox!.y)
    await expect(refresh.locator('svg')).toBeInViewport()
  }
  for (const viewport of [{ width: 568, height: 320 }, { width: 1280, height: 800 }]) {
    await page.setViewportSize(viewport)
    await expect(label).toHaveCSS('position', 'static')
  }
})

test('groups activity and daily capacity under one keyboard disclosure', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto('./')
  const group = page.locator('details').filter({ has: page.getByText('Actividad y capacidad diaria', { exact: true }) })
  const toggle = group.locator('summary')
  const metrics = group.getByText('Últimas 24 h', { exact: true })
  const capacity = page.getByRole('region', { name: 'Capacidad diaria' })
  const minutes = capacity.getByRole('spinbutton')
  await expect(toggle).toBeVisible()
  await expect(metrics).toBeHidden()
  await expect(capacity).toBeHidden()

  await toggle.press('Enter')
  await expect(minutes).toBeVisible()
  const cards = group.getByRole('article').filter({ hasText: 'Últimos 7 días' })
  const cardBox = (await cards.boundingBox())!
  const capacityBox = (await capacity.boundingBox())!
  expect(capacityBox.y).toBeGreaterThanOrEqual(cardBox.y + cardBox.height)
  const inputBox = (await minutes.boundingBox())!
  const statusBox = (await capacity.getByText('Ritmo diario requerido').boundingBox())!
  expect(statusBox.x).toBeGreaterThan(inputBox.x + inputBox.width)
  const stats = capacity.locator('dl').filter({ has: page.getByText('Canales activos', { exact: true }) })
  for (const width of [1280, 768, 320]) {
    await page.setViewportSize({ width, height: 800 })
    const statsBox = (await stats.boundingBox())!
    const input = (await minutes.boundingBox())!
    expect(statsBox.y).toBeGreaterThanOrEqual(input.y + input.height)
    for (const label of ['Canales activos', 'Vídeo medio']) {
      const term = stats.getByText(label, { exact: true })
      const termBox = (await term.boundingBox())!
      const value = (await term.locator('..').getByRole('definition').boundingBox())!
      expect(value.x).toBeGreaterThanOrEqual(termBox.x + termBox.width)
      expect(Math.abs(value.y - termBox.y)).toBeLessThan(3)
    }
  }
  await minutes.fill('8')
  await minutes.blur()

  await toggle.press('Space')
  await expect(metrics).toBeHidden()
  await expect(capacity).toBeHidden()
  await expect(page.getByRole('heading', { name: 'Canales' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Vídeos recientes' })).toBeVisible()
  await toggle.press('Enter')
  await expect(minutes).toHaveValue('8')
})

test('shows covered and missing viewing time as a pie while capacity is in deficit', async ({ page }) => {
  await page.goto('./')
  await page.getByText('Actividad y capacidad diaria', { exact: true }).click()
  const minutes = page.getByRole('spinbutton', { name: 'Minutos disponibles al día' })
  const chart = page.getByRole('figure', { name: 'Reparto del tiempo diario requerido' })
  const pie = chart.locator('.capacity-pie')
  await expect(minutes).toHaveValue('')
  const estimate = page.getByText(/Estimación parcial · .*\/día/)
  await expect(estimate).toBeVisible()
  await minutes.fill('0')
  await minutes.blur()
  await page.reload()
  await page.getByText('Actividad y capacidad diaria', { exact: true }).click()
  await expect(minutes).toHaveValue('0')
  await expect(estimate).toHaveCount(0)
  await expect(chart.getByText('Cubierto', { exact: true })).toBeVisible()
  await expect(chart.getByText('Por cubrir', { exact: true })).toBeVisible()
  await expect(chart.getByRole('definition').first()).toHaveText('0 min')
  await expect(pie).toHaveCSS('--coverage', '0%')
  await expect(pie).toHaveCSS('background-image', /conic-gradient/)

  await minutes.fill('5')
  await minutes.blur()
  await expect(chart.getByRole('definition').first()).toHaveText('5 min')
  const coverage = await pie.evaluate((element) => parseFloat(getComputedStyle(element).getPropertyValue('--coverage')))
  expect(coverage).toBeGreaterThan(0)
  expect(coverage).toBeLessThan(100)

  await minutes.fill('1440')
  await minutes.blur()
  await expect(page.getByText('Capacidad suficiente', { exact: true })).toBeVisible()
  await expect(chart).toHaveCount(0)
  await minutes.fill('')
  await minutes.blur()
  await expect(estimate).toBeVisible()
})

test('channel stripes use independent widths from the same left edge', async ({ page }) => {
  await page.goto('./')
  const known = page.locator('#ranking-ciencia-en-corto').getByRole('img', { name: /6 % del tiempo publicado entre tus canales\. 56 % visto/ })
  await expect(known).toBeVisible()
  const track = (await known.boundingBox())!
  const fills = known.locator(':scope > div')
  const red = (await fills.nth(0).boundingBox())!
  const green = (await fills.nth(1).boundingBox())!
  expect(red.x).toBe(track.x)
  expect(green.x).toBe(track.x)
  expect(green.y).toBe(red.y + red.height)
  expect(Math.round(red.width * 100 / track.width)).toBe(6)
  expect(Math.round(green.width * 100 / track.width)).toBe(56)

  const unknown = page.locator('#ranking-indie-games-lab').getByRole('img', { name: /20 % del tiempo publicado entre tus canales\. Sin estimación/ })
  await expect(unknown.locator(':scope > div')).toHaveCount(1)
})

test('channel rules recalculate the pending estimate and cached likes survive reload', async ({ page }) => {
  await page.goto('./')
  const channel = page.locator('#ranking-dev-pragmatico')
  const toggle = channel.getByRole('button', { name: 'Detalles estimación' })
  const tooltip = channel.getByRole('tooltip', { name: 'Detalles estimación' })
  const total = channel.getByText(/Pendiente estimado en los últimos 30 días/)
  const published = channel.getByText(/^[\d.,]+ h$/)
  const otherChannel = page.locator('#ranking-historia-visual')
  const otherToggle = otherChannel.getByRole('button', { name: 'Detalles estimación' })
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(total).toBeHidden()
  for (const viewport of viewports) {
    await page.setViewportSize(viewport)
    const buttonBox = (await toggle.boundingBox())!
    const hoursBox = (await published.boundingBox())!
    expect(buttonBox.x + buttonBox.width).toBeLessThanOrEqual(hoursBox.x)
    expect(Math.abs(buttonBox.y + buttonBox.height / 2 - hoursBox.y - hoursBox.height / 2)).toBeLessThan(2)
  }
  await toggle.hover()
  await expect(tooltip).toHaveText('Detalles estimación')
  await published.hover()
  await expect(tooltip).toBeHidden()
  await toggle.focus()
  await expect(tooltip).toBeVisible()
  await toggle.press('Escape')
  await expect(tooltip).toBeHidden()
  const closedColor = await toggle.locator('svg').evaluate((icon) => getComputedStyle(icon).color)
  await toggle.press('Enter')
  await expect(total).toHaveText(/38 min \(total parcial\)/)
  await expect(total).toBeVisible()
  await expect(toggle.locator('svg')).not.toHaveCSS('color', closedColor)
  await expect(otherToggle).toHaveAttribute('aria-expanded', 'false')
  await otherToggle.click()
  await expect(total).toBeVisible()
  await toggle.press('Space')
  await expect(total).toBeHidden()
  await expect(otherChannel.getByText(/Pendiente estimado en los últimos 30 días/)).toBeVisible()
  await toggle.click()
  await expect(channel.getByRole('link', { name: 'Tests que detectan regresiones de verdad' })).toBeVisible()
  await expect(channel.getByText('Sin referencia', { exact: true })).toHaveCount(2)
  const all = channel.getByRole('checkbox', { name: /Ver todos los formatos/ })
  const videos = channel.getByRole('checkbox', { name: /Ver vídeos de/ })
  await expect(all).toBeChecked()
  await videos.check()
  await expect(all).not.toBeChecked()
  await expect(total).not.toContainText('parcial')
  await page.reload()
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await toggle.click()
  await expect(total).toContainText('38 min')
  await expect(total).not.toContainText('parcial')
  await videos.uncheck()
  await expect(all).toBeChecked()
  await expect(total).toContainText('parcial')
  await channel.getByRole('checkbox', { name: /Ver shorts de/ }).check()
  await all.check()
  await expect(videos).not.toBeChecked()
  await expect(channel.getByRole('checkbox', { name: /Ver shorts de/ })).not.toBeChecked()
})

test.describe('Channel hours tooltip', () => {
  test.use({ hasTouch: true })

  test('recalculates monthly shares across channels when only Shorts are selected', async ({ page }) => {
    await page.goto('./')
    const indie = page.locator('#ranking-indie-games-lab')
    const history = page.locator('#ranking-historia-visual')
    const indieHours = indie.getByRole('button', { name: / h$/ })
    const historyHours = history.getByRole('button', { name: / h$/ })
    const share = indie.getByText('20 % del tiempo publicado entre tus canales')
    await expect(share).toBeHidden()
    await indieHours.hover()
    await expect(share).toBeVisible()
    await share.hover()
    await expect(share).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(share).toBeHidden()
    await history.getByRole('button', { name: 'Detalles estimación' }).focus()
    await page.keyboard.press('Tab')
    await expect(historyHours).toBeFocused()
    await expect(history.getByText('24 % del tiempo publicado entre tus canales')).toBeVisible()

    await indie.getByRole('checkbox', { name: /Ver shorts de/ }).check()

    await page.setViewportSize({ width: 320, height: 800 })
    await indieHours.tap()
    await expect(indie.getByText('12 % del tiempo publicado entre tus canales')).toBeVisible()
    await expect(indie.getByText('1 vídeo', { exact: true })).toBeVisible()
    await expectNoHorizontalOverflow(page)
    await historyHours.tap()
    await expect(history.getByText('27 % del tiempo publicado entre tus canales')).toBeVisible()
  })
})

test('changes the latest publication as channel and format exclusions are toggled', async ({ page }) => {
  await page.goto('./')
  const channel = page.locator('#ranking-indie-games-lab')
  const latest = channel.getByRole('paragraph').filter({ hasText: 'Último publicado:' })
  const excluded = channel.getByRole('button', { name: 'Excluir canal Indie Games Lab' })
  const newest = 'Analizando diez prototipos jugables en una tarde'
  const horizontal = 'Diseñar sonido para un juego pequeño'

  await expect(latest).toContainText(newest)
  await channel.getByRole('checkbox', { name: 'Ver vídeos de Indie Games Lab' }).check()
  await expect(latest).toContainText(horizontal)
  await excluded.click()
  await expect(latest).toContainText(newest)
  await expect(channel.getByText('0 vídeos', { exact: true })).toBeVisible()
  await page.reload()
  await expect(latest).toContainText(newest)
  await channel.getByRole('button', { name: /Volver a incluir canal/ }).click()
  await expect(latest).toContainText(horizontal)
})

test.describe('Short publication time', () => {
  test.use({ timezoneId: 'America/New_York', hasTouch: true })

  test('reveals the local time with hover, keyboard and touch', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-11-30T10:35:19Z'))
    await page.route('https://www.youtube.com/**', (route) => route.fulfill({ body: '' }))
    await page.goto('./shorts/')

    const date = page.getByRole('button', { name: 'Hora de publicación del 27/11/2026' })
    const hour = page.getByText('23:35', { exact: true })
    await expect(date.locator('time')).toHaveAttribute('datetime', '2026-11-28T04:35:19.000Z')
    await expect(hour).toBeHidden()
    await date.hover()
    await expect(hour).toBeVisible()
    await page.locator('#playing-title').hover()
    await expect(hour).toBeHidden()

    await page.getByRole('button', { name: 'Siguiente' }).focus()
    await page.keyboard.press('Tab')
    await expect(page.getByRole('link', { name: 'Volver al panel' })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(date).toBeFocused()
    await expect(date).toHaveAccessibleDescription('23:35')
    await expect(hour).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(hour).toBeHidden()
    await page.keyboard.press('Tab')
    await date.tap()
    await expect(hour).toBeVisible()
    await date.tap()
    await expect(hour).toBeHidden()

    await page.getByRole('button', { name: 'Siguiente' }).click()
    const nextDate = page.getByRole('button', { name: 'Hora de publicación del 29/11/2026' })
    await nextDate.tap()
    await expect(nextDate).toHaveAccessibleDescription('11:35')
  })
})

test('vertical queue resumes the same second, votes independently and waits for manual advance', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 })
  await mockPlayer(page)
  await page.goto('./')
  await page.getByRole('link', { name: 'Ver mis Shorts' }).click()
  await expect(page).toHaveURL(/\/shorts\/$/)
  const title = page.locator('#playing-title')
  await expect(title).toHaveText('Analizando diez prototipos jugables en una tarde')
  await page.getByRole('button', { name: 'Anterior' }).click()
  await expect(title).toHaveText('La energía solar vista desde una azotea')
  await expect(page.getByRole('button', { name: 'Anterior' })).toBeDisabled()
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(title).toHaveText('Analizando diez prototipos jugables en una tarde')
  await expectNoHorizontalOverflow(page)
  const playerState = (code: number) => page.evaluate((detail) => {
    window.dispatchEvent(new CustomEvent('fixture-player-state', { detail }))
  }, code)
  await expect(page.locator('iframe[data-fixture-ready]')).toBeVisible()
  await playerState(1)
  await playerState(2)
  await page.reload()
  await expect(page.locator('iframe[title^="Reproductor"]')).toHaveAttribute('src', /start=17/)
  await expect(page.locator('iframe[data-fixture-ready]')).toBeVisible()
  await playerState(1)
  await page.getByRole('button', { name: 'reset fecha último visto' }).click()
  await expect(page.locator('iframe[data-fixture-ready]')).toHaveAttribute('src', /start=0&/)
  await page.reload()
  await expect(page.locator('iframe[data-fixture-ready]')).toHaveAttribute('src', /start=0&/)
  await page.getByRole('button', { name: 'Me gusta en YouTube' }).click()
  await expect(page.getByRole('button', { name: 'Me gusta en YouTube', pressed: true })).toBeEnabled()
  await expect(title).toHaveText('Analizando diez prototipos jugables en una tarde')
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(title).toHaveText('Tres cenas rápidas con arroz y verduras')
  await page.getByRole('button', { name: 'Anterior' }).click()
  await expect(title).toHaveText('Analizando diez prototipos jugables en una tarde')
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(title).toHaveText('Tres cenas rápidas con arroz y verduras')
  await expect(page.locator('iframe[data-fixture-ready]')).toBeVisible()
  await playerState(1)
  await playerState(0)
  await expect(title).toHaveText('Tres cenas rápidas con arroz y verduras')
  await page.reload()
  await expect(title).toHaveText('Tres cenas rápidas con arroz y verduras')
  await expect(page.locator('iframe[data-fixture-ready]')).toHaveAttribute('src', /start=17/)
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await playerState(1)
  await playerState(0)
  await expect(title).toHaveText('Por qué el océano cambia el clima de una ciudad')
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.getByText('Estás al día.', { exact: false })).toBeVisible()
  await page.reload()
  await expect(page.getByText('Estás al día.', { exact: false })).toBeVisible()
})

test('removes a previously liked Short, keeps it on screen and updates the reset reference', async ({ page }) => {
  await page.route('https://www.youtube.com/**', (route) => route.fulfill({ body: '' }))
  await page.goto('./shorts/')
  await page.getByRole('button', { name: 'Anterior' }).click()
  const title = page.locator('#playing-title')
  const like = page.getByRole('button', { name: 'Me gusta en YouTube' })
  const reset = page.getByRole('button', { name: 'reset fecha último visto' })
  await expect(title).toHaveText('La energía solar vista desde una azotea')
  await expect(like).toHaveAttribute('aria-pressed', 'true')
  await like.press('Space')
  await expect(like).toHaveAttribute('aria-pressed', 'false')
  await expect(title).toHaveText('La energía solar vista desde una azotea')
  await expect(reset).toBeDisabled()
  await page.reload()
  await expect(title).toHaveText('La energía solar vista desde una azotea')
  await expect(like).toHaveAttribute('aria-pressed', 'false')
  await like.click()
  await expect(reset).toBeEnabled()
  await like.click()
  await page.getByRole('button', { name: 'Actualizar', exact: true }).click()
  await expect(reset).toHaveAccessibleDescription(/No hay Shorts disponibles con «Me gusta»/)
  await expect(like).toHaveAttribute('aria-pressed', 'false')
})

test('resets the completed Shorts queue and dashboard to the latest available like', async ({ page }) => {
  await page.addInitScript(() => {
    const key = 'not-enough-time:mock-vertical-likes'
    if (!localStorage.getItem(key)) localStorage.setItem(key, '[]')
  })
  await page.route('https://www.youtube.com/**', (route) => route.fulfill({ body: '' }))
  await page.setViewportSize({ width: 320, height: 800 })
  await page.goto('./shorts/')
  const reset = page.getByRole('button', { name: 'reset fecha último visto' })
  const next = page.getByRole('button', { name: 'Siguiente' })
  await expect(reset).toBeDisabled()
  await expect(reset).toHaveAccessibleDescription('No hay Shorts disponibles con «Me gusta» para restablecer la fecha.')
  await next.click()
  await expect(page.locator('#playing-title')).toHaveText('Analizando diez prototipos jugables en una tarde')
  const likedDate = await page.locator('#playing-title + div time').getAttribute('datetime')
  await page.getByRole('button', { name: 'Me gusta en YouTube' }).click()
  await expect(reset).toBeEnabled()
  await next.click()
  await next.click()
  await next.click()
  await expect(page.getByText('Estás al día.', { exact: false })).toBeVisible()
  await reset.click()
  await expect(page.locator('#playing-title')).toHaveText('Tres cenas rápidas con arroz y verduras')
  await expect(page.getByText('2 pendientes', { exact: true })).toBeVisible()
  await expectNoHorizontalOverflow(page)
  await page.reload()
  await expect(page.locator('iframe[title^="Reproductor"]')).toHaveAttribute('src', /kitchen-rice.*start=0&/)
  await page.getByRole('link', { name: 'Volver al panel' }).click()
  const kitchen = page.locator('#ranking-cocina-de-semana')
  await kitchen.getByRole('button', { name: 'Detalles estimación' }).click()
  const shorts = kitchen.locator('dd').filter({ hasText: 'Shorts vistos hasta el' })
  await expect(shorts).toContainText('24 min pendientes')
  await expect(shorts.locator('time')).toHaveAttribute('datetime', likedDate!)
})

test('combines the recent format with the rules for each channel', async ({ page }) => {
  await page.goto('./')
  const channel = page.locator('#ranking-cocina-de-semana')
  const selectShorts = channel.getByRole('checkbox', { name: /Ver shorts de/ })
  const formats = page.getByRole('group', { name: 'Formato de vídeos recientes' })
  const horizontal = page.locator('#video-kitchen-soups')
  const short = page.locator('#video-kitchen-rice')

  await expect(horizontal).toBeVisible()
  await selectShorts.check()
  await expect(horizontal).toHaveCount(0)
  await expect(page.locator('#video-dev-cache-2026')).toBeVisible()
  await formats.getByRole('button', { name: 'Shorts' }).click()
  await expect(short).toBeVisible()
  await formats.getByRole('button', { name: 'Todos' }).click()
  await expect(short).toBeVisible()
  await expect(horizontal).toHaveCount(0)
  await channel.getByRole('button', { name: /Excluir canal/ }).click()
  await expect(short).toHaveCount(0)
  await expect(page.locator('#video-science-ocean-thermal')).toBeVisible()
})

test('hides liked uploads by default and includes them on demand within the selected filters', async ({ page }) => {
  await page.goto('./')
  const recent = page.getByRole('region', { name: 'Vídeos recientes' })
  const withoutLikes = recent.getByRole('button', { name: 'mostrando sin megusta', exact: true })
  const withLikes = recent.getByRole('button', { name: 'mostrando todos', exact: true })
  const likedVideo = recent.locator('#video-dev-testing')
  const likedShort = recent.locator('#video-science-solar')
  await expect(withoutLikes).toHaveAttribute('aria-pressed', 'false')
  await expect(recent.locator('#video-dev-cache-2026')).toBeVisible()
  await expect(likedVideo).toHaveCount(0)
  await withoutLikes.press('Space')
  await expect(withLikes).toHaveAttribute('aria-pressed', 'true')
  await expect(likedVideo).toBeVisible()
  await expect(likedShort).toHaveCount(0)

  await recent.getByRole('button', { name: 'Shorts', exact: true }).click()
  await expect(likedShort).toBeVisible()
  await recent.getByRole('button', { name: '24 h', exact: true }).click()
  await expect(likedShort).toHaveCount(0)
  await recent.getByRole('button', { name: '30 días', exact: true }).click()
  await expect(likedShort).toBeVisible()
  await withLikes.press('Enter')
  await expect(likedShort).toHaveCount(0)
  await expect(recent.locator('#video-kitchen-rice')).toBeVisible()
})

test('collapses recent videos independently and remembers the choice on reload', async ({ page }) => {
  await page.goto('./')
  const recent = page.getByRole('region', { name: 'Vídeos recientes' })
  const toggle = recent.locator('summary')
  const ranking = page.locator('#channel-rules')
  const formats = recent.getByRole('group', { name: 'Formato de vídeos recientes' })
  const periods = recent.getByRole('group', { name: 'Periodo de publicación de los vídeos recientes' })
  const allFormats = formats.getByRole('button', { name: 'Todos', exact: true })
  const pager = recent.getByRole('navigation', { name: 'Paginación superior de vídeos recientes' })

  await expect(periods).toBeVisible()
  await allFormats.click()
  await pager.getByRole('button', { name: 'Siguiente' }).click()
  await toggle.press('Enter')
  await expect(formats).toBeHidden()
  await expect(periods).toBeHidden()
  await expect(pager).toBeHidden()
  await expect(recent.getByRole('article')).toHaveCount(0)
  await expect(ranking).toHaveAttribute('open', '')

  await toggle.press('Space')
  await expect(allFormats).toHaveAttribute('aria-pressed', 'true')
  await expect(pager.getByText('Página 2 de 2', { exact: true })).toBeVisible()
  await toggle.click()
  await expect(formats).toBeHidden()
  await page.reload()
  await expect(toggle).toBeVisible()
  await expect(periods).toBeHidden()
  await expect(ranking).toHaveAttribute('open', '')
  await toggle.click()
  await expect(periods).toBeVisible()
})

test('paginates recent videos from the keyboard and resets the page when the period changes', async ({ page }) => {
  await page.setViewportSize({ height: 800, width: 1280 })
  await page.goto('./', { waitUntil: 'domcontentloaded' })
  await expect(page.getByText('Fixture de desarrollo')).toBeVisible()

  await page.getByRole('button', { name: 'Todos', exact: true }).click()
  const periodGroup = page.getByRole('group', {
    name: 'Periodo de publicación de los vídeos recientes'
  })
  const weekButton = periodGroup.getByRole('button', { name: '7 días' })
  await weekButton.focus()
  await page.keyboard.press('Space')
  await expect(weekButton).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('#video-list-status')).toContainText('de los últimos 7 días')

  const monthButton = periodGroup.getByRole('button', { name: '30 días' })
  await monthButton.focus()
  await page.keyboard.press('Enter')
  await expect(monthButton).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('[id^="video-"][tabindex="-1"]')).toHaveCount(10)

  const videos = page.getByRole('region', { name: 'Vídeos recientes' }).getByRole('article')
  const pager = page.getByRole('navigation', { name: 'Paginación de vídeos recientes' })
  const previous = pager.getByRole('button', { name: 'Anterior' })
  const topPager = page.getByRole('navigation', { name: 'Paginación superior de vídeos recientes' })
  const next = topPager.getByRole('button', { name: 'Siguiente' })
  const firstTitle = await videos.first().getByRole('heading').innerText()
  await expect(previous).toBeDisabled()
  await next.focus()
  await page.keyboard.press('Enter')
  await expect(videos).toHaveCount(3)
  await expect(videos.first()).toBeFocused()
  await expect(videos.getByRole('heading', { name: firstTitle, exact: true })).toHaveCount(0)
  await expect(next).toBeDisabled()
  await expect(pager.getByRole('status')).toHaveText('Página 2 de 2')
  await expect(page.locator('#video-list-status')).toHaveText('Mostrando 11–13 de 13 vídeos de los últimos 30 días.')

  await previous.click()
  await expect(topPager.getByText('Página 1 de 2')).toBeVisible()
  await expect(videos.first()).toBeFocused()
  await expect(videos.first().getByRole('heading')).toHaveText(firstTitle)
  await next.click()
  await monthButton.click()
  await expect(pager.getByRole('status')).toHaveText('Página 2 de 2')
  await weekButton.click()
  await expect(pager).toHaveCount(0)
  await expect(topPager).toHaveCount(0)
  await monthButton.click()
  await expect(previous).toBeDisabled()
  await expect(videos).toHaveCount(10)
  await expect(page.locator('#video-list-status')).toHaveText('Mostrando 1–10 de 13 vídeos de los últimos 30 días.')
  await next.click()
  await page.getByRole('button', { name: 'mostrando sin megusta', exact: true }).click()
  await expect(previous).toBeDisabled()
  await expect(page.locator('#video-list-status')).toHaveText('Mostrando 1–10 de 16 vídeos de los últimos 30 días.')
})

test('sorts the full ranking by channel name and restores the ranking order', async ({ page }) => {
  await page.goto('./')
  await expect(page.locator('#ranking-dev-pragmatico')).toBeVisible()
  const sortByName = page.getByRole('button', { name: 'ordenado por ranking', exact: true })
  const sortByRank = page.getByRole('button', { name: 'ordenado por nombre', exact: true })
  await expect(sortByName.locator('svg.lucide-trophy')).toBeVisible()
  await addSecondPageOfChannels(page)

  const headings = page.locator('article[id^="ranking-"] h3')
  const pager = page.getByRole('navigation', { name: 'Paginación superior de canales' })
  const next = pager.getByRole('button', { name: 'Siguiente' })
  await expect(headings).toHaveCount(10)
  const nextBox = await next.boundingBox()
  const sortBox = await sortByName.boundingBox()
  expect(sortBox!.x).toBeGreaterThanOrEqual(nextBox!.x + nextBox!.width)
  expect(sortBox!.y).toBe(nextBox!.y)
  const firstPage = await headings.allTextContents()
  await next.click()
  await expect(headings).toHaveCount(2)
  const rankedNames = [...firstPage, ...await headings.allTextContents()].map((name) => name.trim())
  const alphabetical = rankedNames.toSorted(new Intl.Collator('es', { sensitivity: 'base' }).compare)

  await sortByName.focus()
  await sortByName.press('Space')
  await expect(sortByRank).toBeFocused()
  await page.reload()
  await expect(sortByRank.locator('svg.lucide-arrow-down-a-z')).toBeVisible()
  await expect(sortByRank).toHaveAttribute('aria-pressed', 'true')
  await expect(headings).toHaveText(alphabetical.slice(0, 10))
  await next.click()
  await expect(headings).toHaveText(alphabetical.slice(10))

  const filter = page.getByRole('searchbox', { name: 'Filtrar por nombre del canal' })
  await filter.fill('Canal')
  await expect(headings).toHaveText(alphabetical.filter((name) => name.startsWith('Canal ')))
  await sortByRank.click()
  await expect(filter).toHaveValue('Canal')
  await expect(sortByName).toHaveAttribute('aria-pressed', 'false')
  await filter.fill('')
  await expect(headings).toHaveText(rankedNames.slice(0, 10))
  await page.reload()
  await expect(sortByName).toHaveAttribute('aria-pressed', 'false')
  await expect(headings).toHaveText(rankedNames.slice(0, 10))
})

test('unified ranking keeps inactive channels editable as filters and rules change', async ({ page }) => {
  await page.goto('./')
  await expect(page.locator('#ranking-dev-pragmatico')).toBeVisible()
  const rankingPager = page.getByRole('navigation', { name: 'Paginación de canales' })
  const videoPager = page.getByRole('navigation', { name: 'Paginación de vídeos recientes' })
  await expect(rankingPager).toHaveCount(0)

  await addSecondPageOfChannels(page)
  await page.getByRole('button', { name: 'Todos', exact: true }).click()
  await page.getByRole('button', { name: 'mostrando sin megusta', exact: true }).click()
  const rankedChannels = page.locator('article[id^="ranking-"]')
  const topRankingPager = page.getByRole('navigation', { name: 'Paginación superior de canales' })
  const rankingNext = topRankingPager.getByRole('button', { name: 'Siguiente' })
  await expect(rankedChannels).toHaveCount(10)
  await expect(rankingPager.getByRole('button', { name: 'Anterior' })).toBeDisabled()
  const topChannel = await rankedChannels.first().getByRole('heading').innerText()
  await rankingNext.click()
  await expect(rankedChannels).toHaveCount(2)
  await expect(rankedChannels.first()).toBeFocused()
  await expect(rankedChannels.getByRole('heading', { name: topChannel, exact: true })).toHaveCount(0)
  await expect(rankingNext).toBeDisabled()
  await expect(videoPager.getByRole('status')).toHaveText('Página 1 de 3')
  await videoPager.getByRole('button', { name: 'Siguiente' }).click()
  await page.getByRole('button', { name: '24 h', exact: true }).click()
  await page.getByRole('button', { name: '30 días', exact: true }).click()
  await expect(videoPager.getByRole('status')).toHaveText('Página 1 de 3')
  await expect(rankingPager.getByRole('status')).toHaveText('Página 2 de 2')
  const channel = rankedChannels.last()
  const excludedTitle = await channel.getByRole('heading').innerText()
  await channel.getByRole('button', { name: /Excluir canal/ }).click()
  const excluded = rankedChannels.filter({ has: page.getByRole('heading', { name: excludedTitle, exact: true }) })
  await expect(excluded.getByRole('button', { name: /Volver a incluir canal/ })).toBeVisible()
  await expect(excluded.getByText('0 vídeos', { exact: true })).toBeVisible()
  await excluded.getByRole('button', { name: /Volver a incluir canal/ }).click()
  await expect(rankingPager.getByRole('status')).toHaveText('Página 2 de 2')

  const search = page.getByRole('searchbox', { name: 'Filtrar por nombre del canal' })
  await expect(search).toHaveAttribute('placeholder', 'Filtrar por nombre del canal')
  const searchBox = await search.boundingBox()
  const pagerBox = await topRankingPager.boundingBox()
  expect(searchBox!.x).toBeGreaterThanOrEqual(pagerBox!.x + pagerBox!.width)
  expect(searchBox!.y).toBeLessThan(pagerBox!.y + pagerBox!.height)
  await search.fill('  PRAGMATICO  ')
  await expect(rankedChannels).toHaveCount(1)
  await expect(rankedChannels.getByRole('heading')).toHaveText('Dev Pragmático')
  await expect(search).toBeFocused()
  await expect(topRankingPager).toHaveCount(0)
  await search.fill('ningún canal con este nombre')
  await expect(rankedChannels).toHaveCount(0)
  await expect(page.getByText('Ningún canal coincide con la búsqueda.')).toBeVisible()
  await search.fill('')
  await expect(rankedChannels).toHaveCount(10)
  await expect(rankingPager.getByRole('status')).toHaveText('Página 1 de 2')
  await expect(videoPager.getByRole('status')).toHaveText('Página 1 de 3')

  await search.fill('Pragmático')
  const disclosure = page.locator('#channel-rules')
  await disclosure.locator(':scope > summary').click()
  await page.getByRole('button', { name: `Ver en Canales a ${excludedTitle}`, exact: true }).first().click()
  await expect(disclosure).toHaveAttribute('open', '')
  await expect(search).toHaveValue('')
  await expect(rankingPager.getByRole('status')).toHaveText('Página 2 de 2')
  await expect(excluded).toBeFocused()
  await expect(excluded).toBeInViewport()
  await expect(videoPager.getByRole('status')).toHaveText('Página 1 de 3')
})

test('removes an unsubscribed channel and its recent videos when refreshing', async ({ page }) => {
  await page.goto('./')
  await expect(page.locator('#ranking-dev-pragmatico')).toBeVisible()
  await addSecondPageOfChannels(page)
  const filter = page.getByRole('searchbox', { name: 'Filtrar por nombre del canal' })
  await filter.fill('Canal 11')
  await expect(page.locator('#ranking-test-11')).toBeVisible()
  await page.getByRole('button', { name: 'Todos', exact: true }).click()
  await expect(page.locator('#video-video-11')).toBeVisible()

  // The mock YouTube account no longer has the channels seeded in the previous snapshot.
  await page.getByRole('button', { name: 'Actualizar', exact: true }).click()
  await expect(page.getByText('Ningún canal coincide con la búsqueda.')).toBeVisible()
  await expect(page.locator('#video-video-11')).toHaveCount(0)
  await page.reload()
  await expect(page.locator('#ranking-dev-pragmatico')).toBeVisible()
  await expect(page.locator('#ranking-test-11')).toHaveCount(0)
  await expect(page.getByRole('navigation', { name: 'Paginación superior de canales' })).toHaveCount(0)
})

test('filters unconfigured channels and remembers an explicit choice of all formats', async ({ page }) => {
  await page.goto('./')
  const newChannels = page.getByRole('button', { name: 'Nuevos', exact: true })
  const search = page.getByRole('searchbox', { name: 'Filtrar por nombre del canal' })
  const row = page.locator('#ranking-dev-pragmatico')
  await newChannels.press('Space')
  await expect(newChannels).toHaveAttribute('aria-pressed', 'true')
  await search.fill('Pragmatico')
  await row.getByRole('button', { name: 'Confirmar ver todos los formatos de Dev Pragmático' }).press('Enter')
  await expect(row).toHaveCount(0)
  await expect(newChannels).toBeFocused()

  await page.reload()
  await newChannels.click()
  await expect(row).toHaveCount(0)
  await search.fill('Pragmatico')
  await page.locator('#video-dev-cache-2026').getByRole('button', { name: /Dev Pragmático/ }).click()
  await expect(row).toBeFocused()
  await expect(newChannels).toHaveAttribute('aria-pressed', 'false')
  await expect(search).toHaveValue('Pragmatico')
  await expect(row.getByRole('checkbox', { name: 'Ver todos los formatos de Dev Pragmático' })).toBeChecked()
})

test('opens the channel from recent videos by keyboard and keeps a matching ranking filter', async ({ page }) => {
  await page.goto('./')
  const search = page.getByRole('searchbox', { name: 'Filtrar por nombre del canal' })
  await search.fill('PRAGMATICO')
  const channelLink = page.locator('#video-dev-cache-2026').getByRole('link', { name: /^Dev Pragmático/ })
  await expect(channelLink).toHaveAttribute('href', 'https://www.youtube.com/@dev-pragmatico')
  await expect(channelLink).toHaveAttribute('target', '_blank')
  const button = page.locator('#video-dev-cache-2026').getByRole('button', { name: 'Ver en Canales a Dev Pragmático' })
  await button.focus()
  await button.press('Enter')
  await expect(page.locator('#ranking-dev-pragmatico')).toBeFocused()
  await expect(search).toHaveValue('PRAGMATICO')
})

test('remembers the ranking disclosure and hides or restores videos across both lists', async ({ page }) => {
  await page.goto('./')
  const ranking = page.locator('#channel-rules')
  const formats = page.getByRole('group', { name: 'Formato de vídeos recientes' })
  await expect(formats.getByRole('button', { name: 'Vídeos', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(ranking).toHaveAttribute('open', '')
  await ranking.locator(':scope > summary').click()
  await expect.poll(() => page.evaluate(() => localStorage.getItem('not-enough-time:ranking-open'))).toBe('false')
  await page.reload()
  await expect(ranking).toBeVisible()
  await expect(ranking).not.toHaveAttribute('open', '')
  await formats.getByRole('button', { name: 'Shorts' }).click()
  const row = page.locator('#video-games-prototype')
  const hide = row.getByRole('button', { name: 'No quiero verlo' })
  await expect(hide).toHaveCSS('text-decoration-line', 'underline')
  const youtube = row.getByRole('link', { name: /^Ver en YouTube/ })
  await page.setViewportSize({ width: 1280, height: 800 })
  const desktopDate = (await row.locator('time').boundingBox())!
  const desktopHide = (await hide.boundingBox())!
  expect(desktopHide.x).toBeGreaterThanOrEqual(desktopDate.x + desktopDate.width)
  expect(Math.abs(desktopHide.y + desktopHide.height / 2 - desktopDate.y - desktopDate.height / 2)).toBeLessThan(2)

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 800 })
    const date = (await row.locator('time').boundingBox())!
    const duration = (await row.getByText('1 h 12 min', { exact: true }).boundingBox())!
    const channel = (await row.getByRole('button', { name: /Ver en Canales/ }).boundingBox())!
    const left = (await hide.boundingBox())!
    const right = (await youtube.boundingBox())!
    expect(duration.x).toBeGreaterThanOrEqual(date.x + date.width)
    expect(Math.abs(duration.y + duration.height / 2 - date.y - date.height / 2)).toBeLessThan(2)
    expect(left.y).toBeGreaterThanOrEqual(channel.y + channel.height)
    const podcasts = (await row.getByRole('button', { name: '+ Podcasts', exact: true }).boundingBox())!
    expect(podcasts.x).toBeGreaterThanOrEqual(left.x + left.width)
    expect(right.y).toBeGreaterThanOrEqual(left.y + left.height)
    await expect(youtube.locator('svg')).toBeVisible()
  }
  await hide.press('Enter')
  await expect(row).toHaveCount(0)
  const undo = page.getByRole('button', { name: 'Deshacer' })
  await undo.click()
  await expect(row).toBeVisible()
  await page.clock.install()
  await row.getByRole('button', { name: 'No quiero verlo' }).click()
  await expect(undo).toBeVisible()
  await page.clock.fastForward(10_001)
  await expect(undo).toHaveCount(0)
  await page.getByRole('link', { name: 'Ver mis Shorts' }).click()
  await expect(page.locator('#playing-title')).toHaveText('Tres cenas rápidas con arroz y verduras')
  await page.goto('./')
  await formats.getByRole('button', { name: 'Ocultados' }).click()
  await row.getByRole('button', { name: 'Volver a mostrar' }).click()
  await expect(row).toHaveCount(0)
  await formats.getByRole('button', { name: 'Shorts' }).click()
  await expect(row).toBeVisible()
})

test('the player can exclude and restore a Shorts-only channel with its selection intact', async ({ page }) => {
  await page.goto('./')
  const channel = page.locator('#ranking-indie-games-lab')
  const shorts = channel.getByRole('checkbox', { name: /Ver shorts de/ })
  await shorts.check()
  await page.getByRole('link', { name: 'Ver mis Shorts' }).click()
  await expect(page.locator('#playing-title')).toHaveText('Analizando diez prototipos jugables en una tarde')
  await page.getByRole('button', { name: 'Excluir canal', exact: true }).click()
  await expect(page.locator('#playing-title')).toHaveText('Tres cenas rápidas con arroz y verduras')
  await page.getByRole('link', { name: 'Canales ocultos (1)' }).click()
  await expect(page.getByRole('heading', { name: 'Canales ocultos' })).toBeVisible()
  await expectAccessiblePage(page)
  await page.getByRole('button', { name: 'Volver a incluir canal Indie Games Lab' }).click()
  await expect(page.getByText('No hay canales ocultos en Mis Shorts.')).toBeVisible()
  await page.getByRole('link', { name: 'Volver a Mis Shorts' }).click()
  await expect(page.locator('#playing-title')).toHaveText('Analizando diez prototipos jugables en una tarde')
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.locator('#playing-title')).toHaveText('Tres cenas rápidas con arroz y verduras')
  await page.goto('./')
  await expect(shorts).toBeChecked()
  await expect(channel.getByRole('checkbox', { name: /Ver vídeos de/ })).not.toBeChecked()
  await expect(channel.getByRole('checkbox', { name: /Ver emisiones en directo/ })).not.toBeChecked()
  await expect(channel.getByRole('checkbox', { name: /Ver todos los formatos/ })).not.toBeChecked()
})

test('the ranking and Shorts player edit the same channel preference', async ({ page }) => {
  await page.goto('./')
  const channel = page.locator('#ranking-indie-games-lab')
  const shorts = channel.getByRole('checkbox', { name: 'Ver shorts de Indie Games Lab' })
  await channel.getByRole('checkbox', { name: 'Ver vídeos de Indie Games Lab' }).check()
  await page.getByRole('link', { name: 'Ver mis Shorts' }).click()
  await expect(page.locator('#playing-title')).toHaveText('Tres cenas rápidas con arroz y verduras')
  await page.getByRole('link', { name: 'Canales ocultos (1)' }).click()
  await expect(page.getByRole('heading', { name: 'Canales ocultos' })).toBeVisible()
  await page.getByRole('button', { name: 'Volver a ver Shorts de Indie Games Lab' }).click()
  await page.goto('./')
  await expect(shorts).toBeChecked()
  await page.getByRole('button', { name: 'Shorts', exact: true }).click()
  await expect(page.locator('#video-games-prototype')).toBeVisible()
})

async function addSecondPageOfChannels(page: Page) {
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('not-enough-time')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const tx = db.transaction('youtube-api-snapshots', 'readwrite')
      const store = tx.objectStore('youtube-api-snapshots')
      const get = store.get('mock-youtube-account')
      get.onsuccess = () => {
        const snapshot = get.result
        for (let i = snapshot.subscriptions.length; i < 12; i++) {
          const channelId = `test-${i}`
          snapshot.subscriptions.push({ ...snapshot.subscriptions[0], id: channelId, title: `Canal ${i}` })
          snapshot.videos.push({ ...snapshot.videos[0], id: `video-${i}`, channelId })
          snapshot.channelUpdatedAt[channelId] = snapshot.updatedAt
        }
        store.put(snapshot)
      }
      tx.oncomplete = () => {
        db.close()
        resolve()
      }
      tx.onabort = () => {
        db.close()
        reject(tx.error)
      }
    }
  }))
  await page.reload()
}
