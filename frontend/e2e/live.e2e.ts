import { expect, expectPageFitsViewport, test } from './browser-test'

test('renders the prepared read-only demo through the real API', async ({ page, request }, testInfo) => {
  test.setTimeout(90_000)
  async function capture(name: string) {
    await expect(page.getByRole('main').getByRole('status')).toHaveCount(0, { timeout: 16_000 })
    await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0)
    await expectPageFitsViewport(page)
    const screenshot = testInfo.outputPath(name + '.png')
    await page.screenshot({ path: screenshot, fullPage: true, animations: 'disabled' })
    await testInfo.attach(name, { path: screenshot, contentType: 'image/png' })
  }
  const readiness = await request.get('/api/ready')
  expect(readiness.ok(), 'Prepared demo API readiness').toBe(true)
  const capabilities = await request.get('/api/capabilities')
  expect(await capabilities.json()).toMatchObject({ mode: 'demo', administrative_actions: false })
  await page.goto('/')
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', '/favicon.svg')
  expect((await request.get('/favicon.svg')).ok(), 'Browser-tab icon is served').toBe(true)
  await expect(page.getByText('Data connected', { exact: true })).toBeVisible()
  await expect(page.getByRole('table', { name: 'Top products' })).toBeVisible()
  await capture('overview')

  const nav = page.getByRole('navigation', { name: 'Dashboard pages' })
  const toggle = page.getByRole('button', { name: 'Dashboard navigation' })
  for (const [id, pageName, content] of [
    ['sales', 'Sales analytics', 'Daily net revenue'],
    ['forecast', 'Demand forecasting', '28-day forecast'],
    ['inventory', 'Inventory analysis', 'Replenishment recommendation'],
    ['models', 'Model evaluation', 'Model comparison'],
  ]) {
    if (await toggle.isVisible()) await toggle.click()
    await nav.getByRole('link', { name: pageName }).click()
    await expect(page.getByRole('heading', { level: 1, name: pageName })).toBeVisible()
    await expect(page.getByRole('heading', { name: content, exact: true })).toBeVisible({ timeout: 15_000 })
    if (id === 'models') {
      const windows = page.getByRole('region', { name: 'Evaluation windows results' })
      await expect(windows).toHaveCSS('max-height', 'none')
    }
    await capture(id)
  }
})
