import { defineConfig } from '@playwright/test';

/**
 * Playwright configuration for desktop renderer E2E tests.
 *
 * Since Electron cannot be driven directly by @playwright/test, we launch
 * a plain Vite dev server for the renderer and test the UI in a standard
 * Chromium browser.  All window.electronAPI calls are mocked via the
 * test fixture in e2e/fixtures/test.ts.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: [['html', { open: 'never' }], ['list']],
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: 'http://127.0.0.1:4175',
    viewport: { width: 1660, height: 860 },
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  webServer: {
    command: './node_modules/.bin/vite --config vite.test.config.ts',
    port: 4175,
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
