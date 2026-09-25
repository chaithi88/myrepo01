/**
 * @harness — proves Playwright + system Chrome launch on DISPLAY=:12.
 * Always runnable without product apps. Not a G1 / integrated gate claim.
 */
import { test, expect } from '@playwright/test';

test.describe('Playwright Chrome wiring @harness', () => {
  test('launches Chrome and renders QA harness fixture @harness', async ({ page }) => {
    await page.setContent(`<!DOCTYPE html>
<html lang="en">
  <body>
    <main data-testid="qa-harness-ok">
      <h1>RideGuard QA Playwright harness</h1>
      <p>Synthetic local wiring probe — not a product gate.</p>
    </main>
  </body>
</html>`);
    await expect(page.getByTestId('qa-harness-ok')).toBeVisible();
    await expect(page.getByRole('heading', { name: /Playwright harness/i })).toBeVisible();
  });
});
