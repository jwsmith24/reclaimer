import { defineConfig, devices } from '@playwright/test';

const { defaultBrowserType: _webkit, ...iPhone } = devices['iPhone 13'];
const url = 'http://localhost:5199';

export default defineConfig({
  testDir: 'e2e',
  // Not .test or .spec, which Vitest would pick up.
  testMatch: '*.e2e.ts',
  outputDir: 'node_modules/.cache/e2e',
  // Half the cores. Each game keeps about two of them busy.
  workers: '50%',
  fullyParallel: true,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: 'list',
  // The full browser rather than Playwright's cut-down one, so that a graphics card is used if there is one.
  use: { baseURL: url, channel: 'chromium' },
  // Every test runs both ways. The phone is Chromium too, so it can't show what only Safari does.
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 720 } } },
    { name: 'mobile', use: { ...iPhone, deviceScaleFactor: 1 } },
  ],
  webServer: { command: 'node_modules/.bin/vite --port 5199 --strictPort --bypass-lock --logLevel error', url },
});
