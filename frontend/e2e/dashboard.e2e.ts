import type { Page, Response } from '@playwright/test'
import { installApiFixtures } from './api-fixtures'
import { expect, expectPageFitsViewport, test as browserTest } from './browser-test'

const test = browserTest.extend<{ apiFixtures: void }>({
  apiFixtures: [async ({ page }, use) => {
    const unexpectedRequests: string[] = []
    await installApiFixtures(page, unexpectedRequests)
    await use()
    expect(unexpectedRequests, 'Browser requests without a fixture').toEqual([])
  }, { auto: true }],
})

const dashboardPages = [
  { id: 'overview', title: 'Overview', heading: 'Monthly sales trend', table: 'Top products' },
  { id: 'sales', title: 'Sales analytics', heading: 'Daily net revenue', table: 'Product rankings and sales velocity' },
  { id: 'forecast', title: 'Demand forecasting', heading: '28-day forecast', chart: 'Historical and future daily demand chart' },
  { id: 'inventory', title: 'Inventory analysis', heading: 'Replenishment recommendation', table: 'Simulated inventory scenarios' },
  { id: 'models', title: 'Model evaluation', heading: 'Model comparison', table: 'Demand segment summary' },
] as const

function nav(page: Page) {
  return page.getByRole('navigation', { name: 'Dashboard pages' })
}

async function openNavigation(page: Page) {
  const toggle = page.getByRole('button', { name: 'Dashboard navigation' })
  if (await toggle.isVisible()) await toggle.click()
}

function responseFor(response: Response, path: string, query: Record<string, string>) {
  const url = new URL(response.url())
  return url.pathname === path && Object.entries(query).every(([key, value]) => url.searchParams.get(key) === value)
}

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>(done => { resolve = done })
  return { promise, resolve }
}

for (const destination of dashboardPages) {
  test(`renders ${destination.title} through dashboard navigation`, async ({ page }, testInfo) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1, name: 'Overview' })).toBeVisible()
    await openNavigation(page)
    await nav(page).getByRole('link', { name: destination.title, exact: true }).click()
    await expect(page).toHaveURL(new RegExp('#' + destination.id + '$'))
    await expect(page).toHaveTitle(destination.title + ' | RippleOps')
    await expect(page.getByRole('heading', { level: 1, name: destination.title })).toBeVisible()
    await expect(page.getByRole('heading', { name: destination.heading, exact: true })).toBeVisible()
    if ('table' in destination) await expect(page.getByRole('table', { name: destination.table })).toBeVisible()
    if ('chart' in destination) await expect(page.getByRole('img', { name: destination.chart })).toBeVisible()
    await expect(page.getByText('Data connected', { exact: true })).toBeVisible()
    await expect(page.getByRole('main').getByRole('status')).toHaveCount(0)
    await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0)

    const toggle = page.getByRole('button', { name: 'Dashboard navigation' })
    if (await toggle.isVisible()) {
      await expect(toggle).toHaveAttribute('aria-expanded', 'false')
      await toggle.click()
    }
    await expect(nav(page).getByRole('link', { name: destination.title })).toHaveAttribute('aria-current', 'page')
    if (await toggle.isVisible()) await toggle.click()

    await expectPageFitsViewport(page)
    const screenshot = testInfo.outputPath(destination.id + '.png')
    await page.screenshot({ path: screenshot, fullPage: true, animations: 'disabled' })
    await testInfo.attach(destination.id, { path: screenshot, contentType: 'image/png' })
  })
}

test('supports the keyboard skip link and mobile page navigation', async ({ page }) => {
  await page.goto('/')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('main')).toBeFocused()
  await expect(page).toHaveURL(/\/$/)

  const toggle = page.getByRole('button', { name: 'Dashboard navigation' })
  if (await toggle.isVisible()) {
    await toggle.focus()
    await page.keyboard.press('Enter')
    const salesLink = nav(page).getByRole('link', { name: 'Sales analytics' })
    await salesLink.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { level: 1, name: 'Sales analytics' })).toBeVisible()
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await expect(page.getByRole('main')).toBeFocused()
  }
})

