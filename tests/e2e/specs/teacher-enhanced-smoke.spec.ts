/**
 * Teacher Enhanced verify / handoff vs physical distinction smoke.
 * Requires teacher-web on :3002. Prefer localhost (Next 16 blocks 127.0.0.1 HMR by default).
 * Selectors: main.app-shell; post-hydration buttons/headings (no stable root testid on tip).
 * Enhanced journey blocked until Coordinator-named Teacher tip + E2E_TEACHER_ENHANCED=1.
 */
import { test, expect } from '@playwright/test';

const TEACHER_URL = process.env.E2E_TEACHER_URL ?? 'http://localhost:3002';

async function reachable(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
    return res.status > 0;
  } catch {
    return false;
  }
}

test.describe('Teacher Enhanced smoke', () => {
  test.beforeEach(async () => {
    test.skip(
      !(await reachable(TEACHER_URL)),
      `teacher-web not reachable at ${TEACHER_URL} — not-run until local synthetic apps up / Teacher tip`,
    );
  });

  test('Teacher sign-in shell loads', async ({ page }) => {
    await page.goto(TEACHER_URL, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('main.app-shell')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('Loading…')).toBeHidden({ timeout: 30_000 });
    await expect(
      page.getByRole('button').or(page.getByRole('heading')).first(),
    ).toBeVisible({ timeout: 15_000 });
  });

  test('Enhanced verify vs physical distinction UI', async ({ page }) => {
    test.skip(
      process.env.E2E_TEACHER_ENHANCED !== '1',
      'blocked: Enhanced verify/handoff vs physical UI journey needs Coordinator-named Teacher/RCC tip + E2E_TEACHER_ENHANCED=1',
    );
    await page.goto(TEACHER_URL);
    await expect(page.getByText(/physical/i)).toBeVisible();
  });
});
