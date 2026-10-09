/**
 * TASK-P2-057 Playwright config (QA-owned). Same settings as playwright.config.ts (system Chrome,
 * channel chrome, DISPLAY :12, workers 1, retries 0) with output in the P2-057 evidence folder.
 * Screenshots are taken on every test end (pass or fail) in addition to the specs' own shots.
 */
import { defineConfig, devices } from '@playwright/test';

const display = process.env.DISPLAY ?? ':12';
const OUT = '../../evidence/test-runs/2026-10-09-p2-057';

export default defineConfig({
  testDir: './specs',
  fullyParallel: false,
  retries: 0,
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 20_000 },
  reporter: [['list'], ['json', { outputFile: `${OUT}/playwright/${process.env.P2057_PW_TAG ?? 'run'}-results.json` }]],
  use: {
    trace: 'retain-on-failure',
    screenshot: 'on',
    video: 'off',
    headless: true,
    launchOptions: { env: { ...process.env, DISPLAY: display } },
  },
  projects: [{ name: 'chrome', use: { ...devices['Desktop Chrome'], channel: 'chrome' } }],
  outputDir: `${OUT}/playwright/${process.env.P2057_PW_TAG ?? 'run'}-output`,
});
