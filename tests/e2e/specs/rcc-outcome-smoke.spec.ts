/**
 * RCC outcome visibility smoke. Requires RCC vite ~:5173.
 * Selectors: data-testid=rcc-live, live-header, signal-panel
 */
import { test, expect } from '@playwright/test';

const RCC_URL = process.env.E2E_RCC_URL ?? 'http://localhost:5173';

async function reachable(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
    return res.status > 0;
  } catch {
    return false;
  }
}

test.describe('RCC outcome visibility smoke', () => {
  test.beforeEach(async () => {
    test.skip(
      !(await reachable(RCC_URL)),
      `RCC not reachable at ${RCC_URL} — not-run until local vite up / integrated tip`,
    );
  });

  test('RCC live shell loads (rcc-live)', async ({ page }) => {
    await page.goto(RCC_URL, { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('rcc-live')).toBeVisible({ timeout: 30_000 });
    // Both live-header and signal-panel exist; assert each (avoid strict-mode .or() ambiguity).
    await expect(page.getByTestId('live-header')).toBeVisible();
    await expect(page.getByTestId('signal-panel')).toBeVisible();
  });
});