test('applies and clears dates across reports and updates sales controls', async ({ page }) => {
  await page.goto('/#overview')
  await expect(page.getByRole('table', { name: 'Top products' })).toBeVisible()
  await page.getByRole('combobox', { name: 'Rank by' }).selectOption('revenue')
  await expect(page.getByRole('table', { name: 'Top products' }).getByRole('rowheader').first()).toContainText('Red travel mug')
  await page.getByRole('link', { name: 'Sales report' }).click()
  await expect(page.getByRole('heading', { name: 'Daily net revenue' })).toBeVisible()

  await page.getByLabel('Start date').fill('2011-11-01')
  await page.getByLabel('End date').fill('2011-11-03')
  await expect(page.getByText('All available dates')).toBeVisible()
  const updatedSeries = ['daily', 'monthly'].map(granularity => page.waitForResponse(response =>
    responseFor(response, '/api/analytics/sales', { start_date: '2011-11-01', end_date: '2011-11-03', granularity })))
  await page.getByRole('button', { name: 'Apply dates' }).click()
  await Promise.all(updatedSeries)
  await expect(page.getByRole('form', { name: 'Sales date range' })).toContainText(/1\s*–\s*3 Nov 2011/)
  await page.getByRole('combobox', { name: 'Chart metric' }).selectOption('gross_units')
  await expect(page.getByRole('heading', { name: 'Monthly gross units sold' })).toBeVisible()

  await openNavigation(page)
  await nav(page).getByRole('link', { name: 'Overview' }).click()
  await expect(page.getByLabel('Start date')).toHaveValue('2011-11-01')
  await page.getByRole('button', { name: 'Clear dates' }).click()
  await expect(page.getByText('All available dates')).toBeVisible()
  await expect(page.getByLabel('End date')).toHaveValue('')
  await expect(page.getByRole('button', { name: 'Clear dates' })).toBeDisabled()
})

test('uses complete months for overview insights and labels the incomplete December history', async ({ page }) => {
  await page.goto('/#overview')
  await expect(page.getByRole('heading', { name: 'Business insights' })).toBeVisible()
  await expect(page.getByText('November 2011 vs October 2011', { exact: false })).toBeVisible()
  await expect(page.getByText('2,500 vs 2,100 orders', { exact: false })).toBeVisible()
  await expect(page.getByText('Units sold in compared periods: 300 higher')).toBeVisible()
  await expect(page.getByText(/December 2011 is incomplete/)).toBeVisible()
})

test('sums weekly sales and lets users inspect peak and negative periods', async ({ page }) => {
  await page.goto('/#sales')
  await page.getByRole('combobox', { name: 'Chart aggregation' }).selectOption('weekly')
  await expect(page.getByRole('heading', { name: 'Weekly net revenue' })).toBeVisible()
  const inspector = page.getByRole('combobox', { name: 'Inspect revenue period' })
  await expect(inspector.getByRole('option', { name: /Highest net revenue.*£2,925,000.00/ })).toHaveCount(1)
  await inspector.selectOption('2011-11-07')
  const chart = page.getByRole('group', { name: 'Weekly net revenue chart' })
  await expect(chart).toContainText('Returned value')
  await expect(chart).toContainText('£50,000.00')
  await chart.focus()
  await chart.press('Home')
  await expect(chart).toContainText('£2,925,000.00')
  await page.getByRole('combobox', { name: 'Chart aggregation' }).selectOption('monthly')
  await expect(page.getByRole('heading', { name: 'Monthly net revenue', exact: true })).toHaveCount(1)
})

test('selects a forecast product and model and inspects updated values', async ({ page }) => {
  await page.goto('/#forecast')
  await expect(page.getByRole('heading', { name: '28-day forecast' })).toBeVisible()
  await page.getByRole('combobox', { name: 'Product', exact: true }).selectOption('R-29')
  const model = page.getByRole('combobox', { name: 'Forecast model' })
  await expect(model).toBeVisible()
  await page.getByText('View forecast values', { exact: true }).click()
  await expect(page.getByRole('cell', { name: '16', exact: true })).toBeVisible()

  const updatedForecast = page.waitForResponse(response => responseFor(response, '/api/forecast/products/R-29', { model: 'AutoETS' }))
  await model.selectOption('AutoETS')
  await updatedForecast
  await expect(page.getByRole('term').filter({ hasText: 'Viewing model' })).toBeVisible()
  const valuesToggle = page.getByText('View forecast values', { exact: true })
  const valuesTable = page.getByRole('table', { name: 'View forecast values' })
  if (!await valuesTable.isVisible()) await valuesToggle.click()
  await expect(valuesTable.getByRole('cell', { name: '31', exact: true })).toBeVisible()
})

