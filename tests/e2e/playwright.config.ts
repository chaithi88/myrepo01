/**
 * TASK-P2-021 — QA Playwright E2E harness (owned under tests/e2e).
 * Uses system Chrome (channel: chrome) on DISPLAY=:12.
 * Synthetic / local demo only. G1 not claimed.
 */
import { defineConfig, devices } from '@playwright/test';

const display = process.env.DISPLAY ?? ':12';

export default defineConfig({
  testDir: './specs',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: [['list'], ['json', { outputFile: '../../evidence/test-runs/2026-09-25-p2-021-playwright-auth/playwright-results.json' }]],
  use: {
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'off',
    headless: true,
    launchOptions: {
      env: { ...process.env, DISPLAY: display },
    },
  },
  projects: [
    {
      name: 'chrome',
      use: {
        ...devices['Desktop Chrome'],
        channel: 'chrome',
      },
    },
  ],
  outputDir: '../../evidence/test-runs/2026-09-25-p2-021-playwright-auth/playwright-test-output',
});
