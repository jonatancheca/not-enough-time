import { expect, test } from '@playwright/test'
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

test('dashboard fixture is accessible and responsive without real YouTube requests', async ({ page }) => {
  const youtubeRequests: string[] = []
  page.on('request', (request) => {
    if (request.url().startsWith('https://www.googleapis.com/youtube/')) {
      youtubeRequests.push(request.url())
    }
  })

  for (const viewport of viewports) {
    await test.step(viewport.name, async () => {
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
        name: /Ver Arquitectura limpia en un proyecto Nuxt real de Dev Pragmático en YouTube \(se abre en una pestaña nueva\)/
      })).toBeVisible()

      await expectAccessiblePage(page)
      await expectMinimumInteractiveTargets(page)
      await expectNoHorizontalOverflow(page)
    })
  }

  expect(youtubeRequests).toEqual([])
})

test('channel rules recalculate the pending estimate and cached likes survive reload', async ({ page }) => {
  await page.goto('./')
  const channel = page.locator('#channel-dev-pragmatico')
  const disclosure = channel.locator('summary')
  await expect(disclosure).toContainText('38 min (total parcial)')
  await disclosure.click()
  await expect(channel.getByRole('link', { name: 'Tests que detectan regresiones de verdad' })).toBeVisible()
  await expect(channel.getByText('Sin referencia', { exact: true })).toHaveCount(2)
  await channel.getByRole('checkbox', { name: /Excluir vídeos cortos/ }).check()
  await channel.getByRole('checkbox', { name: /Excluir emisiones en directo/ }).check()
  await expect(disclosure).not.toContainText('parcial')
  await page.reload()
  await expect(disclosure).toContainText('38 min')
  await expect(disclosure).not.toContainText('parcial')
  await channel.getByRole('checkbox', { name: /Excluir vídeos largos/ }).check()
  await expect(disclosure).toHaveCount(0)
})

test('vertical queue resumes the same second, votes independently and advances on end', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 })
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
      }
      getVideoUrl() { return 'https://www.youtube.com/watch?v=' + this.videoId }
      loadVideoById({ videoId }) { this.videoId = videoId }
      cueVideoById({ videoId }) { this.videoId = videoId }
      getCurrentTime() { return 17 }
      destroy() { window.removeEventListener('fixture-player-state', this.listener) }
    } }; window.onYouTubeIframeAPIReady()`
  }))
  await page.goto('./')
  await page.getByRole('link', { name: 'Ver mis verticales' }).click()
  const title = page.locator('#playing-title')
  await expect(title).toHaveText('Analizando diez prototipos jugables en una tarde')
  await expectNoHorizontalOverflow(page)
  await page.getByRole('button', { name: 'Me gusta en YouTube' }).click()
  await expect(page.getByRole('button', { name: 'Te gusta en YouTube' })).toBeDisabled()
  await expect(title).toHaveText('Analizando diez prototipos jugables en una tarde')
  const playerState = (code: number) => page.evaluate((detail) => {
    window.dispatchEvent(new CustomEvent('fixture-player-state', { detail }))
  }, code)
  await playerState(1)
  await playerState(2)
  await page.reload()
  await expect(page.locator('iframe[title^="Reproductor"]')).toHaveAttribute('src', /start=17/)
  await expect(page.getByRole('button', { name: 'Te gusta en YouTube' })).toBeDisabled()
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(title).toHaveText('Tres cenas rápidas con arroz y verduras')
  await page.getByRole('button', { name: 'Anterior' }).click()
  await expect(title).toHaveText('Analizando diez prototipos jugables en una tarde')
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(title).toHaveText('Tres cenas rápidas con arroz y verduras')
  await playerState(0)
  await expect(title).toHaveText('Por qué el océano cambia el clima de una ciudad')
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.getByText('Estás al día.', { exact: false })).toBeVisible()
  await page.reload()
  await expect(page.getByText('Estás al día.', { exact: false })).toBeVisible()
})

test('paginates recent videos from the keyboard and resets the page when the period changes', async ({ page }) => {
  await page.setViewportSize({ height: 800, width: 1280 })
  await page.goto('./', { waitUntil: 'domcontentloaded' })
  await expect(page.getByText('Fixture de desarrollo')).toBeVisible()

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
  const next = pager.getByRole('button', { name: 'Siguiente' })
  const firstTitle = await videos.first().getByRole('heading').innerText()
  await expect(previous).toBeDisabled()
  await next.focus()
  await page.keyboard.press('Enter')
  await expect(videos).toHaveCount(6)
  await expect(videos.first()).toBeFocused()
  await expect(videos.getByRole('heading', { name: firstTitle, exact: true })).toHaveCount(0)
  await expect(next).toBeDisabled()
  await expect(pager.getByRole('status')).toHaveText('Página 2 de 2')
  await expect(page.locator('#video-list-status')).toHaveText('Mostrando 11–16 de 16 vídeos de los últimos 30 días.')

  await previous.click()
  await expect(videos.first()).toBeFocused()
  await expect(videos.first().getByRole('heading')).toHaveText(firstTitle)
  await next.click()
  await monthButton.click()
  await expect(pager.getByRole('status')).toHaveText('Página 2 de 2')
  await weekButton.click()
  await expect(pager).toHaveCount(0)
  await monthButton.click()
  await expect(previous).toBeDisabled()
  await expect(videos).toHaveCount(10)
  await expect(page.locator('#video-list-status')).toHaveText('Mostrando 1–10 de 16 vídeos de los últimos 30 días.')
})

test('ranking, subscriptions and recent videos paginate independently as filters and rules change', async ({ page }) => {
  await page.goto('./')
  await expect(page.locator('#channel-dev-pragmatico')).toBeVisible()
  const pager = page.getByRole('navigation', { name: 'Paginación de canales' })
  const rankingPager = page.getByRole('navigation', { name: 'Paginación del ranking por canal' })
  const videoPager = page.getByRole('navigation', { name: 'Paginación de vídeos recientes' })
  await expect(pager).toHaveCount(0)
  await expect(rankingPager).toHaveCount(0)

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
  const channels = page.locator('article[id^="channel-"]')
  const previous = pager.getByRole('button', { name: 'Anterior' })
  const next = pager.getByRole('button', { name: 'Siguiente' })
  const rankedChannels = page.locator('article[id^="ranking-"]')
  const rankingNext = rankingPager.getByRole('button', { name: 'Siguiente' })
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
  await expect(channels).toHaveCount(10)
  await expect(previous).toBeDisabled()
  await next.focus()
  await page.keyboard.press('Enter')
  await expect(channels).toHaveCount(2)
  await expect(channels.first()).toBeFocused()
  await expect(next).toBeDisabled()
  await channels.first().getByRole('checkbox').first().check()
  await expect(pager.getByRole('status')).toHaveText('Página 2 de 2')
  await previous.click()
  await expect(channels).toHaveCount(10)
  await expect(pager.getByRole('status')).toHaveText('Página 1 de 2')
  await next.click()
  await expect(channels.first().getByRole('checkbox').first()).toBeChecked()
  await expect(rankedChannels).toHaveCount(1)
  await channels.last().getByRole('checkbox').first().check()
  await expect(rankingPager).toHaveCount(0)
  await expect(rankedChannels).toHaveCount(10)
  await expect(pager.getByRole('status')).toHaveText('Página 2 de 2')
})