test('compares forecasts for the same product and sums its weekly values', async ({ page }) => {
  await page.goto('/#forecast')
  await page.getByRole('combobox', { name: 'Product', exact: true }).selectOption('R-29')
  await page.getByLabel('Forecast view').selectOption('weekly')
  await expect(page.getByRole('img', { name: 'Historical and future weekly demand chart' })).toBeVisible()
  await page.getByText('View forecast values', { exact: true }).click()
  const weeklyValues = page.getByRole('table', { name: 'View forecast values' })
  await expect(weeklyValues.getByRole('rowheader')).toHaveText('2011-12-10 – 2011-12-11')
  await expect(weeklyValues.getByRole('cell', { name: '31', exact: true })).toBeVisible()

  await page.getByLabel('Compare with').selectOption('AutoETS')
  const models = page.getByRole('table', { name: 'Forecast model comparison' })
  await expect(models.getByRole('row', { name: /Naive/ })).toContainText('31')
  await expect(models.getByRole('row', { name: /AutoETS/ })).toContainText('61')
})

test('switches saved evaluation runs and reads product diagnostics', async ({ page }) => {
  await page.goto('/#models')
  await expect(page.getByRole('table', { name: 'Model comparison' })).toContainText('Naive')
  await page.getByRole('combobox', { name: 'Saved run' }).selectOption('2')
  const comparison = page.getByRole('table', { name: 'Model comparison', exact: true })
  await expect(comparison.getByRole('row', { name: /AutoETS/ })).toContainText('97.39%')
  await expect(comparison.getByRole('columnheader', { name: 'WAPE rank' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'How to read model error' })).toBeVisible()
  await expect(page.getByText('97.39% daily WAPE', { exact: true })).toBeVisible()
  const result = page.waitForResponse(response => responseFor(response, '/api/forecast/products/R-29/diagnostics', { run_id: '2' }))
  await page.getByRole('combobox', { name: 'Product', exact: true }).selectOption('R-29')
  await result
  await expect(page.getByRole('table', { name: 'Product metrics' })).toContainText('AutoETS')
  await expect(page.getByRole('button', { name: 'Train model' })).toHaveCount(0)
})

