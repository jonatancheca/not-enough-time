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
  const channel = page.locator('#ranking-dev-pragmatico')
  const disclosure = channel.locator('summary')
  await expect(disclosure).toContainText('38 min (total parcial)')
  await disclosure.click()
  await expect(channel.getByRole('link', { name: 'Tests que detectan regresiones de verdad' })).toBeVisible()
  await expect(channel.getByText('Sin referencia', { exact: true })).toHaveCount(2)
  const all = channel.getByRole('checkbox', { name: /Ver todos los formatos/ })
  const videos = channel.getByRole('checkbox', { name: /Ver vídeos de/ })
  await expect(all).toBeChecked()
  await videos.check()
  await expect(all).not.toBeChecked()
  await expect(disclosure).not.toContainText('parcial')
  await page.reload()
  await expect(disclosure).toContainText('38 min')
  await expect(disclosure).not.toContainText('parcial')
  await videos.uncheck()
  await expect(all).toBeChecked()
  await expect(disclosure).toContainText('parcial')
  await channel.getByRole('checkbox', { name: /Ver shorts de/ }).check()
  await all.check()
  await expect(videos).not.toBeChecked()
  await expect(channel.getByRole('checkbox', { name: /Ver shorts de/ })).not.toBeChecked()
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
        frame.dataset.fixtureReady = 'true'
      }
      getVideoUrl() { return 'https://www.youtube.com/watch?v=' + this.videoId }
      loadVideoById({ videoId }) { this.videoId = videoId }
      cueVideoById({ videoId }) { this.videoId = videoId }
      getCurrentTime() { return 17 }
      destroy() { window.removeEventListener('fixture-player-state', this.listener) }
    } }; window.onYouTubeIframeAPIReady()`
  }))
  await page.goto('./')
  await page.getByRole('link', { name: 'Ver mis Shorts' }).click()
  const title = page.locator('#playing-title')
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
  await page.getByRole('button', { name: 'Me gusta en YouTube' }).click()
  await expect(page.getByRole('button', { name: 'Te gusta en YouTube' })).toBeDisabled()
  await expect(title).toHaveText('Analizando diez prototipos jugables en una tarde')
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(title).toHaveText('Tres cenas rápidas con arroz y verduras')
  await page.getByRole('button', { name: 'Anterior' }).click()
  await expect(title).toHaveText('Analizando diez prototipos jugables en una tarde')
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(title).toHaveText('Tres cenas rápidas con arroz y verduras')
  await page.reload()
  await expect(title).toHaveText('Tres cenas rápidas con arroz y verduras')
  await expect(page.locator('iframe[data-fixture-ready]')).toBeVisible()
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
  await expect(videos).toHaveCount(6)
  await expect(videos.first()).toBeFocused()
  await expect(videos.getByRole('heading', { name: firstTitle, exact: true })).toHaveCount(0)
  await expect(next).toBeDisabled()
  await expect(pager.getByRole('status')).toHaveText('Página 2 de 2')
  await expect(page.locator('#video-list-status')).toHaveText('Mostrando 11–16 de 16 vídeos de los últimos 30 días.')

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
  await expect(page.locator('#video-list-status')).toHaveText('Mostrando 1–10 de 16 vídeos de los últimos 30 días.')
})

test('unified ranking keeps inactive channels editable as filters and rules change', async ({ page }) => {
  await page.goto('./')
  await expect(page.locator('#ranking-dev-pragmatico')).toBeVisible()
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
  await page.getByRole('button', { name: 'Todos', exact: true }).click()
  const rankedChannels = page.locator('article[id^="ranking-"]')
  const topRankingPager = page.getByRole('navigation', { name: 'Paginación superior del ranking por canal' })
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
})

test('remembers the ranking disclosure and hides or restores videos across both lists', async ({ page }) => {
  await page.goto('./')
  const ranking = page.locator('#channel-rules')
  const formats = page.getByRole('group', { name: 'Formato de vídeos recientes' })
  await expect(formats.getByRole('button', { name: 'Vídeos', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(ranking).toHaveAttribute('open', '')
  await ranking.locator(':scope > summary').click()
  await page.reload()
  await expect(ranking).toBeVisible()
  await expect(ranking).not.toHaveAttribute('open', '')
  await formats.getByRole('button', { name: 'Shorts' }).click()
  const row = page.locator('#video-games-prototype')
  await row.getByRole('button', { name: 'No quiero verlo' }).click()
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
  await page.getByText('Canales ocultos (1)').click()
  await page.getByRole('button', { name: 'Volver a incluir canal Indie Games Lab' }).click()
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
  await page.getByText('Canales ocultos (1)').click()
  await page.getByRole('button', { name: 'Volver a ver Shorts de Indie Games Lab' }).click()
  await page.goto('./')
  await expect(shorts).toBeChecked()
  await page.getByRole('button', { name: 'Shorts', exact: true }).click()
  await expect(page.locator('#video-games-prototype')).toBeVisible()
})
