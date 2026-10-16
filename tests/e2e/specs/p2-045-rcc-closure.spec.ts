/**
 * TASK-P2-045 — Integrated RCC UI against the real cloud-api (QA stack, not the demo).
 *
 * Stack (see evidence COMMANDS.md): tests/e2e/helpers/p2045-stack.mts serves buildApp on
 * E2E_P2045_API (default http://127.0.0.1:4070) over a fresh sql.js file, plus a QA-only
 * fixture side port (default 4074; read-only SELECT + "visits exited" which has no API route).
 * Four RCC Vite instances, one per signed synthetic actor (no role switcher):
 *   admin    5199  userOakAdmin (seeded school_admin)
 *   proposer 5201  QA exception_operator ...404503
 *   reviewer 5202  QA exception_operator ...404504
 *   oakrcc   5203  userOakRcc (rcc_operator+pickup_staff, NOT elevated)
 * RCC operates on the seeded Oak Enhanced session (its picker prefers it).
 *
 * Asserts visible UI AND backend state. Oracles: RG016 doc + OpenAPI. Synthetic only.
 */
import { test, expect, type Page, type Browser } from '@playwright/test';
import { createHmac, randomUUID } from 'node:crypto';
import path from 'node:path';

const API = process.env.E2E_P2045_API ?? 'http://127.0.0.1:4070';
const FIX = process.env.E2E_P2045_FIXTURE ?? 'http://127.0.0.1:4074';
const RCC = {
  admin: process.env.E2E_P2045_RCC_ADMIN ?? 'http://127.0.0.1:5199',
  proposer: process.env.E2E_P2045_RCC_PROPOSER ?? 'http://127.0.0.1:5201',
  reviewer: process.env.E2E_P2045_RCC_REVIEWER ?? 'http://127.0.0.1:5202',
  oakrcc: process.env.E2E_P2045_RCC_OAKRCC ?? 'http://127.0.0.1:5203',
};
const SHOTS = process.env.E2E_SHOTS_DIR ?? path.resolve(__dirname, '../../../evidence/test-runs/2026-10-09-p2-045/screenshots'); // P2-057: overridable

const SCHOOL = '22222222-2222-4222-8222-222222222201';
const SESSION = 'bbbb2222-2222-4222-8222-222222222201';
const JORDAN_DISMISSAL = 'bbbb2222-2222-4222-8222-222222222221';
const VEHICLE = '66666666-6666-4666-8666-666666666601';
const ID = {
  oakAdmin: '33333333-3333-4333-8333-333333333304',
  oakRcc: '33333333-3333-4333-8333-333333333301',
  proposer: '33333333-3333-4333-8333-333333404503',
  reviewer: '33333333-3333-4333-8333-333333404504',
  creator: '33333333-3333-4333-8333-333333404505',
  owner: '33333333-3333-4333-8333-333333404506',
  rccOnly: '33333333-3333-4333-8333-333333404507',
  pickupOnly: '33333333-3333-4333-8333-333333404508',
  heldStaff: '33333333-3333-4333-8333-333333404509',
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
      authorization: `Bearer ${mint(actor)}`,
      'x-school-id': SCHOOL,
      'idempotency-key': randomUUID(),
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
async function shot(page: Page, name: string) {
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
}
async function open(browser: Browser, base: string, hash: string): Promise<Page> {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`${base}/${hash}`);
  return page;
}
async function pickType(page: Page, type: string) {
  await page.getByLabel('Type').selectOption(type);
  await expect(page.getByTestId('exception-detail')).toBeVisible();
}

const C: Record<string, string> = {};
let visitId = '';

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  // All setup through the API with distinct QA identities.
  const v = await api('POST', '/v1/visits', ID.rccOnly, { sessionId: SESSION, laneId: 'L1', vehicleId: VEHICLE, studentIds: [], queueImmediately: false });
  expect(v.status, JSON.stringify(v.body)).toBe(201);
  visitId = v.body.visitId;
  const mk = async (type: string, extra: Record<string, unknown> = {}) => {
    const r = await api('POST', '/v1/exceptions', ID.creator, { sessionId: SESSION, type, severity: 'high', reason: `P2-045 UI ${type}`, ownerUserId: ID.owner, ...extra });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.exceptionId as string;
  };
  C.b1 = await mk('staff_disagreement');
  C.mismatched = await mk('mismatched_tag_plate', { visitId });
  C.blocked = await mk('duplicate_active_visit');
  C.unsupported = await mk('overtaking');
});

