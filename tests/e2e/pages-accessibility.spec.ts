import { expect, test } from '@playwright/test'
import {
  blockExternalTestRequests,
  expectAccessiblePage,
  expectMinimumInteractiveTargets,
  expectNoHorizontalOverflow,
  viewports
} from './accessibility-helpers'

// These tests intercept the HTML response to simulate the two OAuth configurations.
test.use({ serviceWorkers: 'block' })

test.beforeEach(async ({ page }) => {
  await blockExternalTestRequests(page)
})

test('missing OAuth configuration is accessible and responsive', async ({ page }) => {
  for (const viewport of viewports) {
    await test.step(viewport.name, async () => {
      await page.setViewportSize(viewport)
      await page.goto('./', { waitUntil: 'domcontentloaded' })

      await expect(page.locator('html')).toHaveAttribute('lang', 'es')
      await expect(page.getByText('Configuración ausente')).toBeVisible()
      await expect(page.getByRole('button', { name: 'Conectar cuenta' })).toBeDisabled()
      await expectAccessiblePage(page)
      await expectMinimumInteractiveTargets(page)
      await expectNoHorizontalOverflow(page)
    })
  }
})

test('disconnected OAuth state is accessible without contacting Google or YouTube', async ({ page }) => {
  const youtubeRequests: string[] = []
  page.on('request', (request) => {
    if (request.url().startsWith('https://www.googleapis.com/youtube/')) {
      youtubeRequests.push(request.url())
    }
  })
  await page.route('**/not-enough-time/', async (route) => {
    const response = await route.fetch()
    const body = (await response.text()).replace(
      'googleClientId:""',
      'googleClientId:"browser-test.apps.googleusercontent.com"'
    )
    await route.fulfill({ response, body })
  })

  for (const viewport of viewports) {
    await test.step(viewport.name, async () => {
      await page.setViewportSize(viewport)
      await page.goto('./', { waitUntil: 'domcontentloaded' })

      await expect(page.getByText('Desconectado', { exact: true })).toBeVisible()
      const connectButton = page.getByRole('button', { name: 'Conectar cuenta' })
      await expect(connectButton).toBeDisabled()
      await page.getByRole('checkbox', {
        name: /He leído y acepto el aviso de privacidad y los términos de uso/
      }).check()
      await expect(connectButton).toBeEnabled()
      await expectAccessiblePage(page)
      await expectMinimumInteractiveTargets(page)
      await expectNoHorizontalOverflow(page)
    })
  }

  expect(youtubeRequests).toEqual([])
})

test('privacy notice is accessible and responsive', async ({ page }) => {
  for (const viewport of viewports) {
    await test.step(viewport.name, async () => {
      await page.setViewportSize(viewport)
      await page.goto('./privacy/', { waitUntil: 'domcontentloaded' })

      await expect(page.locator('html')).toHaveAttribute('lang', 'es')
      await expect(page.getByRole('heading', { level: 1, name: 'Aviso de privacidad' }))
        .toBeVisible()
      await expect(page.getByRole('region', { name: 'Resumen de datos guardados' }))
        .toBeVisible()
      await expectAccessiblePage(page)
      await expectMinimumInteractiveTargets(page)
      await expectNoHorizontalOverflow(page)
    })
  }
})

test('terms are accessible and responsive', async ({ page }) => {
  for (const viewport of viewports) {
    await test.step(viewport.name, async () => {
      await page.setViewportSize(viewport)
      await page.goto('./terms/', { waitUntil: 'domcontentloaded' })

      await expect(page.locator('html')).toHaveAttribute('lang', 'es')
      await expect(page.getByRole('heading', { level: 1, name: 'Términos de uso' }))
        .toBeVisible()
      await expect(page.getByRole('heading', { name: 'Fase personal y de pruebas' }))
        .toBeVisible()
      await expectAccessiblePage(page)
      await expectMinimumInteractiveTargets(page)
      await expectNoHorizontalOverflow(page)
    })
  }
})

test('theme follows the system, persists an override and syncs across tabs', async ({ page, context }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('./')
  await page.getByRole('link', { name: 'Configuración' }).click()
  const theme = page.getByRole('group', { name: 'Tema' })
  const toDark = theme.getByRole('button', { name: 'Oscuro' })
  const toLight = theme.getByRole('button', { name: 'Claro' })
  await expect(page.getByRole('link', { name: 'Cerrar sesión de Cloudflare' })).toHaveCount(0)
  await expectAccessiblePage(page)
  const background = () => page.locator('body').evaluate((body) => getComputedStyle(body).backgroundColor)
  await expect(toLight).toBeVisible()
  const darkBackground = await background()
  await page.emulateMedia({ colorScheme: 'light' })
  await expect.poll(background).not.toBe(darkBackground)
  await toDark.press('Enter')
  await expect.poll(background).toBe(darkBackground)
  await page.reload()
  await expect(toDark).toHaveAttribute('aria-pressed', 'true')
  const other = await context.newPage()
  await other.emulateMedia({ colorScheme: 'light' })
  await other.goto('./privacy/')
  await expect(other.locator('html')).toHaveCSS('color-scheme', 'dark')
  await expectAccessiblePage(other)
  await page.emulateMedia({ colorScheme: 'dark' })
  await toLight.click()
  await expect(other.locator('html')).toHaveCSS('color-scheme', 'light')
  await theme.getByRole('button', { name: 'Sistema' }).click()
  await expect(other.locator('html')).toHaveCSS('color-scheme', 'light dark')
  await other.close()
})
