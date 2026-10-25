/**
 * TASK-P2-035 — complete synthetic browser journey (ONE school, ONE child,
 * ONE dismissal session). Not the P2-028b Jordan spec.
 *
 * P2-028b `zz-jordan-shared-outcome.spec.ts` is Parent → Teacher validate/consume/physical
 * on the seeded Jordan opaque token → Parent + RCC. It never opens delegate-web.
 * This file is the missing Parent → Delegate (no-app QR) → Teacher verify →
 * staff physical handoff → Parent + RCC path, plus revoked / expired / duplicate
 * consumption rejection. Electronic consume stays distinct from physical handoff.
 *
 * Synthetic only. AUTH_MODE=signed-synthetic. G1 not claimed.
 */
import { test, expect, type Page } from '@playwright/test';
import {
  TEACHER_URL,
  TEACHER_SELECTORS,
  reachable,
  waitForTeacherShell,
  selectSyntheticActor,
  selectEnhancedSession,
  openPickupWorkspace,
} from '../helpers/teacher';

const PARENT_URL = process.env.E2E_PARENT_URL ?? 'http://localhost:3046';
const RCC_URL = process.env.E2E_RCC_URL ?? 'http://127.0.0.1:5195';
const DELEGATE_URL = process.env.E2E_DELEGATE_URL ?? 'http://localhost:3047';
const API_URL = process.env.E2E_API_URL ?? 'http://127.0.0.1:4090';

const SCHOOL_OAK = '22222222-2222-4222-8222-222222222201';
const AVERY = '33333333-3333-4333-8333-333333333306';
const PICKUP_STAFF = '33333333-3333-4333-8333-333333333301';
const JORDAN = '44444444-4444-4444-8444-444444444404';
const SESSION_ENHANCED = 'bbbb2222-2222-4222-8222-222222222201';
const DISMISSAL_JORDAN = 'bbbb2222-2222-4222-8222-222222222221';
const SEED_DELEGATION = 'cccc3333-3333-4333-8333-333333333301';

type DelegationDto = {
  delegationId: string;
  studentId: string;
  state: string;
  consumptionReleaseCommitId: string | null;
  claimToken?: string;
  windowEnd?: string;
  delegateName?: string;
};

async function mintBearer(actorId: string): Promise<string> {
  const mod = await import('@rideguard/api-client');
  return mod.mintSyntheticToken(actorId);
}