test('7a disassociation wording: visit observation, not exception resolution; case stays open (backend)', async ({ browser }) => {
  const page = await open(browser, RCC.proposer, '#/exceptions');
  await pickType(page, 'mismatched_tag_plate');
  await expect(page.getByTestId('approved-action')).toBeVisible();
  await expect(page.getByTestId('disassociate-note')).toContainText(/not exception resolution/i);
  await shot(page, '7a-1-mismatched-before');
  await page.getByTestId('disassociate-visit').click();
  const text = page.getByTestId('visit-disassociated');
  await expect(text).toBeVisible();
  await expect(text).toContainText('Visit observation disassociated');
  await expect(text).toContainText('The exception is not resolved');
  await expect(text).not.toContainText(/exception (was |is )?resolved\b(?! )/i);
  await expect(page.getByTestId('case-status')).not.toHaveText(/resolved/i);
  await shot(page, '7a-2-mismatched-disassociated');
  const g = await api('GET', `/v1/exceptions/${C.mismatched}`, ID.creator);
  expect(g.body.status).not.toBe('resolved');
  expect(g.body.visitDisassociation?.visitId).toBe(visitId);
  expect(g.body.visitDisassociation?.resolvesException).toBe(false);
  const rows = await read(`SELECT COUNT(*) AS c FROM visit_disassociation WHERE visit_id = ?`, [visitId]);
  expect(Number(rows[0].c)).toBe(1);
  // Batching the disassociated visit is refused (API, then shown as a reason by RCC copy).
  const b = await api('POST', '/v1/batches', ID.rccOnly, { sessionId: SESSION, laneId: 'L1', visitIds: [visitId] });
  expect(b.status).toBe(409);
  expect(b.body.code).toBe('VISIT_DISASSOCIATED');
});

test('7b blocked reasons visible: blocked C3 action and unsupported type', async ({ browser }) => {
  const page = await open(browser, RCC.proposer, '#/exceptions');
  await pickType(page, 'duplicate_active_visit');
  await expect(page.getByTestId('resolution-code')).toContainText('RESOLUTION_ACTION_BLOCKED');
  await expect(page.getByTestId('resolution-blocked')).toContainText('WORKFLOW_MISSING');
  await shot(page, '7b-1-blocked-duplicate');
  await pickType(page, 'overtaking');
  await expect(page.getByTestId('resolution-unavailable')).toContainText('RESOLUTION_NOT_ALLOWED');
  await shot(page, '7b-2-unsupported-overtaking');
  const g = await api('GET', `/v1/exceptions/${C.blocked}`, ID.creator);
  expect(g.body.allowedResolutions).toEqual([]);
  expect(g.body.resolutionActions[0].status).toBe('blocked');
});

