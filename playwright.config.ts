import { defineConfig } from '@playwright/test';

const PORT = 4174;
const CI = Boolean(process.env.CI);

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: CI,
  // One retry in CI only to record a trace; a test that needs it still fails the run.
  retries: CI ? 1 : 0,
  failOnFlakyTests: CI,
  workers: CI ? 2 : undefined,
  timeout: 20_000,
  expect: { timeout: 4_000 },
  reporter: CI ? [['github'], ['list'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: 'reduce',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    // Playwright can't see requests made by a service worker; pwa.spec.ts turns it back on.
    serviceWorkers: 'block',
  },
  projects: [
    { name: 'chromium' },
    // The speech engine in the browser engine of every iPhone (needs `npx playwright install webkit`).
    ...(CI ? [{ name: 'webkit', testMatch: 'audio.spec.ts', grep: /accuracy/, use: { browserName: 'webkit' as const } }] : []),
  ],
  webServer: {
    command: 'npm run speech && vite build && tsx e2e/support/server.ts',
    port: PORT,
    reuseExistingServer: !CI,
    timeout: 240_000, // the first run downloads the speech model
  },
});
