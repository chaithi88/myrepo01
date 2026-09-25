/**
 * Teacher Enhanced verify / handoff vs physical distinction smoke (TASK-P2-021).
 *
 * Requires teacher-web on :3002 (+ cloud-api with Enhanced seed for full journey).
 * Prefer localhost (Next 16 blocks 127.0.0.1 HMR by default).
 *
 * Selectors (stable roles / copy — see evidence SELECTORS.md):
 *   main.app-shell
 *   button "Oak Enhanced Verifier" | "Oak RCC Operator / Pickup Staff"
 *   role=status "Enhanced Security Mode" (ModeBadge)
 *   region "Enhanced verifier panel"
 *   button "Validate QR (does not consume)"
 *   button "Continue to physical handoff confirm…"
 *   button /Authorize + confirm handoff|Confirm physical handoff/
 *   dialog heading "Confirm physical handoff"
 *   copy "Physical handoff is separate from consume"
 *
 * Default: Enhanced journey skipped unless E2E_TEACHER_ENHANCED=1.
 * Shell smoke still runs when teacher-web is up (no flag).
 * Synthetic only. G1 not claimed.
 */
import { test, expect } from '@playwright/test';
import {
  TEACHER_URL,
  TEACHER_SELECTORS,
  reachable,
  waitForTeacherShell,
  selectSyntheticActor,
  selectEnhancedSession,
  openPickupWorkspace,
} from '../helpers/teacher';

test.describe('Teacher Enhanced smoke', () => {
  test.beforeEach(async () => {
    test.skip(
      !(await reachable(TEACHER_URL)),
      `teacher-web not reachable at ${TEACHER_URL} — not-run until local synthetic apps up`,
    );
  });

  test('Teacher sign-in shell loads', async ({ page }) => {
    await waitForTeacherShell(page);
    await expect(
      page.getByRole('button').or(page.getByRole('heading')).first(),
    ).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('heading', { name: /TeacherView sign-in/i })).toBeVisible();
  });

  test('Enhanced verify vs physical distinction UI', async ({ page }) => {
    test.skip(
      process.env.E2E_TEACHER_ENHANCED !== '1',
      'blocked: set E2E_TEACHER_ENHANCED=1 with teacher-web+API (fresh sqlite seed incl. sessionOakEnhanced); electronic validate/consume distinct from physical handoff',
    );

    // --- Path A: Enhanced verifier — validate tooling, no fake consume/physical merge ---
    await waitForTeacherShell(page);
    await selectSyntheticActor(page, TEACHER_SELECTORS.actorEnhancedVerifier);
    await openPickupWorkspace(page);
    await selectEnhancedSession(page);

    await expect(page.getByRole('status', { name: TEACHER_SELECTORS.modeBadgeEnhanced })).toBeVisible();
    await expect(page.getByRole('region', { name: TEACHER_SELECTORS.enhancedPanel })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByRole('heading', { name: TEACHER_SELECTORS.enhancedHeading })).toBeVisible();

    // Electronic auth path controls
    await expect(page.getByRole('button', { name: TEACHER_SELECTORS.validateQr })).toBeVisible();
    await expect(page.getByRole('list', { name: TEACHER_SELECTORS.chipsList })).toBeVisible();
    await expect(page.getByText(/QR validated/i).first()).toBeVisible();
    await expect(page.getByText(/Physical completed/i).first()).toBeVisible();

    // Copy asserting validate ≠ consume and physical stays separate
    await expect(
      page.getByText(TEACHER_SELECTORS.validateNeqConsume).or(page.getByText(TEACHER_SELECTORS.physicalSeparateConfirm)),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: TEACHER_SELECTORS.continuePhysical })).toBeVisible();
    // Continue-to-physical is disabled until consume — proves separation from validate
    await expect(page.getByRole('button', { name: TEACHER_SELECTORS.continuePhysical })).toBeDisabled();

    // enhanced_verifier: reserve/commit gated (pickup_staff only) — distinct from validate
    await expect(
      page.getByText(/Reserve\/commit require pickup_staff/i),
    ).toBeVisible();

    // Page-level physical section is separate from Enhanced verifier panel
    await expect(page.getByRole('heading', { name: TEACHER_SELECTORS.physicalCompletedSection })).toBeVisible();

    // --- Path B: pickup_staff on Enhanced — open Confirm physical handoff dialog ---
    await page.getByRole('button', { name: /Sign out/i }).click();
    await waitForTeacherShell(page);
    await selectSyntheticActor(page, TEACHER_SELECTORS.actorPickupStaff);
    await openPickupWorkspace(page);
    await selectEnhancedSession(page);

    await expect(page.getByRole('status', { name: TEACHER_SELECTORS.modeBadgeEnhanced })).toBeVisible();
    await expect(page.getByRole('region', { name: TEACHER_SELECTORS.enhancedPanel })).toBeVisible();
    // pickup_staff sees consume controls (distinct from physical confirm)
    await expect(page.getByRole('button', { name: /Reserve release/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Commit consumption/i })).toBeVisible();
    await expect(page.getByRole('button', { name: TEACHER_SELECTORS.validateQr })).toBeVisible();

    // Fresh seed has Jordan ready_for_pickup on Enhanced session — refresh board first
    await page.locator('.panel').filter({ has: page.locator('#sess-p') }).getByRole('button', { name: /^Refresh$/i }).click();
    const handoffBtn = page.getByRole('button', { name: TEACHER_SELECTORS.authorizeHandoff }).first();
    await expect(handoffBtn).toBeVisible({ timeout: 20_000 });
    await handoffBtn.click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible({ timeout: 10_000 });
    await expect(dialog.getByRole('heading', { name: TEACHER_SELECTORS.dialogTitle })).toBeVisible();
    await expect(dialog.locator('strong', { hasText: 'Enhanced Security Mode' })).toBeVisible();
    await expect(dialog.getByText(TEACHER_SELECTORS.separateFromConsume)).toBeVisible();
    await expect(dialog.getByRole('button', { name: /Confirm handoff/i })).toBeVisible();
    await expect(dialog.getByRole('button', { name: /Cancel/i })).toBeVisible();
    // Dismiss without committing — smoke only asserts UI distinction (leave Jordan ready for jordan journey)
    await dialog.getByRole('button', { name: /Cancel/i }).click();
    await expect(dialog).toBeHidden({ timeout: 10_000 });
  });
});
