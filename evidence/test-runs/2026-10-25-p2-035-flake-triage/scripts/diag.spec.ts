/**
 * P2-035 flake triage diagnostic (Oct 25, QA-only, not part of the suite; kept as evidence).
 * Reproduces both Oct 16 PGlite failure signatures deterministically, without relying on box load:
 *  D1 parent stale → Revoke soft-disabled (fast-forward the parent clock past STALE_AFTER_MS=45 s)
 *  D2 teacher #qr-token reset by the EnhancedVerifierPanel remount (delay the board snapshot 4 s)
 * and shows the QA-side steps used by the fixed spec clear each one.
 */
import { test, expect, type Page } from '@playwright/test';
import { TEACHER_SELECTORS, waitForTeacherShell, selectSyntheticActor, selectEnhancedSession, openPickupWorkspace } from '../helpers/teacher';

const PARENT_URL = process.env.E2E_PARENT_URL!;
const DELEGATE_URL = process.env.E2E_DELEGATE_URL!;
const JORDAN = '44444444-4444-4444-8444-444444444404';
const SEED_DELEGATION = 'cccc3333-3333-4333-8333-333333333301';
const SEED_TOKEN = 'synth-qr-opaque-jordan-2026-09-17';

function chicagoDate(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

async function signInAvery(parent: Page): Promise<void> {
  await parent.goto(PARENT_URL, { waitUntil: 'domcontentloaded' });
  await expect(parent.getByTestId('parent-today')).toBeVisible({ timeout: 30_000 });
  const signIn = parent.getByTestId('sign-in-panel');
  if (await signIn.isVisible().catch(() => false)) {
    await parent.getByTestId('api-mode-select').selectOption('cloud');
    const actorSelect = parent.getByTestId('actor-select');
    const opts = actorSelect.locator('option');
    for (let i = 0; i < (await opts.count()); i++) {
      if (/Avery/i.test((await opts.nth(i).textContent()) ?? '')) { await actorSelect.selectOption({ index: i }); break; }
    }
    await parent.getByTestId('sign-in-button').click();
  }
  await expect(parent.getByTestId('today-children').or(parent.getByTestId('parent-tabs')).first()).toBeVisible({ timeout: 30_000 });
  const box = parent.getByTestId('school-date');
  await box.evaluate((el, v) => {
    const input = el as HTMLInputElement;
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set?.call(input, v);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, chicagoDate());
  await parent.getByRole('button', { name: /Apply date/i }).click();
  await expect(parent.getByTestId('screen-state-banner')).toHaveCount(0, { timeout: 15_000 });
}

async function createDelegation(parent: Page, name: string): Promise<{ delegationId: string; claimToken: string }> {
  await parent.getByTestId('tab-delegations').click();
  await parent.getByTestId('deleg-student').selectOption(JORDAN);
  await parent.getByTestId('deleg-name').fill(name);
  await parent.getByTestId('deleg-contact').fill('+15555550135');
  const created = parent.waitForResponse((r) => r.url().includes('/v1/delegations') && r.request().method() === 'POST');
  await parent.getByTestId('deleg-create').click();
  const res = await created;
  expect(res.status()).toBe(201);
  const dto = await res.json();
  await expect(parent.getByTestId('deleg-list').locator('.list__item').filter({ hasText: name }).getByTestId('deleg-chip-active')).toBeVisible({ timeout: 15_000 });
  return dto;
}

test.describe('P2-035 triage diagnostics', () => {
  test('D1 parent goes stale after 45 s and soft-disables Revoke until Refresh', async ({ page }) => {
    test.setTimeout(120_000);
    await page.clock.install();
    await signInAvery(page);
    const name = `Pat Diag Stale ${Date.now()}`;
    await createDelegation(page, name);
    const revoke = page.getByTestId('deleg-list').locator('.list__item', { hasText: name }).getByRole('button', { name: 'Revoke' });
    await expect(revoke).toBeEnabled({ timeout: 15_000 });
    await page.clock.fastForward(50_000); // simulate a >45 s teacher setup between sign-in and Revoke
    await expect(page.getByTestId('screen-state-banner')).toHaveAttribute('data-screen-state', 'stale', { timeout: 15_000 });
    await expect(revoke).toBeDisabled();
    // stays disabled: no auto-refresh (this is the Oct 16 run-1 180 s click hang)
    await page.clock.fastForward(60_000);
    await expect(revoke).toBeDisabled();
    // QA fix path: Refresh, then a normal state re-enables Revoke.
    await page.locator('.toolbar').getByRole('button', { name: 'Refresh', exact: true }).click();
    await expect(page.getByTestId('screen-state-banner')).toHaveCount(0, { timeout: 15_000 });
    await expect(revoke).toBeEnabled({ timeout: 15_000 });
  });

  test('D2 teacher token filled before the board lands is replaced by the seeded token', async ({ page, context }) => {
    test.setTimeout(180_000);
    await signInAvery(page);
    const created = await createDelegation(page, `Pat Diag Remount ${Date.now()}`);
    const delegate = await context.newPage();
    const minted = delegate.waitForResponse((r) => r.url().includes('/presentations') && !r.url().includes('/renew') && r.request().method() === 'POST');
    await delegate.goto(`${DELEGATE_URL}/d/${encodeURIComponent(created.claimToken)}`, { waitUntil: 'domcontentloaded' });
    await delegate.getByTestId('approve-access').click({ timeout: 30_000 });
    const opaqueToken = (await (await minted).json()).presentation.opaqueToken as string;
    await delegate.close();

    // Gate the board feeds (snapshot poll, visits list, SSE) so we control exactly when
    // the pickup board lands — what a stalled PGlite API looks like to the browser.
    const openVerifier = async (gated: boolean): Promise<{ p: Page; release: () => void }> => {
      const p = await context.newPage();
      let release: () => void = () => {};
      const gate = new Promise<void>((r) => { release = r; });
      if (gated) {
        for (const pat of ['**/v1/sessions/*/snapshot*', '**/v1/visits*', '**/v1/sessions/*/events*']) {
          await p.route(pat, async (route) => { await gate; await route.continue(); });
        }
      } else {
        release();
      }
      await waitForTeacherShell(p);
      await selectSyntheticActor(p, TEACHER_SELECTORS.actorEnhancedVerifier);
      await openPickupWorkspace(p);
      await selectEnhancedSession(p);
      return { p, release };
    };

    // Old spec order: fill right after selectEnhancedSession, then click Validate.
    const { p: old, release } = await openVerifier(true);
    await expect(old.getByTestId('enhanced-no-visit')).toBeVisible({ timeout: 30_000 }); // board not landed yet
    await old.locator('#qr-token').fill(opaqueToken);
    await expect(old.locator('#qr-token')).toHaveValue(opaqueToken); // operator token is in the field
    await expect(old.getByRole('button', { name: TEACHER_SELECTORS.validateQr })).toBeDisabled(); // !visitId
    const click = old.getByRole('button', { name: TEACHER_SELECTORS.validateQr }).click(); // waits for enable, as the old spec did
    release(); // board lands -> enhancedVisitId set -> panel key changes -> remount
    await click;
    await expect(old.getByText(/valid:\s*true/i)).toBeVisible({ timeout: 15_000 });
    await expect(old.locator('#qr-token')).toHaveValue(SEED_TOKEN); // our token was wiped by the remount
    await expect(old.getByText(new RegExp(`delegationId:\\s*${SEED_DELEGATION}`))).toBeVisible(); // seed validated, not ours
    await expect(old.getByText(new RegExp(`delegationId:\\s*${created.delegationId}`))).toHaveCount(0); // == Oct 16 rerun failure

    // Fixed order: wait for the resolved visit, fill, prove the value, validate.
    const { p: fixed } = await openVerifier(false);
    await expect(fixed.locator('p.muted').filter({ hasText: /^Visit: \S/ }).first()).toBeVisible({ timeout: 30_000 });
    await fixed.locator('#qr-token').fill(opaqueToken);
    await expect(fixed.locator('#qr-token')).toHaveValue(opaqueToken);
    await fixed.getByRole('button', { name: TEACHER_SELECTORS.validateQr }).click();
    await expect(fixed.getByText(/valid:\s*true/i)).toBeVisible({ timeout: 15_000 });
    await expect(fixed.getByText(new RegExp(`delegationId:\\s*${created.delegationId}`))).toBeVisible();
  });
});
