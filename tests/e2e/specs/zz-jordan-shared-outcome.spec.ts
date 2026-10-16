/**
 * TASK-P2-021 required browser journey (synthetic):
 * Parent create delegation → Teacher validate/consume vs physical → Parent+RCC same Jordan outcome.
 *
 * Requires API+parent(:3003)+teacher(:3002)+rcc(:5173). Prefer localhost for Next apps.
 * Gated: E2E_TEACHER_ENHANCED=1 (same flag as Teacher Enhanced readiness).
 * G1 not claimed by this file alone.
 *
 * NOT the Parent → Delegate → Teacher → RCC journey. This spec never opens
 * delegate-web and does not present a no-app QR. P2-028b recorded it as passed
 * and recorded the delegate journey as not-run. Not-run is not a pass.
 * The delegate journey is p2-035-delegate-journey.spec.ts.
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

const PARENT_URL = process.env.E2E_PARENT_URL ?? 'http://localhost:3003';
const RCC_URL = process.env.E2E_RCC_URL ?? 'http://localhost:5173';
// Seeded Enhanced visit / Jordan dismissal (cloud-api seed)
const VISIT_OAK_ENHANCED = 'bbbb2222-2222-4222-8222-222222222211';
const DISMISSAL_JORDAN_ENHANCED = 'bbbb2222-2222-4222-8222-222222222221';

async function setParentSchoolDateToday(parent: import('@playwright/test').Page): Promise<string> {
  // Match cloud-api SEED_SCHOOL_DATE (America/Chicago calendar day)
  const date = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Chicago',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
  const box = parent.getByTestId('school-date');
  await expect(box).toBeVisible({ timeout: 15_000 });
  // type="date" — set value + dispatch input/change so React controlled state updates
  await box.evaluate((el, v) => {
    const input = el as HTMLInputElement;
    const proto = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value');
    proto?.set?.call(input, v);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, date);
  await expect(box).toHaveValue(date);
  await parent.getByRole('button', { name: /Apply date/i }).click();
  // P2-085 selector drift: human date format (test-only fix)
  { const [yy, mm, dd] = date.split('-').map(Number);
    const human = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(Date.UTC(yy, mm - 1, dd)));
    await expect(parent.getByTestId('today-date-tz')).toContainText(new RegExp(`${date}|${human}`), { timeout: 15_000 }); }
  return date;
}

test.describe('Jordan shared outcome journey @gate', () => {
  test.beforeEach(async () => {
    test.skip(
      process.env.E2E_TEACHER_ENHANCED !== '1',
      'blocked: set E2E_TEACHER_ENHANCED=1 with API+parent+teacher+rcc up for full Jordan journey',
    );
    for (const [name, url] of [
      ['teacher-web', TEACHER_URL],
      ['parent-web', PARENT_URL],
      ['rcc', RCC_URL],
    ] as const) {
      test.skip(!(await reachable(url)), `${name} not reachable at ${url}`);
    }
  });

  test('Parent create → Teacher validate/consume/physical → Parent+RCC Jordan outcome', async ({
    page,
    context,
  }) => {
    test.setTimeout(180_000);
    // --- Parent: Avery sign-in + create temporary delegation (claimToken) ---
    const parent = page;
    await parent.goto(PARENT_URL, { waitUntil: 'domcontentloaded' });
    await expect(parent.getByTestId('parent-today')).toBeVisible({ timeout: 30_000 });
    const signIn = parent.getByTestId('sign-in-panel');
    if (await signIn.isVisible().catch(() => false)) {
      await parent.getByTestId('api-mode-select').selectOption('cloud');
      // Prefer Avery / Oak if listed
      const actorSelect = parent.getByTestId('actor-select');
      const opts = actorSelect.locator('option');
      const count = await opts.count();
      for (let i = 0; i < count; i++) {
        const text = await opts.nth(i).textContent();
        if (text && /Avery/i.test(text)) {
          await actorSelect.selectOption({ index: i });
          break;
        }
      }
      await parent.getByTestId('sign-in-button').click();
    }
    await expect(
      parent.getByTestId('today-children').or(parent.getByTestId('parent-tabs')).first(),
    ).toBeVisible({ timeout: 30_000 });
    await setParentSchoolDateToday(parent);
    await parent.getByTestId('tab-delegations').click();
    await expect(parent.getByTestId('delegation-panel')).toBeVisible({ timeout: 15_000 });
    await parent.getByTestId('deleg-create').click();
    // claim link OR list refresh with a newly created row
    await expect(
      parent.getByTestId('deleg-claim-link').or(parent.getByTestId('deleg-list')).first(),
    ).toBeVisible({ timeout: 20_000 });
    // Prefer claimToken path when create succeeded
    if (await parent.getByTestId('deleg-claim-link').count()) {
      await expect(parent.getByTestId('deleg-claim-link')).toBeVisible();
    }

    // --- Teacher: pickup_staff Enhanced — validate → reserve → commit → physical ---
    const teacher = await context.newPage();
    await waitForTeacherShell(teacher);
    await selectSyntheticActor(teacher, TEACHER_SELECTORS.actorPickupStaff);
    await openPickupWorkspace(teacher);
    await selectEnhancedSession(teacher);

    await expect(teacher.getByRole('region', { name: TEACHER_SELECTORS.enhancedPanel })).toBeVisible();
    await teacher.getByRole('button', { name: TEACHER_SELECTORS.validateQr }).click();
    await expect(teacher.getByText(/valid:\s*true/i)).toBeVisible({ timeout: 15_000 });

    await teacher.getByRole('button', { name: /Reserve release/i }).click();
    await expect(teacher.getByText(/Reservation /i)).toBeVisible({ timeout: 15_000 });

    await teacher.getByRole('button', { name: /Commit consumption/i }).click();
    await expect(teacher.getByText(/Consumed releaseCommitId=/i)).toBeVisible({ timeout: 15_000 });
    await expect(teacher.getByText(/physical handoff still separate/i)).toBeVisible();

    // Physical is separate confirm
    const handoffBtn = teacher.getByRole('button', { name: TEACHER_SELECTORS.authorizeHandoff }).first();
    await expect(handoffBtn).toBeVisible({ timeout: 15_000 });
    await handoffBtn.click();
    const dialog = teacher.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: TEACHER_SELECTORS.dialogTitle })).toBeVisible();
    await expect(dialog.getByText(TEACHER_SELECTORS.separateFromConsume)).toBeVisible();
    await dialog.getByRole('button', { name: /Confirm handoff/i }).click();
    await expect(dialog).toBeHidden({ timeout: 20_000 });
    // Jordan should appear under Physical handoff completed
    await expect(teacher.getByText(/Jordan/i).first()).toBeVisible();
    await expect(teacher.getByRole('heading', { name: TEACHER_SELECTORS.physicalCompletedSection })).toBeVisible();

    // --- Parent Today: refresh — Jordan broad/outcome aligned (handed_over / completed) ---
    await parent.getByTestId('tab-today').click();
    await parent.reload({ waitUntil: 'domcontentloaded' });
    // Re-sign-in if session lost on reload
    if (await parent.getByTestId('sign-in-panel').isVisible().catch(() => false)) {
      await parent.getByTestId('api-mode-select').selectOption('cloud');
      await parent.getByTestId('sign-in-button').click();
    }
    await setParentSchoolDateToday(parent);
    await expect(
      parent.getByTestId('today-children').or(parent.getByTestId('child-card')).first(),
    ).toBeVisible({ timeout: 30_000 });
    const jordanCard = parent.locator('[data-testid="child-card"]').filter({ hasText: /Jordan/i });
    await expect(jordanCard.first()).toBeVisible({ timeout: 20_000 });
    await expect(
      jordanCard.getByText(/Completed|Handed over|Physical handoff|handed_over/i).first(),
    ).toBeVisible({ timeout: 30_000 });

    // --- RCC: same visit / dismissal outcome ---
    const rcc = await context.newPage();
    await rcc.goto(RCC_URL, { waitUntil: 'domcontentloaded' });
    await expect(rcc.getByTestId('rcc-live')).toBeVisible({ timeout: 30_000 });
    await expect(rcc.getByTestId('live-header')).toBeVisible();
    // Prefer Enhanced seeded visit card if present; else any outcome for Jordan dismissal
    const visitCard = rcc.getByTestId(`visit-${VISIT_OAK_ENHANCED}`);
    if (await visitCard.isVisible().catch(() => false)) {
      await expect(rcc.getByTestId(`visit-outcomes-${VISIT_OAK_ENHANCED}`)).toBeVisible();
    }
    const outcome = rcc.getByTestId(`outcome-${DISMISSAL_JORDAN_ENHANCED}`);
    // P2-024 label-parity: Ready for pickup / Release authorized / Handed over
    if (await outcome.count()) {
      await expect(outcome).toBeVisible();
      await expect(outcome).toContainText(/Handed over/i);
      await expect(outcome).toHaveAttribute('data-broad-status', /completed/i);
    } else {
      await expect(rcc.getByText(/Handed over/i).first()).toBeVisible({ timeout: 20_000 });
    }
  });
});
