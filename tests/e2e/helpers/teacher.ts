/**
 * Teacher-web E2E helpers (TASK-P2-021). Synthetic / local demo only.
 * Prefer http://localhost:3002 (Next 16 blocks 127.0.0.1 HMR by default).
 */
import { expect, type Page } from '@playwright/test';

export const TEACHER_URL = process.env.E2E_TEACHER_URL ?? 'http://localhost:3002';

/** Stable copy / role selectors for Enhanced vs physical distinction (evidence). */
export const TEACHER_SELECTORS = {
  appShell: 'main.app-shell',
  actorEnhancedVerifier: /Oak Enhanced Verifier/i,
  actorPickupStaff: /Oak RCC Operator \/ Pickup Staff/i,
  modeBadgeEnhanced: /Enhanced Security Mode/i,
  enhancedPanel: /Enhanced verifier panel/i,
  enhancedHeading: /Enhanced verifier/i,
  validateQr: /Validate QR \(does not consume\)/i,
  continuePhysical: /Continue to physical handoff confirm/i,
  authorizeHandoff: /Authorize \+ confirm handoff|Confirm physical handoff/i,
  dialogTitle: /Confirm physical handoff/i,
  separateFromConsume: /Physical handoff is separate from consume/i,
  validateNeqConsume: /Validate QR ≠ consume|Validate QR != consume/i,
  physicalSeparateConfirm: /Physical handoff remains a separate confirm/i,
  chipsList: /Enhanced verification chips/i,
  physicalCompletedSection: /Physical handoff completed/i,
  sessionSelectPickup: '#sess-p',
  sessionSelectHome: '#session-pick',
} as const;

export async function reachable(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
    return res.status > 0;
  } catch {
    return false;
  }
}

export async function waitForTeacherShell(page: Page): Promise<void> {
  await page.goto(TEACHER_URL, { waitUntil: 'domcontentloaded' });
  await expect(page.locator(TEACHER_SELECTORS.appShell)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Loading…')).toBeHidden({ timeout: 30_000 });
}

/** Click a synthetic actor on the sign-in page. */
export async function selectSyntheticActor(page: Page, label: RegExp): Promise<void> {
  const btn = page.getByRole('button', { name: label });
  await expect(btn).toBeVisible({ timeout: 15_000 });
  await btn.click();
  // Post-sign-in: home "Signed in as…" OR auto-redirect to a workspace (pickup/classroom).
  // Use .first() — pickup page can show several matching headings + #sess-p together.
  await expect(
    page
      .getByText(/Signed in as/i)
      .or(page.getByRole('heading', { name: /Pickup staff|Enhanced verifier|Classroom/i }))
      .or(page.locator(TEACHER_SELECTORS.sessionSelectPickup))
      .first(),
  ).toBeVisible({ timeout: 30_000 });
}

/** Select the Enhanced Security session when present (home or pickup session select). */
export async function selectEnhancedSession(page: Page): Promise<void> {
  const pickup = page.locator(TEACHER_SELECTORS.sessionSelectPickup);
  const home = page.locator(TEACHER_SELECTORS.sessionSelectHome);
  const select = (await pickup.count()) > 0 ? pickup : home;
  await expect(select).toBeVisible({ timeout: 15_000 });
  const enhancedOpt = select.locator('option').filter({ hasText: /ENHANCED_SECURITY/i });
  const n = await enhancedOpt.count();
  if (n === 0) {
    throw new Error(
      'No ENHANCED_SECURITY session in dropdown — seed cloud-api (sessionOakEnhanced) before E2E_TEACHER_ENHANCED=1',
    );
  }
  const value = await enhancedOpt.first().getAttribute('value');
  if (!value) throw new Error('Enhanced session option missing value');
  const current = await select.inputValue();
  if (current !== value) {
    await select.selectOption(value);
  }
  await expect(page.getByRole('status', { name: TEACHER_SELECTORS.modeBadgeEnhanced })).toBeVisible({
    timeout: 15_000,
  });
}

/**
 * Land on pickup workspace after actor select.
 * Prefer waiting for auto-redirect (enhanced_verifier / pickup_staff-only), then
 * direct goto — avoids racing the home "Open pickup workspace" button during client nav.
 */
export async function openPickupWorkspace(page: Page): Promise<void> {
  const pickupUrl = `${TEACHER_URL.replace(/\/$/, '')}/pickup`;
  try {
    await page.waitForURL(/\/pickup/, { timeout: 5_000 });
  } catch {
    // Still on home (or elsewhere) — navigate explicitly; session is client-stored.
    await page.goto(pickupUrl, { waitUntil: 'domcontentloaded' });
  }
  await expect(page.locator(TEACHER_SELECTORS.appShell)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Loading…')).toBeHidden({ timeout: 30_000 });
  await expect(page.locator(TEACHER_SELECTORS.sessionSelectPickup)).toBeVisible({ timeout: 15_000 });
}
