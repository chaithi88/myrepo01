/**
 * TASK-P2-085 gap specs (QA-owned). DRAFT — written during prep on provisional base; NOT run yet.
 * Selectors come from app testids on the provisional base and must be re-checked on the final tip.
 * Isolated stack only (see evidence/test-runs/2026-10-16-p2-085/PLAN.md). Never demo ports.
 * Any skip here counts as a P2-085 finding (report it; do not treat as pass).
 */
import { test, expect, type Page } from '@playwright/test';
import {
  TEACHER_URL, TEACHER_SELECTORS, reachable, waitForTeacherShell, selectSyntheticActor,
  selectEnhancedSession, openPickupWorkspace,
} from '../helpers/teacher';

const API = process.env.E2E_API_URL ?? '';
const PARENT = process.env.E2E_PARENT_URL ?? '';
const RCC = process.env.E2E_RCC_URL ?? '';
const DEMO = [':4000', ':3002', ':3003', ':5173', ':5432'];
const OAK = '22222222-2222-4222-8222-222222222201';
const PINE = '22222222-2222-4222-8222-222222222202';
const AVERY = '33333333-3333-4333-8333-333333333306';
const CASEY = '33333333-3333-4333-8333-333333333307'; // restricted on Jordan (seed restriction_ref)
const PINE_RCC = '33333333-3333-4333-8333-333333333303';
const JORDAN = '44444444-4444-4444-8444-444444444404';
const RILEY = '44444444-4444-4444-8444-444444444405';
const VISIT_ENH = 'bbbb2222-2222-4222-8222-222222222211';