test('7c propose (exception_operator) -> approve (different person) -> new proposal invalidates (UI + backend)', async ({ browser }) => {
  const prop = await open(browser, RCC.proposer, '#/exceptions');
  await pickType(prop, 'staff_disagreement');
  await prop.getByTestId('proposal-choice').selectOption('disassociate_false_observation');
  await prop.getByTestId('propose-resolution').click();
  await expect(prop.getByTestId('resolve-phase')).toContainText(/revision 1/);
  // Proposer cannot approve own proposal: blocked reason visible, button disabled.
  await expect(prop.getByTestId('approval-block')).toContainText(/proposer|SELF_APPROVAL/i);
  await expect(prop.getByTestId('approve-secondary')).toBeDisabled();
  await shot(prop, '7c-1-proposer-stored-self-approval-blocked');
  let rev = await api('GET', `/v1/exceptions/${C.b1}/secondary-review`, ID.reviewer);
  expect(rev.body.currentProposal.revision).toBe(1);
  expect(rev.body.currentProposal.proposerUserId).toBe(ID.proposer);
  const p1 = rev.body.currentProposal.proposalId;

  const revw = await open(browser, RCC.reviewer, '#/exceptions');
  await pickType(revw, 'staff_disagreement');
  await expect(revw.getByTestId('approve-secondary')).toBeEnabled();
  await revw.getByTestId('approve-secondary').click();
  await expect(revw.getByTestId('resolve-phase')).toContainText(/does not authorize resolution/);
  await expect(revw.getByTestId('approval-row').first()).toHaveAttribute('data-valid', 'true');
  await shot(revw, '7c-2-reviewer-approved');
  rev = await api('GET', `/v1/exceptions/${C.b1}/secondary-review`, ID.reviewer);
  expect(rev.body.approvals).toHaveLength(1);
  expect(rev.body.approvals[0].reviewerUserId).toBe(ID.reviewer);
  expect(rev.body.approvals[0].valid).toBe(true);
  expect(rev.body.approvedForCurrentRevision).toBe(true);
  expect(rev.body.authorizesResolution).toBe(false);

  // New proposal from the proposer screen supersedes; approval invalidated.
  await prop.reload();
  await pickType(prop, 'staff_disagreement');
  await prop.getByTestId('proposal-choice').selectOption('reconcile_duplicate_visit');
  await prop.getByTestId('propose-resolution').click();
  await expect(prop.getByTestId('resolve-phase')).toContainText(/superseded/);
  await shot(prop, '7c-3-proposer-superseded');
  await revw.reload();
  await pickType(revw, 'staff_disagreement');
  await expect(revw.getByTestId('approval-row').first()).toHaveAttribute('data-valid', 'false');
  await expect(revw.getByTestId('review-summary')).toContainText('No independent valid approval');
  await shot(revw, '7c-4-reviewer-approval-invalidated');
  rev = await api('GET', `/v1/exceptions/${C.b1}/secondary-review`, ID.reviewer);
  expect(rev.body.currentProposal.revision).toBe(2);
  expect(rev.body.approvals[0].valid).toBe(false);
  expect(rev.body.approvals[0].invalidatedAt).toBeTruthy();
  const stale = await api('POST', `/v1/exceptions/${C.b1}/secondary-approvals`, ID.reviewer, { expectedVersion: rev.body.caseVersion, proposalId: p1 });
  expect(stale.status).toBe(409);
  expect(stale.body.code).toBe('PROPOSAL_SUPERSEDED');
  const g = await api('GET', `/v1/exceptions/${C.b1}`, ID.creator);
  expect(g.body.status).not.toBe('resolved');
});

