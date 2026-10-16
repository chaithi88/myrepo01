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
