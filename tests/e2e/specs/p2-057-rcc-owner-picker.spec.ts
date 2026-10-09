/**
 * TASK-P2-057 — RCC owner assignment through the picker (P2-048c/h) + VISIT_DISASSOCIATED shown as a
 * visit-observation disassociation, against the REAL cloud-api (QA stack tests/e2e/helpers/p2045-stack.mts,
 * guarded TCP Postgres or sql.js per CLOUD_DB_DRIVER of the stack). Not the demo.
 *
 * Oracles: RG016 §P2-048a.2 + §P2-048e, OpenAPI listEligibleExceptionOwners / assignExceptionOwner
 * (reason required: 422 REASON_REQUIRED for missing/blank), P2-041e/P2-048a VISIT_DISASSOCIATED wording
 * ("a recorded disassociation", "not exception resolution").
 * RCC instances (one per signed actor, VITE_ACTOR_ID):
 *   admin    E2E_P2045_RCC_ADMIN     userOakAdmin (school_admin)  -> assigns via the picker
 *   proposer E2E_P2045_RCC_PROPOSER  QA exception_operator ...404503
 *   oakrcc   E2E_P2045_RCC_OAKRCC    userOakRcc (rcc_operator+pickup_staff, not elevated) -> read-only owner panel
 * Synthetic only. Screenshots under E2E_SHOTS_DIR.
 */
