import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:4173'
const liveURL = process.env.RIPPLEOPS_E2E_LIVE_URL
const channel = process.env.RIPPLEOPS_E2E_CHROMIUM_CHANNEL
const viewports = [1440, 1024, 390].map(width => ({
  viewport: { width, height: width === 390 ? 844 : 900 },
  hasTouch: width === 390,
}))

export default defineConfig({
  testDir: './e2e',
  forbidOnly: !!process.env.CI,
  // Concurrent Chromium context teardown exceeded 30s on the Windows validation host.
  workers: process.platform === 'win32' ? 1 : 3,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL,
    browserName: 'chromium',
    channel,
    locale: 'en-GB',
    timezoneId: 'UTC',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  projects: [
    ...viewports.map(use => ({
      name: `chromium-${use.viewport.width}`,
      testMatch: '**/dashboard.e2e.ts',
      use,
    })),
    ...(liveURL ? viewports.map(use => ({
      name: `live-demo-${use.viewport.width}`,
      testMatch: '**/live.e2e.ts',
      use: { ...use, baseURL: liveURL },
    })) : []),
  ],
  webServer: {
    command: 'node ./node_modules/vite/bin/vite.js --host 127.0.0.1 --port 4173',
    url: baseURL,
    reuseExistingServer: false,
  },
})
