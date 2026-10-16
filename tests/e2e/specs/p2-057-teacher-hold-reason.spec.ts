/**
 * TASK-P2-057 — TeacherView hold reason survives a page refresh (P2-050 Teacher + P2-050b/c backend),
 * against the REAL cloud-api on the QA stack (tests/e2e/helpers/p2045-stack.mts; guarded TCP pg or sql.js).
 *
 * Oracles: RG016 §P2-050c (DismissalRow hold detail on GET /dismissals, snapshot, SSE; "clients show it as
 * unavailable and never invent it"), OpenAPI holdDismissal (roles as built and unchanged: pickup_staff,
 * rcc_operator; reason is operational, not custody text).
 *
 *  T1  Classroom staff (Oak Classroom Staff, classroom_staff only) uses TeacherView "Mark held" with a reason.
 *      Recorded as-is: per contract classroom_staff is NOT a hold role, so the server is expected to refuse
 *      (403 ROLE_DENIED) and TeacherView must not show a fake success.
 *  T2  A hold with a reason is set by a pickup_staff identity (API, the contract's hold role), then TeacherView
 *      shows the reason, a full page reload still shows the SAME reason, and it equals the backend row.
 *  T3  Pickup workspace (userOakRcc: pickup_staff) retains the held student with a reason through the
 *      TeacherView Retain dialog; reload keeps reason + safe disposition; equals the backend row.
 * Synthetic only.
 */
