/**
 * Parent Today / claim visibility smoke (P2-021 coverage map).
 * Requires parent-web on :3003. Marked blocked/not-run when unreachable
 * (Stream A / integrated tip may still be pending).
 */
import { test, expect } from '@playwright/test';

const PARENT_URL = process.env.E2E_PARENT_URL ?? 'http://localhost:3003';

async function reachable(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
    return res.status > 0;
  } catch {
    return false;
  }
}

test.describe('Parent Today smoke', () => {
  test.beforeEach(async () => {
    test.skip(
      !(await reachable(PARENT_URL)),
      `parent-web not reachable at ${PARENT_URL} — not-run until local synthetic apps up / integrated tip`,
    );
  });

  test('Parent shell loads (parent-today / sign-in)', async ({ page }) => {
    await page.goto(PARENT_URL, { waitUntil: 'domcontentloaded' });
    // Prefer stable data-testid; document fallbacks in evidence.
    const shell = page.getByTestId('parent-today');
    await expect(shell).toBeVisible({ timeout: 30_000 });
    // Claim / Today visibility path starts at sign-in when unsigned.
    const signIn = page.getByTestId('sign-in-panel');
    const children = page.getByTestId('today-children');
    const denied = page.getByTestId('today-denied');
    const offline = page.getByTestId('today-offline');
    await expect(signIn.or(children).or(denied).or(offline)).toBeVisible();
  });
});
