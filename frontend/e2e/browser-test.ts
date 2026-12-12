import { expect, test as base, type Page } from '@playwright/test'

export const test = base.extend<{ expected503s: Set<string>; monitorBrowser: void }>({
  expected503s: async ({}, use) => {
    await use(new Set())
  },
  monitorBrowser: [async ({ page, expected503s }, use) => {
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => {
      if (message.type() !== 'error') return
      const url = message.location().url
      if (expected503s.has(url) && /^Failed to load resource: .*\b503\b/.test(message.text())) return
      errors.push(url ? `${url}: ${message.text()}` : message.text())
    })
    await use()
    expect(errors, 'Uncaught exceptions and unexpected console errors').toEqual([])
  }, { auto: true }],
})

export async function expectPageFitsViewport(page: Page) {
  const { viewportWidth, scrollWidth } = await page.evaluate(() => {
    const root = document.documentElement
    return { viewportWidth: root.clientWidth, scrollWidth: root.scrollWidth }
  })
  expect(scrollWidth, `Document scroll width at viewport ${viewportWidth}px`).toBeLessThanOrEqual(viewportWidth)
}

export { expect }