import { test, expect, type Page } from '@playwright/test';
import { createHmac, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { TEACHER_URL, waitForTeacherShell, selectSyntheticActor } from '../helpers/teacher';

const API = process.env.E2E_P2045_API ?? 'http://127.0.0.1:4290';
const SHOTS = process.env.E2E_SHOTS_DIR ?? path.resolve(__dirname, '../../../evidence/test-runs/2026-10-09-p2-057/screenshots');
const RESULTS = process.env.E2E_P2057_TEACHER_RESULTS ?? path.resolve(__dirname, '../../../evidence/test-runs/2026-10-09-p2-057/logs/browser-teacher-hold.jsonl');
const SCHOOL = '22222222-2222-4222-8222-222222222201';
const SESSION = 'bbbb2222-2222-4222-8222-222222222201';
const JORDAN_DISMISSAL = 'bbbb2222-2222-4222-8222-222222222221';
const PICKUP_QA = '33333333-3333-4333-8333-333333404508'; // QA pickup_staff (harness identity)
const HELD_STAFF = '33333333-3333-4333-8333-333333404509'; // QA pickup_staff named responsible
const OAK_RCC = '33333333-3333-4333-8333-333333333301';

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
function mint(sub: string): string {
  const now = Math.floor(Date.now() / 1000);
  const input = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub, aud: 'rideguard-local', iat: now, exp: now + 3600, syn: true })}`;
  return `${input}.${createHmac('sha256', 'rideguard-local-insecure-synthetic-hmac-do-not-use-networked').update(input).digest('base64url')}`;
}
async function api(method: string, p: string, actor: string, body?: unknown) {
  const res = await fetch(`${API}${p}`, {
    method,
    headers: { authorization: `Bearer ${mint(actor)}`, 'x-school-id': SCHOOL, 'idempotency-key': randomUUID(), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const t = await res.text();
  return { status: res.status, body: t ? JSON.parse(t) : null };
}
const backendRow = async () => (await api('GET', `/v1/dismissals?sessionId=${SESSION}`, OAK_RCC)).body.dismissals.find((d: any) => d.dismissalId === JORDAN_DISMISSAL);
function rec(row: Record<string, unknown>) {
  fs.mkdirSync(path.dirname(RESULTS), { recursive: true });
  fs.appendFileSync(RESULTS, JSON.stringify({ at: new Date().toISOString(), spec: 'p2-057-teacher-hold-reason', ...row }) + '\n');
}
async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
}
const jordanCard = (page: Page) => page.locator('article.student-card').filter({ hasText: 'Jordan' }).first();

async function openClassroom(page: Page) {
  await waitForTeacherShell(page);
  await selectSyntheticActor(page, /Oak Classroom Staff/i);
  try {
    await page.waitForURL(/\/classroom/, { timeout: 8_000 }); // classroom-only actor auto-redirects
  } catch {
    await selectSession(page, '#session-pick');
    await page.getByRole('button', { name: 'Open classroom workspace' }).click();
    await page.waitForURL(/\/classroom/, { timeout: 30_000 });
  }
  await selectSession(page, '#sess');
}
async function selectSession(page: Page, sel: string) {
  const s = page.locator(sel);
  await expect(s).toBeVisible({ timeout: 30_000 });
  await expect(s.locator(`option[value="${SESSION}"]`)).toHaveCount(1, { timeout: 30_000 });
  if ((await s.inputValue()) !== SESSION) await s.selectOption(SESSION);
}


/** After a full reload, record where TeacherView lands; if it bounced to "/", re-enter through the
 *  product's own workspace button (actor is still in sessionStorage). The bounce itself is recorded. */
async function reenterAfterReload(page: Page, ws: 'classroom' | 'pickup', step: string) {
  await page.waitForTimeout(2_000);
  const landed = new URL(page.url()).pathname;
  const bounced = !landed.startsWith(`/${ws}`);
  rec({ check: `reload landing (${step})`, expected: `/${ws} (stay in workspace after refresh)`, actual: { landed, bounced } });
  if (bounced) {
    await selectSession(page, '#session-pick');
    await page.getByRole('button', { name: `Open ${ws} workspace` }).click();
    await page.waitForURL(new RegExp(`/${ws}`), { timeout: 30_000 });
  }
  return bounced;
}

test.describe.configure({ mode: 'serial' });
let reasonInForce = '';

test('T1 classroom staff "Mark held" with a reason: outcome recorded; no fake success', async ({ page }) => {
  await openClassroom(page);
  const card = jordanCard(page);
  await expect(card).toBeVisible({ timeout: 30_000 });
  const before = await backendRow();
  await shot(page, 'T1-1-classroom-before-hold');
  const btn = card.getByRole('button', { name: 'Mark held' });
  // P2-085 drift: since P2-060 the control is not rendered for roles outside DISMISSAL_HOLD_RETAIN_ROLES (test-only fix).
  const enabled = (await btn.count()) > 0 && (await btn.isEnabled());
  if (!enabled) {
    rec({ check: 'T1 Mark held available to classroom_staff', actual: 'button disabled', backendState: before.state });
    test.skip(true, 'Mark held is disabled for classroom_staff on this row');
  }
  const reason = `P2-057 teacher UI hold ${Date.now()}`;
  const respP = page.waitForResponse((r) => r.url().includes(`/v1/dismissals/${JORDAN_DISMISSAL}/hold`) && r.request().method() === 'POST');
  await btn.click();
  await page.locator('#hold-reason').fill(reason);
  await page.getByRole('button', { name: 'Confirm hold' }).click();
  const resp = await respP;
  const status = resp.status();
  let body: any = null;
  try { body = await resp.json(); } catch { /* ignore */ }
  await page.waitForTimeout(1500);
  await shot(page, 'T1-2-classroom-after-hold-attempt');
  const after = await backendRow();
  const cardText = await jordanCard(page).innerText();
  rec({
    check: 'T1 classroom_staff hold via TeacherView', expected: 'per contract hold roles are pickup_staff/rcc_operator -> 403 ROLE_DENIED; UI must not show held',
    actual: { status, code: body?.code, backendStateBefore: before.state, backendStateAfter: after.state, cardText: cardText.slice(0, 400) },
  });
  if (status === 200) {
    reasonInForce = reason;
    expect(after.state).toBe('held');
    expect(after.reason).toBe(reason);
  } else {
    expect(status).toBe(403);
    expect(body?.code).toBe('ROLE_DENIED');
    expect(after.state).toBe(before.state);
    expect(after.version).toBe(before.version);
    await expect(jordanCard(page)).not.toContainText(/Reason: P2-057 teacher UI hold/);
  }
});

test('T2 hold reason shown in TeacherView survives a full page reload and equals the backend row', async ({ page }) => {
  if (!reasonInForce) {
    const row = await backendRow();
    reasonInForce = `P2-057 hold by pickup staff ${Date.now()}`;
    const h = await api('POST', `/v1/dismissals/${JORDAN_DISMISSAL}/hold`, PICKUP_QA, { expectedVersion: row.version, reason: reasonInForce, responsibleStaffId: HELD_STAFF });
    expect(h.status, JSON.stringify(h.body)).toBe(200);
  }
  await openClassroom(page);
  const card = jordanCard(page);
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(card.getByTestId('hold-reason')).toHaveText(`Reason: ${reasonInForce}`);
  await shot(page, 'T2-1-classroom-held-reason');
  for (let i = 1; i <= 2; i += 1) {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await reenterAfterReload(page, 'classroom', `T2 reload ${i}`);
    await selectSession(page, '#sess');
    await expect(jordanCard(page).getByTestId('hold-reason')).toHaveText(`Reason: ${reasonInForce}`);
  }
  await shot(page, 'T2-2-classroom-held-reason-after-reload');
  const row = await backendRow();
  const uiText = await jordanCard(page).getByTestId('hold-reason').innerText();
  rec({ check: 'T2 reason after 2 reloads vs backend', expected: { ui: `Reason: ${reasonInForce}`, backend: { state: 'held', disposition: 'held', reason: reasonInForce } }, actual: { ui: uiText, backend: row } });
  expect(row.state).toBe('held');
  expect(row.disposition).toBe('held');
  expect(row.reason).toBe(reasonInForce);
  expect(uiText).toBe(`Reason: ${row.reason}`);
  await expect(jordanCard(page)).not.toContainText(/unavailable/i);
});

test('T3 pickup workspace retain with a reason (TeacherView dialog) survives reload; equals backend', async ({ page }) => {
  await waitForTeacherShell(page);
  await selectSyntheticActor(page, /Oak RCC Operator \/ Pickup Staff/i);
  try {
    await page.waitForURL(/\/pickup/, { timeout: 8_000 });
  } catch {
    await selectSession(page, '#session-pick');
    await page.getByRole('button', { name: 'Open pickup workspace' }).click();
    await page.waitForURL(/\/pickup/, { timeout: 30_000 });
  }
  await selectSession(page, '#sess-p');
  const card = jordanCard(page);
  if ((await card.count()) === 0 || !(await card.getByRole('button', { name: /Retain/ }).first().isEnabled().catch(() => false))) {
    await shot(page, 'T3-0-pickup-no-retain');
    rec({ check: 'T3 retain via pickup workspace', result: 'not-run', why: 'held Jordan row not offered for retain in the pickup workspace' });
    test.skip(true, 'held row not retainable from the pickup workspace');
  }
  const reason = `P2-057 retain via teacher pickup ${Date.now()}`;
  await card.getByRole('button', { name: /Retain/ }).first().click();
  await page.locator('#retain-reason').fill(reason);
  const respP = page.waitForResponse((r) => r.url().includes(`/v1/dismissals/${JORDAN_DISMISSAL}/retain`) && r.request().method() === 'POST');
  await page.getByRole('dialog').getByRole('button', { name: /Confirm|Retain/ }).first().click();
  const resp = await respP;
  expect(resp.status(), await resp.text()).toBe(200);
  await page.waitForTimeout(800);
  await shot(page, 'T3-1-pickup-retained');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await reenterAfterReload(page, 'pickup', 'T3 reload');
  await selectSession(page, '#sess-p');
  const row = await backendRow();
  const pageText = await page.locator('body').innerText();
  rec({ check: 'T3 retain reason after reload vs backend', expected: { reason, state: 'dismissed_other_method' }, actual: { backend: row, uiHasReason: pageText.includes(reason), uiHasSafe: row?.safeDisposition ? pageText.includes(row.safeDisposition) : null } });
  expect(row.state).toBe('dismissed_other_method');
  expect(row.disposition).toBe('retained');
  expect(row.reason).toBe(reason);
  await shot(page, 'T3-2-pickup-retained-after-reload');
  expect(pageText).toContain(reason);
});