import { test, expect, type Page, type Browser } from '@playwright/test';
import { createHmac, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const API = process.env.E2E_P2045_API ?? 'http://127.0.0.1:4290';
const FIX = process.env.E2E_P2045_FIXTURE ?? 'http://127.0.0.1:4294';
const RCC = {
  admin: process.env.E2E_P2045_RCC_ADMIN ?? 'http://127.0.0.1:5281',
  proposer: process.env.E2E_P2045_RCC_PROPOSER ?? 'http://127.0.0.1:5282',
  oakrcc: process.env.E2E_P2045_RCC_OAKRCC ?? 'http://127.0.0.1:5284',
};
const SHOTS = process.env.E2E_SHOTS_DIR ?? path.resolve(__dirname, '../../../evidence/test-runs/2026-10-09-p2-057/screenshots');
const RESULTS = process.env.E2E_P2057_RESULTS ?? path.resolve(__dirname, '../../../evidence/test-runs/2026-10-09-p2-057/logs/browser-owner-picker.jsonl');

const SCHOOL = '22222222-2222-4222-8222-222222222201';
const SESSION = 'bbbb2222-2222-4222-8222-222222222201';
const VEHICLE = '66666666-6666-4666-8666-666666666601';
const ID = {
  oakAdmin: '33333333-3333-4333-8333-333333333304',
  oakRcc: '33333333-3333-4333-8333-333333333301',
  proposer: '33333333-3333-4333-8333-333333404503',
  creator: '33333333-3333-4333-8333-333333404505',
  rccOnly: '33333333-3333-4333-8333-333333404507',
};

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
function mint(sub: string): string {
  const now = Math.floor(Date.now() / 1000);
  const input = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub, aud: 'rideguard-local', iat: now, exp: now + 3600, syn: true })}`;
  const sig = createHmac('sha256', 'rideguard-local-insecure-synthetic-hmac-do-not-use-networked').update(input).digest('base64url');
  return `${input}.${sig}`;
}
async function api(method: string, p: string, actor: string, body?: unknown) {
  const res = await fetch(`${API}${p}`, {
    method,
    headers: {
      authorization: `Bearer ${mint(actor)}`, 'x-school-id': SCHOOL, 'idempotency-key': randomUUID(),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
async function read(sql: string, params: unknown[] = []): Promise<any[]> {
  const r = await fetch(`${FIX}/qa/read`, { method: 'POST', body: JSON.stringify({ sql, params }) });
  return r.json();
}
function rec(row: Record<string, unknown>) {
  fs.mkdirSync(path.dirname(RESULTS), { recursive: true });
  fs.appendFileSync(RESULTS, JSON.stringify({ at: new Date().toISOString(), spec: 'p2-057-rcc-owner-picker', ...row }) + '\n');
}
async function shot(page: Page, name: string) {
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
}
async function open(browser: Browser, base: string, hash: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto(`${base}/${hash}`);
  return page;
}
async function pickType(page: Page, type: string) {
  await page.getByLabel('Type').selectOption(type);
  await expect(page.getByTestId('exception-detail')).toBeVisible();
}

let caseId = '';
let visitId = '';
const REASON = `P2-057 browser owner: covering follow-up ${Date.now()}`;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  // One unowned case of a type no other spec on this fresh stack uses.
  const r = await api('POST', '/v1/exceptions', ID.creator, { sessionId: SESSION, type: 'stalled_vehicle', severity: 'high', reason: 'P2-057 UI owner picker case' });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  caseId = r.body.exceptionId;
  expect(r.body.ownerUserId ?? null).toBeNull();
});

test('O1 picker options = GET eligible-owners; reason required; submit updates backend owner + audit, visible in RCC', async ({ browser }) => {
  const page = await open(browser, RCC.admin, '#/exceptions');
  await pickType(page, 'stalled_vehicle');
  const panel = page.getByTestId('owner-panel');
  await expect(panel).toBeVisible();
  await expect(page.getByTestId('owner-current')).toContainText('Unassigned');
  await expect(page.getByTestId('owner-choice')).toBeVisible();
  await shot(page, 'O1-1-owner-panel-unassigned');

  // (1) Picker options exactly match the API list (same actor), in the order returned.
  const elig = await api('GET', `/v1/exceptions/${caseId}/eligible-owners`, ID.oakAdmin);
  expect(elig.status).toBe(200);
  const apiIds: string[] = elig.body.eligibleOwners.map((o: any) => o.userId);
  const uiIds = (await page.getByTestId('owner-choice').locator('option').evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value))).filter(Boolean);
  const listedIds = await page.getByTestId('eligible-owner').evaluateAll((els) => els.map((e) => e.getAttribute('data-user-id')));
  rec({ check: 'O1 picker options vs eligible-owners API', expected: apiIds, actual: { selectOptions: uiIds, listItems: listedIds } });
  expect(uiIds).toEqual(apiIds);
  expect(listedIds).toEqual(apiIds);
  for (const g of ['33333333-3333-4333-8333-333333333306', '33333333-3333-4333-8333-333333333307']) expect(uiIds).not.toContain(g); // seeded guardians

  // (2) Reason is required: with an owner chosen and an empty / blank reason nothing can be sent.
  const target = ID.proposer;
  expect(apiIds).toContain(target);
  await page.getByTestId('owner-choice').selectOption(target);
  await expect(page.getByTestId('owner-assign')).toBeDisabled();
  await expect(page.getByTestId('owner-block')).toBeVisible();
  const blockEmpty = await page.getByTestId('owner-block').innerText();
  await page.getByTestId('owner-reason').fill('   ');
  await expect(page.getByTestId('owner-assign')).toBeDisabled();
  const blockBlank = await page.getByTestId('owner-block').innerText();
  rec({ check: 'O1 reason required (empty, blank)', expected: 'assign disabled + visible block', actual: { blockEmpty, blockBlank } });
  expect(`${blockEmpty} ${blockBlank}`).toMatch(/REASON/i);
  await shot(page, 'O1-2-reason-required-blocked');
  // Server agrees (the UI never sends it; checked directly): blank reason -> 422 REASON_REQUIRED.
  const v0 = (await api('GET', `/v1/exceptions/${caseId}`, ID.creator)).body.version;
  const blank = await api('POST', `/v1/exceptions/${caseId}/owner`, ID.oakAdmin, { expectedVersion: v0, ownerUserId: target, reason: '  ' });
  expect(blank.status).toBe(422);
  expect(blank.body.code).toBe('REASON_REQUIRED');
  const assignAuditsBefore = Number((await read(`SELECT COUNT(*) AS c FROM audit_event WHERE entity_id = ? AND action = 'exception_owner_assign'`, [caseId]))[0].c);
  expect(assignAuditsBefore).toBe(0);

  // (3) Free-text reason, submit.
  await page.getByTestId('owner-reason').fill(REASON);
  await expect(page.getByTestId('owner-assign')).toBeEnabled();
  await page.getByTestId('owner-assign').click();
  await expect(page.getByTestId('owner-result')).toContainText(target);
  await expect(page.getByTestId('owner-result')).toContainText('previous owner none');
  await shot(page, 'O1-3-owner-assigned-result');

  // Backend: owner, version, audit (actor, reason, before/after) and event.
  const g = await api('GET', `/v1/exceptions/${caseId}`, ID.creator);
  expect(g.body.ownerUserId).toBe(target);
  expect(g.body.version).toBe(v0 + 1);
  const audits = await read(`SELECT actor_id, reason, before_state, after_state, outcome FROM audit_event WHERE entity_id = ? AND action = 'exception_owner_assign'`, [caseId]);
  const ev = await read(`SELECT COUNT(*) AS c FROM outbox_event WHERE aggregate_id = ? AND event_type = 'exception.owner_assigned'`, [caseId]);
  rec({ check: 'O1 backend after submit', expected: { owner: target, audit: { actor: ID.oakAdmin, reason: REASON }, events: 1 }, actual: { owner: g.body.ownerUserId, ownerName: g.body.ownerName, audits, events: ev[0].c } });
  expect(audits).toHaveLength(1);
  expect(audits[0].actor_id).toBe(ID.oakAdmin);
  expect(audits[0].reason).toBe(REASON);
  expect(String(audits[0].after_state).replace(/"/g, '')).toBe(target);
  expect(audits[0].before_state ?? null).toBeNull();
  expect(Number(ev[0].c)).toBe(1);

  // Visible after a reload: current owner + the server audit row with the reason.
  await page.reload();
  await pickType(page, 'stalled_vehicle');
  await expect(page.getByTestId('owner-current')).toContainText(g.body.ownerName ?? target);
  const auditRow = page.locator('[data-testid="audit-row"][data-action="exception_owner_assign"]');
  const auditVisible = await auditRow.count();
  rec({ check: 'O1 RCC audit strip after reload', expected: '>=1 exception_owner_assign row with the reason', actual: { rows: auditVisible, text: auditVisible ? await auditRow.first().innerText() : null } });
  await expect(auditRow.first()).toContainText(REASON);
  await shot(page, 'O1-4-after-reload-owner-and-audit');

  // Reassign through the picker to someone else, then check the audit before/after.
  const second = apiIds.find((x) => x !== target && x !== ID.oakAdmin)!;
  await page.getByTestId('owner-choice').selectOption(second);
  await page.getByTestId('owner-reason').fill(`${REASON} (reassign)`);
  await page.getByTestId('owner-assign').click();
  await expect(page.getByTestId('owner-result')).toContainText(`previous owner ${target}`);
  const audits2 = await read(`SELECT before_state, after_state, reason FROM audit_event WHERE entity_id = ? AND action = 'exception_owner_assign' ORDER BY state_version`, [caseId]);
  expect(audits2).toHaveLength(2);
  expect(String(audits2[1].before_state).replace(/"/g, '')).toBe(target);
  expect(String(audits2[1].after_state).replace(/"/g, '')).toBe(second);
  await shot(page, 'O1-5-reassigned');
});

test('O2 rcc_operator (userOakRcc, not elevated) sees the owner read-only; no picker', async ({ browser }) => {
  const page = await open(browser, RCC.oakrcc, '#/exceptions');
  await pickType(page, 'stalled_vehicle');
  await expect(page.getByTestId('owner-read-only')).toBeVisible();
  await expect(page.getByTestId('owner-choice')).toHaveCount(0);
  await expect(page.getByTestId('owner-assign')).toHaveCount(0);
  const deny = await api('GET', `/v1/exceptions/${caseId}/eligible-owners`, ID.oakRcc);
  expect(deny.status).toBe(403);
  expect(deny.body.code).toBe('ROLE_DENIED');
  await shot(page, 'O2-oakrcc-owner-read-only');
});

test('V1 VISIT_DISASSOCIATED from the server is shown as visit-observation disassociation, not exception resolution', async ({ browser }) => {
  // Visit created and disassociated through the API (POST /visits/{id}/resolve unknown:true).
  const v = await api('POST', '/v1/visits', ID.rccOnly, { sessionId: SESSION, laneId: 'lane-1', vehicleId: VEHICLE, studentIds: [], queueImmediately: false });
  expect(v.status, JSON.stringify(v.body)).toBe(201);
  visitId = v.body.visitId;
  const d = await api('POST', `/v1/visits/${visitId}/resolve`, ID.rccOnly, { expectedVersion: v.body.version, unknown: true });
  expect(d.status, JSON.stringify(d.body)).toBe(200);
  expect(d.body.disassociated).toBe(true);
  const state = d.body.state;
  rec({ check: 'V1 visit after disassociation', actual: { state, disassociated: d.body.disassociated } });

  const page = await open(browser, RCC.oakrcc, '');
  const card = page.getByTestId(`visit-${visitId}`);
  await expect(card).toBeVisible({ timeout: 30_000 });
  await shot(page, 'V1-1-live-disassociated-visit');
  const box = card.locator('input[type="checkbox"]');
  if ((await box.count()) === 0) {
    rec({ check: 'V1 batch attempt via RCC', result: 'not-run', why: `visit state ${state} has no selection checkbox in RCC (only queued visits are selectable)` });
    test.skip(true, `RCC offers no batch selection for a ${state} visit`);
  }
  const signals0 = Number((await read(`SELECT COUNT(*) AS c FROM signal_command`))[0].c);
  const batches0 = Number((await read(`SELECT COUNT(*) AS c FROM batch WHERE session_id = ?`, [SESSION]))[0].c);
  await box.check();
  await page.getByRole('button', { name: 'Create + lock batch' }).click();
  const shown = page.getByText(/VISIT_DISASSOCIATED/).first();
  await expect(shown).toBeVisible();
  const body = await page.locator('body').innerText();
  const lines = body.split('\n').filter((l) => /VISIT_DISASSOCIATED|disassociat/i.test(l));
  rec({ check: 'V1 RCC text for 409 VISIT_DISASSOCIATED', expected: 'visit disassociation, explicitly not an exception resolution; no "exception resolved"', actual: lines });
  expect(lines.join(' ')).toMatch(/not an exception resolution/i);
  expect(lines.join(' ')).not.toMatch(/exception (was |is |has been )?resolved\b(?! )/i);
  await shot(page, 'V1-2-rcc-visit-disassociated-block');
  // Backend: nothing batched, no signal command.
  expect(Number((await read(`SELECT COUNT(*) AS c FROM batch WHERE session_id = ?`, [SESSION]))[0].c)).toBe(batches0);
  expect(Number((await read(`SELECT COUNT(*) AS c FROM signal_command`))[0].c)).toBe(signals0);
  expect(Number((await read(`SELECT COUNT(*) AS c FROM visit_disassociation WHERE visit_id = ?`, [visitId]))[0].c)).toBe(1);
});