test('recalculates inventory, validates assumptions, and resets defaults', async ({ page }) => {
  await page.goto('/#inventory')
  await expect(page.getByRole('table', { name: 'Simulated inventory scenarios' })).toContainText('Expected demand')
  await expect(page.getByText('£24.00', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Red travel mug' }).click()
  await expect(page.getByRole('combobox', { name: 'Forecast product' })).toHaveValue('R-29')
  await expect(page.getByRole('heading', { name: 'Monthly demand for R-29' })).toBeVisible()
  const stock = page.getByRole('spinbutton', { name: 'Current stock (units)' })
  const leadTime = page.getByRole('spinbutton', { name: 'Supplier lead time (days)' })
  const response = page.waitForResponse(result => {
    const request = result.request()
    return new URL(result.url()).pathname === '/api/inventory/recommendation'
      && request.method() === 'POST' && request.postDataJSON().assumptions.current_stock === 5
  })
  await stock.fill('5')
  expect((await response).request().postDataJSON()).toMatchObject({
    product_id: 'R-29', run_id: 3, assumptions: { current_stock: 5, service_level: .95 },
  })
  await expect(page.getByText('£14.00', { exact: true })).toBeVisible()
  await expect(page.getByText(/12 reorder point − 5 on hand = 7 units/)).toBeVisible()
  await leadTime.fill('29')
  await expect(page.getByRole('status').filter({ hasText: 'Enter values in the allowed ranges' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Replenishment recommendation' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Reset assumptions' }).click()
  await expect(stock).toHaveValue('0')
  await expect(leadTime).toHaveValue('7')
  await expect(page.getByText('£24.00', { exact: true })).toBeVisible()
})

test('explains budget caps and the minimum order in the replenishment calculation', async ({ page }) => {
  await page.goto('/#inventory')
  await expect(page.getByText(/10 rounded lead-time demand \+ 2 safety stock = 12 units/)).toBeVisible()

  const budget = page.getByRole('spinbutton', { name: 'Purchasing budget (GBP)' })
  await budget.fill('10')
  await expect(page.getByText('Budget limited', { exact: true })).toBeVisible()
  await expect(page.getByText('The budget reduces the order from 12 to 5 units.')).toBeVisible()

  await page.getByRole('spinbutton', { name: 'Minimum order quantity (units)' }).fill('8')
  await expect(page.getByText('The budget cannot cover the 8-unit supplier minimum, so the suggested order is zero.')).toBeVisible()
})

test('keeps the simulator loading when returning to inputs with a request pending', async ({ page }) => {
  await page.goto('/#inventory')
  await expect(page.getByText('£24.00', { exact: true })).toBeVisible()

  const release = deferred()
  const requests = { changed: deferred(), returned: deferred() }
  await page.route('**/api/inventory/recommendation', async route => {
    const stock = route.request().postDataJSON().assumptions.current_stock
    const requestStarted = stock === 0 ? requests.returned : requests.changed
    requestStarted.resolve()
    // Leave the changed request pending until the next edit cancels it.
    await release.promise
    await route.fallback()
  })

  try {
    const stock = page.getByRole('spinbutton', { name: 'Current stock (units)' })
    await stock.fill('5')
    await requests.changed.promise
    await expect(page.getByText('Calculating simulated outcomes')).toBeVisible()
    await stock.fill('0')
    await requests.returned.promise
    await expect(page.getByText('Calculating simulated outcomes')).toBeVisible()
    await expect(page.getByText('£24.00', { exact: true })).toHaveCount(0)
  } finally {
    release.resolve()
  }
  await expect(page.getByText('£24.00', { exact: true })).toBeVisible()
})

test('shows a loading status, reports an HTTP error, and recovers on retry', async ({ page, expected503s }) => {
  const firstResponse = deferred()
  let attempts = 0
  await page.route('**/api/forecast/results', async route => {
    if (++attempts > 1) {
      await route.fallback()
      return
    }
    expected503s.add(route.request().url())
    await firstResponse.promise
    await route.fulfill({ status: 503, json: { detail: 'Forecast catalog temporarily unavailable.' } })
  })
  try {
    await page.goto('/#forecast')
    await expect(page.getByRole('status').filter({ hasText: 'Loading forecast catalog' })).toBeVisible()
  } finally {
    firstResponse.resolve()
  }
  const alert = page.getByRole('alert')
  await expect(alert).toContainText('Forecast catalog temporarily unavailable.')
  await alert.getByRole('button', { name: 'Retry' }).click()
  await expect(page.getByRole('heading', { name: '28-day forecast' })).toBeVisible()
  await expect(alert).toHaveCount(0)
  expect(attempts).toBe(2)
})

test('shows empty sales, forecast, inventory and evaluation states', async ({ page }) => {
  await page.route('**/api/forecast/results', route => route.fulfill({ json: { run: null, products: [] } }))
  await page.route('**/api/forecast/models?**', route => route.fulfill({ json: [] }))
  await page.route('**/api/forecast/metrics?**', route => route.fulfill({ json: { run: null, overall: [], windows: [], products: [] } }))
  await page.goto('/#sales')
  await page.getByLabel('Start date').fill('2012-01-01')
  await page.getByRole('button', { name: 'Apply dates' }).click()
  await expect(page.getByText('No sales activity is available for this date range.')).toBeVisible()

  for (const [hash, emptyMessage] of [
    ['forecast', 'No demand forecast is available yet'],
    ['inventory', 'No forecast available for replenishment'],
    ['models', 'No evaluation runs yet.'],
  ]) {
    await page.goto('/#' + hash)
    await expect(page.getByText(emptyMessage, { exact: true })).toBeVisible()
  }
})