test('7d close/reopen: non-admin blocked; server reasons shown; close -> reopen -> re-close (UI + backend)', async ({ browser }) => {
  // userOakRcc (rcc_operator) sees close blocked; no request sent.
  const rcc = await open(browser, RCC.oakrcc, '#/admin');
  await expect(rcc.getByTestId('session-close-block')).toBeVisible();
  await expect(rcc.getByTestId('close-session')).toBeDisabled();
  await expect(rcc.getByTestId('reopen-session')).toBeDisabled();
  await shot(rcc, '7d-1-oakrcc-close-blocked');

  const admin = await open(browser, RCC.admin, '#/admin');
  await expect(admin.getByTestId('session-version')).toContainText('Session active');
  const fill = async () => {
    await expect(admin.getByTestId('session-version')).toContainText('server version');
    await expect(admin.getByTestId('close-acks')).toBeVisible();
    await expect(admin.getByTestId(`ack-reason-${C.b1}`)).toBeVisible();
    await admin.getByTestId('recon-id').fill(randomUUID());
    for (const id of Object.values(C)) {
      const reason = admin.getByTestId(`ack-reason-${id}`);
      if (await reason.count()) {
        // P2-085 drift: P2-065a/P2-070 made the acknowledgement fields free text (<=500 chars) (test-only fix).
        const isSelect = await reason.evaluate((el) => el.tagName === 'SELECT');
        if (isSelect) {
          await reason.selectOption({ index: 1 });
          await admin.getByTestId(`ack-followup-${id}`).selectOption({ index: 1 });
        } else {
          await reason.fill('P2-085 synthetic: awaiting office follow-up');
          await admin.getByTestId(`ack-followup-${id}`).fill('P2-085 synthetic: next school day');
        }
      }
    }
  };
  // Jordan is ready_for_pickup -> DISPOSITION_INCOMPLETE shown.
  await fill();
  await admin.getByTestId('close-session').click();
  await expect(admin.getByTestId('session-result')).toContainText('A student has no terminal disposition yet.');
  await shot(admin, '7d-2-admin-disposition-incomplete');
  expect((await read(`SELECT status FROM dismissal_session WHERE id = ?`, [SESSION]))[0].status).toBe('active');

  // Hold Jordan through the API with named staff (pickup_staff QA identity).
  const d = (await read(`SELECT version FROM student_dismissal WHERE id = ?`, [JORDAN_DISMISSAL]))[0];
  const hold = await api('POST', `/v1/dismissals/${JORDAN_DISMISSAL}/hold`, ID.pickupOnly, { expectedVersion: Number(d.version), reason: 'P2-045 hold', responsibleStaffId: ID.heldStaff });
  expect(hold.status, JSON.stringify(hold.body)).toBe(200);
  await admin.reload();
  await fill();
  await admin.getByTestId('close-session').click();
  await expect(admin.getByTestId('session-result')).toContainText('not exited or cancelled');
  await shot(admin, '7d-3-admin-reconciliation-incomplete');
  expect((await read(`SELECT status FROM dismissal_session WHERE id = ?`, [SESSION]))[0].status).toBe('active');

  // FIXTURE (no API route): session visits exited / batches closed.
  await fetch(`${FIX}/qa/visits-exited`, { method: 'POST', body: JSON.stringify({ sessionId: SESSION }) });
  await admin.reload();
  await expect(admin.getByTestId('close-acks')).toBeVisible();
  await fill();
  await expect(admin.getByTestId('close-session')).toBeEnabled();
  await admin.getByTestId('close-session').click();
  await expect(admin.getByTestId('session-result')).toContainText('Session closed');
  await expect(admin.getByTestId('session-result')).toContainText('No hold was cleared and no student was marked collected');
  await shot(admin, '7d-4-admin-closed');
  const reports1 = await read(`SELECT * FROM session_closure_report WHERE session_id = ? ORDER BY created_at`, [SESSION]);
  expect(reports1).toHaveLength(1);
  const report1 = JSON.stringify(reports1[0]);
  expect((await read(`SELECT status FROM dismissal_session WHERE id = ?`, [SESSION]))[0].status).toBe('closed');
  expect((await read(`SELECT state FROM student_dismissal WHERE id = ?`, [JORDAN_DISMISSAL]))[0].state).toBe('held');
  for (const id of Object.values(C)) {
    const g = await api('GET', `/v1/exceptions/${id}`, ID.creator);
    if (id !== C.mismatched) expect(g.body.status).not.toBe('resolved');
  }
  const acks = JSON.parse(reports1[0].report_json).acknowledgements;
  expect(acks.length).toBeGreaterThanOrEqual(3);
  for (const a of acks) {
    expect(a.acknowledgingActorId).toBe(ID.oakAdmin);
    expect([a.clearsHold, a.resolvesCase, a.marksCollected]).toEqual([false, false, false]);
  }
  const signalsBefore = (await read(`SELECT COUNT(*) AS c FROM signal_command`))[0].c;

  // Reopen.
  await admin.reload();
  await expect(admin.getByTestId('session-version')).toContainText('Session closed');
  await admin.getByTestId('reopen-reason').selectOption({ index: 1 });
  await admin.getByTestId('reopen-session').click();
  await expect(admin.getByTestId('session-result')).toContainText('Session reopened');
  await expect(admin.getByTestId('session-result')).toContainText('Commands not replayed, authorizations not restored, handoff status unchanged');
  await shot(admin, '7d-5-admin-reopened');
  expect((await read(`SELECT status FROM dismissal_session WHERE id = ?`, [SESSION]))[0].status).toBe('reopened');
  expect(JSON.stringify((await read(`SELECT * FROM session_closure_report WHERE session_id = ? ORDER BY created_at`, [SESSION]))[0])).toBe(report1);
  expect((await read(`SELECT state FROM student_dismissal WHERE id = ?`, [JORDAN_DISMISSAL]))[0].state).toBe('held');
  expect((await read(`SELECT COUNT(*) AS c FROM signal_command`))[0].c).toBe(signalsBefore);
  expect(Number((await read(`SELECT COUNT(*) AS c FROM audit_event WHERE action = 'session_reopen' AND entity_id = ?`, [SESSION]))[0].c)).toBe(1);

  // Re-close -> new report; first report unchanged.
  await admin.reload();
  await fill();
  await admin.getByTestId('close-session').click();
  await expect(admin.getByTestId('session-result')).toContainText('Session closed');
  await shot(admin, '7d-6-admin-reclosed');
  const reports2 = await read(`SELECT * FROM session_closure_report WHERE session_id = ? ORDER BY created_at`, [SESSION]);
  expect(reports2).toHaveLength(2);
  expect(JSON.stringify(reports2[0])).toBe(report1);
  expect(reports2[1].id).not.toBe(reports2[0].id);
  await expect(admin.getByTestId('session-result')).toContainText(reports2[1].id);
});