async function apiGet(path: string, actorId: string): Promise<{ status: number; body: any }> {
  const res = await fetch(`${API_URL}${path}`, {
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${await mintBearer(actorId)}`,
      'X-School-Id': SCHOOL_OAK,
    },
  });
  const text = await res.text();
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { raw: text };
  }
  return { status: res.status, body };
}

async function delegationState(id: string): Promise<DelegationDto> {
  const { status, body } = await apiGet(`/v1/delegations/${id}`, AVERY);
  expect(status, JSON.stringify(body)).toBe(200);
  return body as DelegationDto;
}

async function jordanDismissalRow(): Promise<{ state: string; releaseCommitId: string | null }> {
  const { status, body } = await apiGet(`/v1/dismissals?sessionId=${SESSION_ENHANCED}`, PICKUP_STAFF);
  expect(status, JSON.stringify(body)).toBe(200);
  const row = (body.dismissals as Array<{ dismissalId: string; state: string; releaseCommitId?: string | null }>).find(
    (d) => d.dismissalId === DISMISSAL_JORDAN,
  );
  expect(row, 'Jordan enhanced dismissal missing').toBeTruthy();
  return { state: row!.state, releaseCommitId: row!.releaseCommitId ?? null };
}

async function jordanDismissalState(): Promise<string> {
  const { status, body } = await apiGet(
    `/v1/dismissals?sessionId=${SESSION_ENHANCED}`,
    PICKUP_STAFF,
  );
  expect(status, JSON.stringify(body)).toBe(200);
  const row = (body.dismissals as Array<{ dismissalId: string; state: string }>).find(
    (d) => d.dismissalId === DISMISSAL_JORDAN,
  );
  expect(row, 'Jordan enhanced dismissal missing').toBeTruthy();
  return row!.state;
}

async function parentJordanToday(): Promise<{ dismissalState: string | null; broadStatus: string | null }> {
  const date = chicagoDate();
  const { status, body } = await apiGet(`/v1/parent/today?schoolDate=${date}`, AVERY);
  expect(status, JSON.stringify(body)).toBe(200);
  const child = (body.children as Array<{ studentId: string; dismissalState: string | null; broadStatus: string | null }>).find(
    (c) => c.studentId === JORDAN,
  );
  expect(child, 'Jordan missing from parent today').toBeTruthy();
  return { dismissalState: child!.dismissalState, broadStatus: child!.broadStatus };
}

function chicagoDate(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Chicago',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

async function setParentSchoolDateToday(parent: Page): Promise<void> {
  const date = chicagoDate();
  const box = parent.getByTestId('school-date');
  await expect(box).toBeVisible({ timeout: 15_000 });
  await box.evaluate((el, v) => {
    const input = el as HTMLInputElement;
    const proto = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value');
    proto?.set?.call(input, v);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, date);
  await expect(box).toHaveValue(date);
  await parent.getByRole('button', { name: /Apply date/i }).click();
  // P2-085 selector drift: Parent now renders a human date ("Fri, Oct 16, 2026") instead of ISO (test-only fix).
  const [y, m, d] = date.split('-').map(Number);
  const human = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
    .format(new Date(Date.UTC(y, m - 1, d)));
  await expect(parent.getByTestId('today-date-tz')).toContainText(new RegExp(`${date}|${human}`), { timeout: 15_000 });
}

async function signInAvery(parent: Page): Promise<void> {
  await parent.goto(PARENT_URL, { waitUntil: 'domcontentloaded' });
  await expect(parent.getByTestId('parent-today')).toBeVisible({ timeout: 30_000 });
  const signIn = parent.getByTestId('sign-in-panel');
  if (await signIn.isVisible().catch(() => false)) {
    await parent.getByTestId('api-mode-select').selectOption('cloud');
    const actorSelect = parent.getByTestId('actor-select');
    const opts = actorSelect.locator('option');
    const count = await opts.count();
    let picked = false;
    for (let i = 0; i < count; i++) {
      const text = await opts.nth(i).textContent();
      if (text && /Avery/i.test(text)) {
        await actorSelect.selectOption({ index: i });
        picked = true;
        break;
      }
    }
    expect(picked, 'Avery actor option missing').toBe(true);
    await parent.getByTestId('sign-in-button').click();
  }
  await expect(
    parent.getByTestId('today-children').or(parent.getByTestId('parent-tabs')).first(),
  ).toBeVisible({ timeout: 30_000 });
  await setParentSchoolDateToday(parent);
}

async function createDelegation(parent: Page, delegateName: string): Promise<DelegationDto> {
  await parent.getByTestId('tab-delegations').click();
  await expect(parent.getByTestId('delegation-panel')).toBeVisible({ timeout: 15_000 });
  const student = parent.getByTestId('deleg-student');
  await expect(student).toBeVisible();
  const jordanOpt = student.locator('option').filter({ hasText: /Jordan/i });
  await expect(jordanOpt.first()).toBeAttached();
  const value = await jordanOpt.first().getAttribute('value');
  expect(value).toBe(JORDAN);
  await student.selectOption(value!);
  await parent.getByTestId('deleg-name').fill(delegateName);
  await parent.getByTestId('deleg-contact').fill('+15555550135');
  const created = parent.waitForResponse(
    (r) => r.url().includes('/v1/delegations') && r.request().method() === 'POST',
  );
  await parent.getByTestId('deleg-create').click();
  const res = await created;
  expect(res.status(), await res.text().catch(() => '')).toBe(201);
  const dto = (await res.json()) as DelegationDto;
  expect(dto.delegationId).not.toBe(SEED_DELEGATION);
  expect(dto.studentId).toBe(JORDAN);
  expect(dto.claimToken, 'create did not return claimToken').toBeTruthy();
  await expect(parent.getByTestId('deleg-claim-link')).toContainText(`/d/${dto.claimToken}`);
  const row = parent.getByTestId('deleg-list').locator('.list__item').filter({ hasText: delegateName });
  await expect(row).toHaveCount(1);
  await expect(row.getByTestId('deleg-chip-active')).toBeVisible({ timeout: 15_000 });
  return dto;
}

/**
 * P2-035 flake triage (Oct 25, QA-only): Teacher's EnhancedVerifierPanel is keyed on the
 * resolved Enhanced visitId (`key={school:visitId}` in apps/teacher-web/src/app/pickup/page.tsx)
 * and (before P2-093c) held the token in local state seeded from the demo prefill, so a remount
 * reverted #qr-token to the seeded Jordan token. P2-093c removed the prefill (field starts empty,
 * typed value survives remount). Still: type only after the visit has resolved, prove the field
 * holds exactly the delegate's token, and re-check it immediately before every Validate click.
 */
async function fillQrTokenWhenBoardReady(page: Page, token: string): Promise<void> {
  await expect(page.locator('p.muted').filter({ hasText: /^Visit: \S/ }).first()).toBeVisible({
    timeout: 30_000,
  });
  const input = page.locator('#qr-token');
  await expect(input).toBeEnabled();
  // P2-093c: no seed-token prefill. The operator types the token read from the delegate's pass
  // (the minted presentation.opaqueToken); demo helpers (NEXT_PUBLIC_RIDEGUARD_DEMO_HELPERS) stay OFF.
  await expect(input, 'verifier field was pre-filled (seed token prefill must be gone)').toHaveValue('');
  await input.pressSequentially(token, { delay: 2 });
  await expect(input).toHaveValue(token);
}

/** Enhanced verifier panel only (P2-093 added a guardian panel with its own "2. Reserve release"). */
function verifierPanel(page: Page) {
  return page.getByRole('region', { name: 'Enhanced verifier panel' });
}

async function validateQrToken(page: Page, token: string): Promise<void> {
  await expect(page.locator('#qr-token'), 'operator token was replaced before Validate').toHaveValue(token);
  await page.getByRole('button', { name: TEACHER_SELECTORS.validateQr }).click();
}

/**
 * Parent soft-disables high-impact actions (Revoke, Create) once its Today snapshot is older than
 * STALE_AFTER_MS = 45 s (apps/parent-web/src/hooks/useTodayView.ts) and does not auto-refresh.
 * A slow teacher setup between sign-in and Revoke can cross that line, leaving Revoke disabled
 * forever (Oct 16 PGlite run 1: 180 s click timeout). Refresh as the stale banner instructs,
 * then require a normal screen state and an enabled control before acting.
 */
async function refreshParentBeforeHighImpact(parent: Page): Promise<void> {
  await parent.locator('.toolbar').getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(parent.getByTestId('screen-state-banner')).toHaveCount(0, { timeout: 15_000 });
}

test.describe('P2-035 Parent → Delegate → Teacher → RCC @p2035', () => {
  test.beforeEach(async () => {
    test.skip(
      process.env.E2E_TEACHER_ENHANCED !== '1',
      'blocked: set E2E_TEACHER_ENHANCED=1 with isolated API+parent+delegate+teacher+rcc',
    );
    for (const [name, url] of [
      ['teacher-web', TEACHER_URL],
      ['parent-web', PARENT_URL],
      ['delegate-web', DELEGATE_URL],
      ['rcc', RCC_URL],
      ['api', `${API_URL}/health`],
    ] as const) {
      test.skip(!(await reachable(url)), `${name} not reachable at ${url}`);
    }
  });

  test('journey: parent create → delegate QR → teacher verify → staff physical → parent+RCC', async ({
    page,
    context,
  }) => {
    test.setTimeout(240_000);
    const parent = page;
    await signInAvery(parent);
    const created = await createDelegation(parent, `Pat Journey P2035 ${Date.now()}`);

    const delegate = await context.newPage();
    const minted = delegate.waitForResponse(
      (r) =>
        r.url().includes('/presentations') &&
        !r.url().includes('/renew') &&
        r.request().method() === 'POST',
    );
    await delegate.goto(`${DELEGATE_URL}/d/${encodeURIComponent(created.claimToken!)}`, {
      waitUntil: 'domcontentloaded',
    });
    await expect(delegate.getByTestId('delegate-pass')).toBeVisible({ timeout: 30_000 });
    await expect(delegate.getByTestId('outcome-panel')).toHaveAttribute('data-grant-outcome', 'eligible');
    await expect(delegate.getByTestId('approve-access')).toBeVisible();
    await expect(delegate.getByTestId('qr-display')).toHaveCount(0);
    await delegate.getByTestId('approve-access').click();
    const mintRes = await minted;
    expect(mintRes.ok(), await mintRes.text().catch(() => '')).toBeTruthy();
    const mintBody = await mintRes.json();
    const opaqueToken = mintBody?.presentation?.opaqueToken as string | undefined;
    expect(opaqueToken, 'mint response missing presentation.opaqueToken').toBeTruthy();
    await expect(delegate.getByTestId('qr-display')).toBeVisible({ timeout: 15_000 });
    await expect(delegate.getByTestId('qr-display').locator('img')).toBeVisible();
    await expect(delegate.getByTestId('child-label')).toContainText(/Jordan/i);
    await expect(delegate.getByTestId('outcome-panel')).toHaveAttribute('data-grant-outcome', 'eligible');
    // Stop auto-renew so the presented opaque stays the one staff will scan.
    await delegate.close();

    // Authorized teacher (enhanced_verifier) verifies — validate does not consume.
    const verifier = await context.newPage();
    await waitForTeacherShell(verifier);
    await selectSyntheticActor(verifier, TEACHER_SELECTORS.actorEnhancedVerifier);
    await openPickupWorkspace(verifier);
    await selectEnhancedSession(verifier);
    await fillQrTokenWhenBoardReady(verifier, opaqueToken!);
    await validateQrToken(verifier, opaqueToken!);
    await expect(verifier.getByText(/valid:\s*true/i)).toBeVisible({ timeout: 15_000 });
    await expect(verifier.getByText(/consumed:\s*false/i)).toBeVisible();
    await expect(verifier.getByText(new RegExp(`delegationId:\\s*${created.delegationId}`))).toBeVisible();
    await expect(verifier.getByText(`studentId: ${JORDAN}`, { exact: true })).toBeVisible();
    await expect(verifier.getByRole('button', { name: TEACHER_SELECTORS.continuePhysical })).toBeDisabled();
    const afterVerify = await delegationState(created.delegationId);
    expect(afterVerify.state).toBe('active');
    expect(afterVerify.consumptionReleaseCommitId).toBeNull();

    // Staff consume (electronic) then, later, physical handoff.
    const staff = await context.newPage();
    await waitForTeacherShell(staff);
    await selectSyntheticActor(staff, TEACHER_SELECTORS.actorPickupStaff);
    await openPickupWorkspace(staff);
    await selectEnhancedSession(staff);
    await fillQrTokenWhenBoardReady(staff, opaqueToken!);
    await validateQrToken(staff, opaqueToken!);
    await expect(staff.getByText(/valid:\s*true/i)).toBeVisible({ timeout: 15_000 });
    await expect(staff.getByText(/consumed:\s*false/i)).toBeVisible();
    await verifierPanel(staff).getByRole('button', { name: /Reserve release/i }).click();
    await expect(staff.getByText(/Reservation /i)).toBeVisible({ timeout: 15_000 });
    await verifierPanel(staff).getByRole('button', { name: /Commit consumption/i }).click();
    await expect(staff.getByText(/Consumed releaseCommitId=/i)).toBeVisible({ timeout: 15_000 });
    await expect(staff.getByText(/physical handoff still separate/i)).toBeVisible();
    const commitLine = staff.getByText(/Consumed releaseCommitId=/i);
    const commitText = (await commitLine.textContent()) ?? '';
    const commitMatch = commitText.match(/releaseCommitId=([0-9a-f-]{36})/i);
    expect(commitMatch, commitText).toBeTruthy();
    const releaseCommitId = commitMatch![1];

    const consumed = await delegationState(created.delegationId);
    expect(consumed.state).toBe('consumed');
    expect(consumed.consumptionReleaseCommitId).toBe(releaseCommitId);
    const dismissalBeforePhysical = await jordanDismissalState();
    expect(dismissalBeforePhysical, 'electronic consume collapsed into physical handoff').not.toBe(
      'handed_over',
    );
    const parentBefore = await parentJordanToday();
    expect(parentBefore.dismissalState).not.toBe('handed_over');
    expect(parentBefore.broadStatus).not.toBe('completed');
    // P2-093c: the Jordan shared-outcome banner is dev-flag only, so assert on product UI instead:
    // Jordan is still on the pickup staff ready list (not handed over) after the electronic consume.
    const jordanReady = staff.locator('article').filter({ hasText: /Jordan/i }).filter({ has: staff.getByTestId('handoff-control') });
    await expect(jordanReady.first()).toBeVisible({ timeout: 15_000 });
    await expect(staff.locator('[data-shared-outcome="jordan-enhanced"]'), 'demo banner must be off').toHaveCount(0);

    // Duplicate consumption rejection — same opaque, fresh staff page, no second commit.
    const dup = await context.newPage();
    await waitForTeacherShell(dup);
    await selectSyntheticActor(dup, TEACHER_SELECTORS.actorPickupStaff);
    await openPickupWorkspace(dup);
    await selectEnhancedSession(dup);
    await fillQrTokenWhenBoardReady(dup, opaqueToken!);
    await validateQrToken(dup, opaqueToken!);
    await expect(dup.locator('.banner.error')).toContainText(/Already consumed/i, { timeout: 15_000 });
    await expect(dup.getByText(/valid:\s*false/i)).toBeVisible();
    await expect(dup.getByText(/reasonCode:\s*ALREADY_CONSUMED/i)).toBeVisible();
    await expect(verifierPanel(dup).getByRole('button', { name: /Reserve release/i })).toBeDisabled();
    const afterDup = await delegationState(created.delegationId);
    expect(afterDup.state).toBe('consumed');
    expect(afterDup.consumptionReleaseCommitId).toBe(releaseCommitId);

    // P2-101 (NF-10): a driver verification counts only if recorded on this visit for the committed party at/after
    // its commit (the seeded one predates the party). The enhanced_verifier records it in the verifier panel, as an
    // operator would, after the commit and before Authorize.
    const recordBtn = verifierPanel(verifier).getByRole('button', { name: /^Record driver verification$/ });
    await expect(recordBtn).toBeEnabled();
    await recordBtn.click();
    await expect(verifierPanel(verifier).getByRole('button', { name: /^Driver verified$/ })).toBeVisible({ timeout: 15_000 });

    // Staff: P2-093b split Enhanced ready-card. Authorize release, then (separately) confirm physical handoff.
    await staff.getByRole('button', { name: TEACHER_SELECTORS.continuePhysical }).click();
    const card = staff.getByTestId('enhanced-ready-card');
    await expect(card).toBeVisible({ timeout: 15_000 });
    await expect(card.getByText(/Jordan/i).first()).toBeVisible();
    const authorizeBtn = card.getByTestId('enhanced-ready-authorize');
    const physicalBtn = card.getByTestId('enhanced-ready-physical');
    await expect(authorizeBtn).toBeEnabled();
    await expect(physicalBtn, 'physical enabled before authorize').toBeDisabled();
    await authorizeBtn.click();
    await expect(physicalBtn).toBeEnabled({ timeout: 20_000 });
    const authorized = await jordanDismissalRow();
    expect(authorized.state).toBe('release_authorized');
    expect(authorized.releaseCommitId).toBe(releaseCommitId);
    await physicalBtn.click();
    await expect
      .poll(async () => (await card.count()) === 0 || (await card.getAttribute('data-step')) === 'done', { timeout: 20_000 })
      .toBe(true);
    if (await card.count()) await card.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(staff.getByRole('heading', { name: TEACHER_SELECTORS.physicalCompletedSection })).toBeVisible();

    const dismissalAfter = await jordanDismissalState();
    expect(dismissalAfter).toBe('handed_over');
    const stillConsumed = await delegationState(created.delegationId);
    expect(stillConsumed.state).toBe('consumed');
    expect(stillConsumed.consumptionReleaseCommitId).toBe(releaseCommitId);
    const parentAfterApi = await parentJordanToday();
    expect(parentAfterApi.dismissalState).toBe('handed_over');
    expect(parentAfterApi.broadStatus).toBe('completed');

    await parent.getByTestId('tab-today').click();
    await parent.reload({ waitUntil: 'domcontentloaded' });
    if (await parent.getByTestId('sign-in-panel').isVisible().catch(() => false)) {
      await parent.getByTestId('api-mode-select').selectOption('cloud');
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
    await setParentSchoolDateToday(parent);
    const jordanCard = parent.locator('[data-testid="child-card"]').filter({ hasText: /Jordan/i });
    await expect(jordanCard.first()).toBeVisible({ timeout: 20_000 });
    await expect(jordanCard.getByTestId('dismissal-label')).toHaveText(/Handed over/i);
    await expect(jordanCard.getByText(/^Completed$/).first()).toBeVisible();

    const rcc = await context.newPage();
    await rcc.goto(RCC_URL, { waitUntil: 'domcontentloaded' });
    await expect(rcc.getByTestId('rcc-live')).toBeVisible({ timeout: 30_000 });
    const outcome = rcc.getByTestId(`outcome-${DISMISSAL_JORDAN}`);
    await expect(outcome).toBeVisible({ timeout: 20_000 });
    await expect(outcome).toContainText(/Handed over/i);
    await expect(outcome).toHaveAttribute('data-broad-status', /completed/i);
  });

  test('rejects a revoked delegation (no QR, teacher denial)', async ({ page, context }) => {
    test.setTimeout(180_000);
    const parent = page;
    await signInAvery(parent);
    const revokeName = `Pat Revoke P2035 ${Date.now()}`;
    const created = await createDelegation(parent, revokeName);

    const delegate = await context.newPage();
    const minted = delegate.waitForResponse(
      (r) =>
        r.url().includes('/presentations') &&
        !r.url().includes('/renew') &&
        r.request().method() === 'POST',
    );
    await delegate.goto(`${DELEGATE_URL}/d/${encodeURIComponent(created.claimToken!)}`, {
      waitUntil: 'domcontentloaded',
    });
    await expect(delegate.getByTestId('approve-access')).toBeVisible({ timeout: 20_000 });
    await delegate.getByTestId('approve-access').click();
    const mintRes = await minted;
    expect(mintRes.ok()).toBeTruthy();
    const opaqueToken = (await mintRes.json())?.presentation?.opaqueToken as string;
    expect(opaqueToken).toBeTruthy();
    await expect(delegate.getByTestId('qr-display')).toBeVisible();
    await delegate.close();

    // Staff UI is ready before revoke so validate hits GRANT_REVOKED, not a later QR TTL miss.
    const teacher = await context.newPage();
    await waitForTeacherShell(teacher);
    await selectSyntheticActor(teacher, TEACHER_SELECTORS.actorEnhancedVerifier);
    await openPickupWorkspace(teacher);
    await selectEnhancedSession(teacher);
    await fillQrTokenWhenBoardReady(teacher, opaqueToken);

    await parent.getByTestId('tab-delegations').click();
    await refreshParentBeforeHighImpact(parent);
    const row = parent.getByTestId('deleg-list').locator('.list__item', { hasText: revokeName });
    const revokeBtn = row.getByRole('button', { name: 'Revoke' });
    await expect(revokeBtn).toBeEnabled({ timeout: 15_000 });
    parent.once('dialog', (d) => d.accept());
    await revokeBtn.click();
    await expect(row.getByTestId('deleg-chip-revoked')).toBeVisible({ timeout: 15_000 });
    const revoked = await delegationState(created.delegationId);
    expect(revoked.state).toBe('revoked');
    expect(revoked.consumptionReleaseCommitId).toBeNull();

    const again = await context.newPage();
    await again.goto(`${DELEGATE_URL}/d/${encodeURIComponent(created.claimToken!)}`, {
      waitUntil: 'domcontentloaded',
    });
    await expect(again.getByTestId('outcome-panel')).toHaveAttribute('data-grant-outcome', 'revoked', {
      timeout: 20_000,
    });
    await expect(again.getByRole('heading', { name: /pickup pass was revoked/i })).toBeVisible();
    await expect(again.getByTestId('qr-display')).toHaveCount(0);

    await validateQrToken(teacher, opaqueToken);
    await expect(teacher.locator('.banner.error')).toContainText(/Revoked —/i, { timeout: 15_000 });
    await expect(teacher.getByText(/valid:\s*false/i)).toBeVisible();
    await expect(teacher.getByText(/reasonCode:\s*GRANT_REVOKED/i)).toBeVisible();
  });

  test('rejects an expired delegation (short window the API accepts)', async ({ page, context }) => {
    test.setTimeout(180_000);
    const parent = page;
    await signInAvery(parent);
    const expireName = `Pat Expire P2035 ${Date.now()}`;
    // Parent UI hardcodes windowEnd = now+4h and createDelegation rejects a past windowEnd.
    // This case still uses Parent's create button, but shortens windowEnd to +15s on that
    // one POST so lazy-expire can be observed in-browser. Not a past-dated create.
    await parent.route('**/v1/delegations', async (route) => {
      const req = route.request();
      if (req.method() !== 'POST') return route.continue();
      const body = req.postDataJSON() as { delegateName?: string; windowEnd?: string };
      if (body?.delegateName !== expireName) return route.continue();
      body.windowEnd = new Date(Date.now() + 15_000).toISOString();
      await route.continue({ postData: JSON.stringify(body) });
    });
    const created = await createDelegation(parent, expireName);
    const windowEndMs = Date.parse(created.windowEnd ?? '');
    expect(Number.isFinite(windowEndMs)).toBe(true);
    expect(windowEndMs - Date.now()).toBeLessThan(20_000);

    const delegate = await context.newPage();
    const minted = delegate.waitForResponse(
      (r) =>
        r.url().includes('/presentations') &&
        !r.url().includes('/renew') &&
        r.request().method() === 'POST',
    );
    await delegate.goto(`${DELEGATE_URL}/d/${encodeURIComponent(created.claimToken!)}`, {
      waitUntil: 'domcontentloaded',
    });
    await expect(delegate.getByTestId('approve-access')).toBeVisible({ timeout: 20_000 });
    await delegate.getByTestId('approve-access').click();
    const mintRes = await minted;
    expect(mintRes.ok()).toBeTruthy();
    const opaqueToken = (await mintRes.json())?.presentation?.opaqueToken as string;
    expect(opaqueToken).toBeTruthy();
    await expect(delegate.getByTestId('qr-display')).toBeVisible();
    await delegate.close();

    const teacher = await context.newPage();
    await waitForTeacherShell(teacher);
    await selectSyntheticActor(teacher, TEACHER_SELECTORS.actorPickupStaff);
    await openPickupWorkspace(teacher);
    await selectEnhancedSession(teacher);
    await fillQrTokenWhenBoardReady(teacher, opaqueToken);

    const waitMs = Math.max(0, windowEndMs - Date.now()) + 1500;
    await page.waitForTimeout(waitMs);

    const again = await context.newPage();
    await again.goto(`${DELEGATE_URL}/d/${encodeURIComponent(created.claimToken!)}`, {
      waitUntil: 'domcontentloaded',
    });
    await expect(again.getByTestId('outcome-panel')).toHaveAttribute('data-grant-outcome', 'expired', {
      timeout: 20_000,
    });
    await expect(again.getByRole('heading', { name: /pickup pass has expired/i })).toBeVisible();
    await expect(again.getByTestId('qr-display')).toHaveCount(0);

    const expired = await delegationState(created.delegationId);
    expect(expired.state).toBe('expired');
    expect(expired.consumptionReleaseCommitId).toBeNull();

    await validateQrToken(teacher, opaqueToken);
    await expect(teacher.locator('.banner.error')).toContainText(/Expired —/i, { timeout: 15_000 });
    await expect(teacher.getByText(/valid:\s*false/i)).toBeVisible();
    await expect(teacher.getByText(/reasonCode:\s*GRANT_EXPIRED/i)).toBeVisible();
    await expect(verifierPanel(teacher).getByRole('button', { name: /Reserve release/i })).toBeDisabled();
  });
});