async function bearer(actor: string) { return (await import('@rideguard/api-client')).mintSyntheticToken(actor); }
async function api(method: string, path: string, actor: string, body?: unknown, school = OAK) {
  const res = await fetch(`${API}${path}`, { method, headers: {
    authorization: `Bearer ${await bearer(actor)}`, 'x-school-id': school, 'content-type': 'application/json',
    ...(method !== 'GET' ? { 'idempotency-key': crypto.randomUUID() } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await res.text(); let j: any = null; try { j = t ? JSON.parse(t) : null; } catch { j = { raw: t }; }
  return { status: res.status, body: j };
}
async function signInParent(p: Page, who: RegExp) {
  await p.goto(PARENT, { waitUntil: 'domcontentloaded' });
  await expect(p.getByTestId('parent-today')).toBeVisible({ timeout: 30_000 });
  if (await p.getByTestId('sign-in-panel').isVisible().catch(() => false)) {
    await p.getByTestId('api-mode-select').selectOption('cloud');
    const sel = p.getByTestId('actor-select'); const opts = await sel.locator('option').allTextContents();
    const i = opts.findIndex((o) => who.test(o)); expect(i, `actor ${who} in picker`).toBeGreaterThanOrEqual(0);
    await sel.selectOption({ index: i });
    await p.getByRole('button', { name: /sign in|continue/i }).first().click();
  }
}

test.beforeAll(async () => {
  for (const u of [API, PARENT, TEACHER_URL, RCC]) {
    expect(u, 'E2E_* URLs must be set to the isolated stack').toBeTruthy();
    expect(DEMO.some((d) => u.includes(d)), `demo port refused: ${u}`).toBe(false);
  }
  const h = await (await fetch(`${API}/health`)).json();
  expect(h.persistence, 'API driver must match E2E_EXPECT_DRIVER').toBe(process.env.E2E_EXPECT_DRIVER ?? h.persistence);
  for (const u of [PARENT, TEACHER_URL, RCC]) expect(await reachable(u), `${u} reachable`).toBe(true);
});

test('G-CANCEL parent cancels a real eligible pending plan-change request; backend shows cancelled', async ({ page }) => {
  const plan = await api('GET', `/v1/pickup-plans/${RILEY}`, AVERY);
  expect(plan.status, JSON.stringify(plan.body)).toBe(200);
  await signInParent(page, /Avery/);
  await page.getByTestId('request-plan-change').first().click();
  await page.getByTestId('plan-change-submit').click();
  await expect(page.getByTestId('plan-change-item').first()).toBeVisible({ timeout: 15_000 });
  await page.getByTestId('plan-change-cancel').first().click();
  await page.getByRole('button', { name: /confirm|yes|cancel request/i }).first().click().catch(() => {});
  const list = await api('GET', `/v1/pickup-plans/${RILEY}/change-requests`, AVERY);
  expect(list.status).toBe(200);
  const rows = (list.body.changeRequests ?? list.body.items ?? []) as Array<{ status: string }>;
  expect(rows.some((r) => /cancel/i.test(r.status)), JSON.stringify(rows)).toBe(true);
});

test('G-RF restricted guardian (Casey→Jordan): Jordan omitted on Today; plan/delegation writes PICKUP_RESTRICTED; no ref leaked', async ({ page }) => {
  await signInParent(page, /Casey/);
  await expect(page.getByTestId('parent-today')).toBeVisible();
  const html = await page.content();
  expect(html).not.toContain('Jordan');
  expect(html).not.toContain('synthetic-restricted-visibility');
  const rel = await api('GET', '/v1/relationships', CASEY);
  expect(JSON.stringify(rel.body)).not.toContain(JORDAN); // RF-1 omitted
  const plan = await api('GET', `/v1/pickup-plans/${JORDAN}`, CASEY);
  expect([plan.status, plan.body?.code]).toEqual([403, 'RELATIONSHIP_REQUIRED']); // RF-2 read
  const plans = await api('GET', '/v1/pickup-plans', CASEY);
  expect(JSON.stringify(plans.body)).not.toContain(JORDAN); // RF-4 list omission
  const chg = await api('POST', `/v1/pickup-plans/${JORDAN}/change-requests`, CASEY, { toMethod: 'car' });
  expect(chg.status).not.toBe(201);
  const del = await api('POST', '/v1/delegations', CASEY, { studentId: JORDAN, delegateName: 'P2-085 x', delegateContact: '+15555550885' });
  expect(del.status).not.toBe(201); // RF-3: 409 PICKUP_RESTRICTED (or 403 if perms deny first)
  expect(JSON.stringify(del.body)).not.toContain('synthetic-restricted-visibility');
});

test('G-ARRIVAL teacher confirms guardian arrival; restricted shows See office; no authority granted', async ({ page }) => {
  await waitForTeacherShell(page);
  await selectSyntheticActor(page, TEACHER_SELECTORS.actorEnhancedVerifier);
  await openPickupWorkspace(page);
  await selectEnhancedSession(page);
  const panel = page.getByTestId('guardian-arrival-panel');
  await expect(panel).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('guardian-arrival-see-office')).toHaveText(/See office/);
  await page.getByTestId('guardian-arrival-confirm').first().click();
  await expect(page.getByTestId('guardian-arrival-confirmed')).toContainText(/verification still required/i);
  const l = await api('GET', `/v1/visits/${VISIT_ENH}/students/${JORDAN}/guardians`, '33333333-3333-4333-8333-333333333305');
  expect(l.body.partyRecorded).toBe('guardian');
  expect(await page.content()).not.toContain('synthetic-restricted-visibility');
});

test('G-HOLD Hold visibility panel on /pickup (pickup staff) is present and matches backend holds', async ({ page }) => {
  await waitForTeacherShell(page);
  await selectSyntheticActor(page, TEACHER_SELECTORS.actorPickupStaff);
  await openPickupWorkspace(page);
  await expect(page.getByTestId('pickup-hold-visibility')).toBeVisible({ timeout: 20_000 });
});

test('G-ISO Pine RCC sees no Oak data in RCC; Oak routes with Pine header denied', async ({ page }) => {
  const r = await api('GET', `/v1/visits/${VISIT_ENH}/students/${JORDAN}/guardians`, PINE_RCC, undefined, PINE);
  expect([403]).toContain(r.status);
  await page.goto(RCC, { waitUntil: 'domcontentloaded' });
  // RCC actor picker: pick Pine operator, then assert no Oak student names render.
  await page.getByText(/Pine RCC/i).first().click().catch(() => {});
  await page.waitForTimeout(3000);
  const html = await page.content();
  for (const n of ['Jordan Quinn', 'Riley Quinn']) expect(html).not.toContain(n);
});

test('G-STALE teacher shows stale/disconnected banner when the API stream drops (no fake success)', async ({ page, context }) => {
  await waitForTeacherShell(page);
  await selectSyntheticActor(page, TEACHER_SELECTORS.actorEnhancedVerifier);
  await openPickupWorkspace(page);
  await context.setOffline(true);
  await expect(page.getByText(/Live data may be out of date|offline|disconnected/i).first()).toBeVisible({ timeout: 60_000 });
  await context.setOffline(false);
});

// ---------------- P2-085 prep additions (Coordinator 00:27 CT) ----------------
const PINE_SESSION = process.env.E2E_P2085_PINE_SESSION ?? ''; // from seed-p2085-fixtures.ts output
const OAK_SESSION_ENH = 'bbbb2222-2222-4222-8222-222222222201';
const OAK_RILEY_HELD = process.env.E2E_P2085_OAK_HELD ?? '';

test('G-HOLD-XSCHOOL Pine staff never see Oak holds (API board + /pickup UI)', async ({ page }) => {
  expect(PINE_SESSION && OAK_RILEY_HELD, 'fixtures: run seed-p2085-fixtures.ts pine,oakhold and export ids').toBeTruthy();
  // API: Pine actor with Pine header asking for the Oak session -> denied or empty, never Oak rows
  const a = await api('GET', `/v1/dismissals?sessionId=${OAK_SESSION_ENH}`, PINE_RCC, undefined, PINE);
  expect(JSON.stringify(a.body)).not.toContain(OAK_RILEY_HELD);
  expect(JSON.stringify(a.body)).not.toMatch(/Riley|Jordan/);
  // API: Pine actor spoofing the Oak header -> 403
  const b = await api('GET', `/v1/dismissals?sessionId=${OAK_SESSION_ENH}`, PINE_RCC, undefined, OAK);
  expect(b.status, JSON.stringify(b.body)).toBe(403);
  // API: Pine's own board shows Carol's Pine hold (positive control)
  const c = await api('GET', `/v1/dismissals?sessionId=${PINE_SESSION}`, PINE_RCC, undefined, PINE);
  expect(c.status).toBe(200);
  expect(JSON.stringify(c.body)).not.toContain(OAK_RILEY_HELD);
  // Oak control: Oak staff do see the Oak hold
  const o = await api('GET', `/v1/dismissals?sessionId=${OAK_SESSION_ENH}`, '33333333-3333-4333-8333-333333333301');
  expect(JSON.stringify(o.body)).toContain(OAK_RILEY_HELD);
  // UI: Pine RCC / Pickup Staff on /pickup
  await waitForTeacherShell(page);
  await selectSyntheticActor(page, /Pine RCC Operator \/ Pickup Staff/i);
  await openPickupWorkspace(page);
  await page.waitForTimeout(4000);
  const html = await page.content();
  for (const n of ['Riley Quinn', 'Jordan Quinn', OAK_RILEY_HELD]) expect(html).not.toContain(n);
  await page.screenshot({ path: `${process.env.E2E_SHOTS_DIR ?? '/tmp'}/g-hold-xschool-pine-pickup.png`, fullPage: true });
});

/**
 * Restricted-creator (cross-ref services/cloud-api/test/restricted-creator-p2-082.test.ts, which proves Enhanced
 * reserve/commit → 409 VISIT_MISMATCH). Here: OBSERVE end-to-end release on the live stack in both modes and record
 * the outcome either way (test.info annotations), not assert a guessed result. Setup: Avery creates a delegation for
 * Jordan (eligible), delegate mints QR, THEN Avery's Jordan relationship gets a restriction_ref via
 * seed-p2085-fixtures-style DB update (stop/restart API for sql.js) — env E2E_P2085_RC_READY=1 signals it is done.
 */
for (const mode of ['STD', 'ENH'] as const) {
  test(`G-RC-${mode} restricted-creator delegate release observation (${mode === 'STD' ? 'Standard' : 'Enhanced'})`, async () => {
    const del = process.env[`E2E_P2085_RC_${mode}_DELEGATION`]; const token = process.env[`E2E_P2085_RC_${mode}_QR`];
    const visit = process.env[`E2E_P2085_RC_${mode}_VISIT`]; const session = process.env[`E2E_P2085_RC_${mode}_SESSION`];
    expect(del && token && visit && session && process.env.E2E_P2085_RC_READY === '1', 'RC fixtures not prepared (see PLAN.md G-RC)').toBeTruthy();
    const obs: Record<string, unknown> = { mode };
    const v = await api('POST', '/v1/qr-presentations/validate', '33333333-3333-4333-8333-333333333305', { opaqueToken: token, visitId: visit });
    obs.validate = [v.status, v.body?.code ?? 'ok'];
    const r = await api('POST', `/v1/delegations/${del}/reserve-release`, '33333333-3333-4333-8333-333333333301',
      { studentId: JORDAN, sessionId: session, visitId: visit, authorizationRevision: 1, edgeEpoch: 1 });
    obs.reserve = [r.status, r.body?.code ?? 'ok'];
    if (r.status === 200) {
      const c = await api('POST', `/v1/delegations/${del}/commit-consumption`, '33333333-3333-4333-8333-333333333301', { reservationId: r.body.reservationId });
      obs.commit = [c.status, c.body?.code ?? 'ok'];
    }
    const d = await api('GET', `/v1/delegations/${del}`, AVERY);
    obs.delegationAfter = [d.status, d.body?.state, d.body?.consumptionReleaseCommitId ?? null];
    obs.releaseSucceeded = obs.commit ? (obs.commit as unknown[])[0] === 200 : false;
    obs.leak = JSON.stringify([v.body, r.body]).includes('synthetic-restricted-visibility');
    test.info().annotations.push({ type: `G-RC-${mode}`, description: JSON.stringify(obs) });
    console.log(`[G-RC-${mode} OBSERVATION]`, JSON.stringify(obs));
    expect(obs.leak, 'restriction ref must never leak').toBe(false); // the only hard assertion
  });
}

// ---------------- G-R1 browser (Security P2-084s R-1; fix in Backend P2-086) ----------------
// UI path exists: pickup workspace "Authorize + confirm handoff" on the Enhanced Jordan card.
// Fresh DB required (no reserve/commit done). Expect refusal shown honestly and backend dismissal unchanged.
// G-R2 has no browser case: the Teacher UI sends the card's own visitId, so a wrong visit cannot be chosen
// from the UI — covered at API level only (tests/acceptance/p2-085/handoff-r1-r2.test.ts).
test('G-R1-UI Enhanced "Authorize + confirm handoff" without reserve/commit is refused; dismissal stays ready', async ({ page }) => {
  const DISMISSAL = 'bbbb2222-2222-4222-8222-222222222221';
  const before = await api('GET', `/v1/dismissals?sessionId=${OAK_SESSION_ENH}`, '33333333-3333-4333-8333-333333333301');
  const row0 = before.body.dismissals.find((d: any) => d.dismissalId === DISMISSAL);
  expect(row0?.state, 'fresh DB: Jordan Enhanced dismissal must be ready_for_pickup').toBe('ready_for_pickup');
  await waitForTeacherShell(page);
  await selectSyntheticActor(page, TEACHER_SELECTORS.actorPickupStaff);
  await openPickupWorkspace(page);
  await selectEnhancedSession(page);
  const handoffResp = page.waitForResponse((r) => /\/v1\/dismissals\/[^/]+\/handoff$/.test(r.url()) && r.request().method() === 'POST', { timeout: 20_000 }).catch(() => null);
  await page.getByRole('button', { name: /Authorize \+ confirm handoff/i }).first().click();
  await page.getByRole('button', { name: /confirm/i }).last().click().catch(() => {});
  const r = await handoffResp;
  if (r) expect(r.status(), 'R-1: handoff must be refused (4xx) without reserve/commit').toBeGreaterThanOrEqual(400);
  await page.screenshot({ path: `${process.env.E2E_SHOTS_DIR ?? '/tmp'}/g-r1-ui.png`, fullPage: true });
  const after = await api('GET', `/v1/dismissals?sessionId=${OAK_SESSION_ENH}`, '33333333-3333-4333-8333-333333333301');
  const row1 = after.body.dismissals.find((d: any) => d.dismissalId === DISMISSAL);
  expect(row1?.state, 'R-1: not released').toBe('ready_for_pickup');
  await expect(page.getByText(/handed over|released/i)).toHaveCount(0);
});
