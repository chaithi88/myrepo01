// @vitest-environment node
/**
 * TASK-P2-096 real-API tests (cloud-api at main 1fe6030). In-process cloud-api (buildApp +
 * in-memory sql.js + synthetic seed) on 127.0.0.1 with an OS-assigned port (never 4000 or 5173).
 * The RCC CloudApiClient signs synthetic Bearer tokens and sends X-School-Id.
 *
 * Test-local synthetic rows are inserted directly. userOakRcc keeps its seeded roles
 * (rcc_operator + pickup_staff). No guardian-only route and no guardian-arrival route is called:
 * the guardian visit_party row is inserted test-locally. Exception resolve is never called.
 * Calls marked TEST-ONLY are raw calls the RCC UI never makes (e.g. reserve/commit; the RCC does
 * not reserve or commit a release).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { openCloudDb, type DbClient } from '../../../services/cloud-api/src/db/client.js';
import { seedSyntheticFixture } from '../../../services/cloud-api/src/db/seed.js';
import { IDS } from '../../../services/cloud-api/src/db/ids.js';
import { buildApp } from '../../../services/cloud-api/src/app.js';
import { CloudApiClient, CloudApiError } from '../src/api/client.js';
import type { BatchDto, DismissalDto, SessionDto, SessionSnapshotDto, VisitDto } from '../src/api/types.js';
import { BatchCard } from '../src/components/BatchCard.js';
import { ExceptionCaseDetail } from '../src/components/ExceptionCaseDetail.js';
import { LiveHeader } from '../src/components/LiveHeader.js';
import { ScreenStateBanner } from '../src/components/ScreenStateBanner.js';
import { VisitCard } from '../src/components/VisitCard.js';
import { dismissalOutcomeView, formatOutcomeSummary } from '../src/lib/dismissalOutcome.js';
import { apiExceptionToView } from '../src/lib/exceptions.js';
import { buildDismissalHoldBody } from '../src/lib/holdBody.js';
import { handoffOrBlock } from '../src/lib/handoffBlock.js';
import { HOLD_READ_ONLY_NOTE, holdView } from '../src/lib/holdVisibility.js';
import { classifyLiveError } from '../src/lib/liveErrorClass.js';
import { isSnapshotAgeStale, shouldShowStaleBanner } from '../src/lib/freshness.js';
import { liveHighImpactDisabled, resolveScreenState } from '../src/lib/screenState.js';
import { NAMED_REVIEWER_NOT_APPROVAL, approvalStatusText, planResolutionProposal, planSecondaryApproval } from '../src/lib/secondaryApproval.js';
import { explainServerCode } from '../src/lib/serverCodes.js';
import { REOPEN_REASONS, explainSessionError, planSessionClose, planSessionReopen } from '../src/lib/sessionClose.js';
import { remainingStudentsFromError } from '../src/lib/remainingStudents.js';
import { unusedSchoolDate } from './unusedSchoolDate.js';
import { settleProvisionedRoster } from './rosterSetup.js';

const OP_PROPOSER = '33333333-3333-4333-8333-333333339601'; // exception_operator (test-local)
const OP_NAMED = '33333333-3333-4333-8333-333333339602'; // exception_operator, named reviewer (test-local)
const GUARDIAN = '33333333-3333-4333-8333-333333339603'; // synthetic guardian (test-local relationship)
const HOLD_STAFF = '33333333-3333-4333-8333-333333339604'; // pickup_staff (test-local)
const RECON = '0f0f0f0f-0000-4000-8000-000000009601';

let db: DbClient;
let app: Awaited<ReturnType<typeof buildApp>>;
let baseUrl = '';
let port = 0;

type Call = { method: string; url: string; body: unknown };
const calls: Call[] = [];
const realFetch = globalThis.fetch;

function as(actorId: string): CloudApiClient {
  return new CloudApiClient({ baseUrl, actorId, schoolId: IDS.schoolOak });
}

async function rolesOf(c: CloudApiClient): Promise<string[]> {
  const me = await c.me();
  return me.memberships.find((m) => m.schoolId === IDS.schoolOak)?.roles ?? [];
}

async function insertUser(id: string, name: string, roles: string[] | null) {
  await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`, [id, name, `${id.slice(-8)}@synthetic.invalid`]);
  if (roles) {
    await db.run(
      `INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`,
      [randomUUID(), IDS.tenant, IDS.schoolOak, id, JSON.stringify(roles)],
    );
  }
}

async function apiError(p: Promise<unknown>): Promise<CloudApiError> {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(CloudApiError);
  return err as CloudApiError;
}

async function serverSession(c: CloudApiClient, sessionId: string): Promise<SessionDto> {
  const row = (await c.listSessions()).sessions.find((s) => s.sessionId === sessionId);
  if (!row) throw new Error('session not listed');
  return row;
}

async function newStandardSession(): Promise<string> {
  const admin = as(IDS.userOakAdmin);
  const created = await admin.createSession({
    schoolId: IDS.schoolOak,
    schoolDate: unusedSchoolDate(),
    mode: 'STANDARD',
    policyRevision: 1,
  });
  await admin.startSession(created.sessionId, created.version);
  return created.sessionId;
}

async function insertVisit(sessionId: string, students: string[], lane = 'L1'): Promise<string> {
  const id = randomUUID();
  await db.run(
    `INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version)
     VALUES (?, ?, ?, ?, ?, NULL, NULL, 'queued', 1)`,
    [id, IDS.tenant, IDS.schoolOak, sessionId, lane],
  );
  for (const s of students) await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [id, s]);
  return id;
}

async function insertDismissal(sessionId: string, studentId: string, visitId: string | null, state: string): Promise<string> {
  await db.run(`DELETE FROM student_dismissal WHERE session_id = ? AND student_id = ?`, [sessionId, studentId]);
  const id = randomUUID();
  await db.run(
    `INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
    [id, IDS.tenant, IDS.schoolOak, sessionId, studentId, visitId, state],
  );
  return id;
}

function render(el: Parameters<typeof renderToStaticMarkup>[0]): { html: string; calls: number } {
  const before = calls.length;
  const html = renderToStaticMarkup(el);
  return { html, calls: calls.length - before };
}

const noop = () => undefined;
function batchCard(batch: BatchDto, visits: VisitDto[], dismissals: DismissalDto[], highImpactDisabled: boolean) {
  return createElement(BatchCard, {
    batch,
    visits,
    dismissals,
    actionPhase: 'idle',
    highImpactDisabled,
    onStage: noop,
    onAuthorizeExit: noop,
    onHoldBatch: noop,
    onHoldDismissal: noop,
    onRetainDismissal: noop,
    onAdvanceDismissal: noop,
    onDemoStale: noop,
  });
}

/** Display-only BatchDto for rendering a batch row around a real visit (never sent). */
function displayBatch(sessionId: string, visitIds: string[]): BatchDto {
  return { batchId: randomUUID(), sessionId, schoolId: IDS.schoolOak, laneId: 'L1', state: 'locked', version: 1, visitIds };
}

function buttons(html: string): Array<{ label: string; disabled: boolean }> {
  return [...html.matchAll(/<button([^>]*)>([^<]*)<\/button>/g)].map((m) => ({
    label: m[2]!.trim(),
    disabled: /\sdisabled=""/.test(m[1]!),
  }));
}

const MUTATING = (c: Call) => c.method !== 'GET';

beforeAll(async () => {
  db = await openCloudDb({ filePath: null, seed: seedSyntheticFixture });
  await insertUser(OP_PROPOSER, 'P2-096 Operator Proposer', ['exception_operator']);
  await insertUser(OP_NAMED, 'P2-096 Named Reviewer', ['exception_operator']);
  await insertUser(HOLD_STAFF, 'P2-096 Hold Staff', ['pickup_staff']);
  await insertUser(GUARDIAN, 'P2-096 Guardian', null);
  await db.run(
    `INSERT INTO guardian_student_relationship (id, tenant_id, school_id, guardian_user_id, student_id, source, permissions_json, effective_from, effective_to, restriction_ref)
     VALUES (?, ?, ?, ?, ?, 'school_roster', ?, '2026-09-01T00:00:00.000Z', NULL, NULL)`,
    [randomUUID(), IDS.tenant, IDS.schoolOak, GUARDIAN, IDS.studentJordan, JSON.stringify(['view_today', 'create_delegation'])],
  );
  app = await buildApp(db);
  await app.listen({ host: '127.0.0.1', port: 0 });
  port = (app.server.address() as AddressInfo).port;
  baseUrl = `http://127.0.0.1:${port}`;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    calls.push({ method: (init?.method ?? 'GET').toUpperCase(), url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    return realFetch(input, init);
  }) as typeof fetch;
});

afterAll(async () => {
  globalThis.fetch = realFetch;
  await app?.close();
  await db?.close();
});

describe('P2-096 real cloud-api: harness', () => {
  it('ephemeral port (not 4000/5173); userOakRcc keeps its seeded roles and is not an exception_operator', async () => {
    expect(port).toBeGreaterThan(0);
    expect([4000, 5173]).not.toContain(port);
    const roles = await rolesOf(as(IDS.userOakRcc));
    expect(roles.sort()).toEqual(['pickup_staff', 'rcc_operator']);
    expect(roles).not.toContain('exception_operator');
    expect(roles).not.toContain('school_admin');
  });
});

describe('P2-096 area 1: guardian Enhanced pickup, no delegation (partyType only)', () => {
  it('live, outcome and handoff surfaces agree; nothing assumes a delegation id; Standard/Enhanced labels only', async () => {
    const rcc = as(IDS.userOakRcc);
    const sessionId = IDS.sessionOakEnhanced;
    const visitId = await insertVisit(sessionId, [IDS.studentJordan]);
    const dismissalId = await insertDismissal(sessionId, IDS.studentJordan, visitId, 'ready_for_pickup');
    // Test-local guardian party row (no guardian-arrival route is called) + driver verification.
    await db.run(
      `INSERT INTO visit_party (id, tenant_id, school_id, visit_id, student_id, guardian_user_id, delegation_id, actor_id, actor_role, source)
       VALUES (?, ?, ?, ?, ?, ?, NULL, ?, 'pickup_staff', 'checkpoint_confirm')`,
      [randomUUID(), IDS.tenant, IDS.schoolOak, visitId, IDS.studentJordan, GUARDIAN, IDS.userOakRcc],
    );
    // NF-14 / PF-2 (CHANDRA_DECISIONS_2026-11-07 items 12 and 5): person_ref must be the
    // validated pickup-person identity on the visit (guardian user id), never a placeholder.
    await db.run(
      `INSERT INTO driver_verification (id, visit_id, verifier_user_id, method, person_ref, authorization_revision) VALUES (?, ?, ?, 'staff_visual_id', ?, 1)`,
      [randomUUID(), visitId, IDS.userOakVerifier, GUARDIAN],
    );
    const delegationsBefore = JSON.stringify(await db.all(`SELECT id, state, version FROM delegation ORDER BY id`));

    // Before any committed release: the RCC handoff path gets a 403 refusal, not a role denial.
    const refused = await apiError(handoffOrBlock(rcc, { dismissalId, version: 1 }, visitId));
    expect(refused.status).toBe(403);
    expect(refused.code).toBe('AUTHORIZATION_INVALID');
    expect(classifyLiveError(refused)).toBe('refusal');
    expect(explainServerCode(refused.code)).toMatch(/guardian or delegate party/);
    const screen = resolveScreenState({ loading: false, offline: false, denied: false, error: true, stale: false });
    expect(screen).toBe('error');
    expect(liveHighImpactDisabled({ stale: false, offline: false, screenState: screen })).toBe(false);

    // TEST-ONLY: party-neutral reserve + commit (the RCC never reserves or commits).
    const reserve = await rcc.request<Record<string, unknown>>('POST', `/v1/visits/${visitId}/students/${IDS.studentJordan}/reserve-release`, {
      body: { sessionId, edgeEpoch: 1 },
      idempotencyKey: `test-only-${randomUUID()}`,
    });
    expect(reserve.partyType).toBe('guardian');
    expect(reserve.delegationId).toBeNull();
    expect(JSON.stringify(reserve)).not.toContain(GUARDIAN);
    const commit = await rcc.request<Record<string, unknown>>('POST', `/v1/release-reservations/${String(reserve.reservationId)}/commit-consumption`, {
      body: {},
      idempotencyKey: `test-only-${randomUUID()}`,
    });
    expect(commit.partyType).toBe('guardian');
    expect(commit.delegationId).toBeNull();
    expect(commit.delegationState).toBeNull();

    // Live surface before handoff.
    const snap1 = (await rcc.getSessionSnapshot(sessionId, null)) as SessionSnapshotDto;
    const visit = snap1.visits.find((v) => v.visitId === visitId)!;
    const d1 = snap1.dismissals.find((d) => d.dismissalId === dismissalId)!;
    expect(d1.state).toBe('ready_for_pickup');

    // Handoff surface: the RCC's only handoff call sends no delegation id.
    const sentFrom = calls.length;
    const handed = await handoffOrBlock(rcc, d1, visitId);
    const handoffCall = calls.slice(sentFrom).find((c) => c.url.endsWith(`/v1/dismissals/${dismissalId}/handoff`))!;
    expect(Object.keys(handoffCall.body as object).sort()).toEqual(['expectedVersion', 'visitId']);
    expect(handed.state).toBe('release_authorized');
    expect(handed.releaseCommitId).toBe(commit.releaseCommitId);

    // Outcome + live surfaces after handoff agree with the handoff response.
    const snap2 = (await rcc.getSessionSnapshot(sessionId, null)) as SessionSnapshotDto;
    const d2 = snap2.dismissals.find((d) => d.dismissalId === dismissalId)!;
    const outcome = dismissalOutcomeView(handed);
    expect(dismissalOutcomeView(d2)).toEqual(outcome);
    expect(formatOutcomeSummary(d2)).toBe(formatOutcomeSummary(handed));
    expect(outcome.domainLabel).toBe('Release authorized');
    const v = render(createElement(VisitCard, { visit, enhanced: true, selected: false, onToggle: noop, dismissals: [d2] }));
    const b = render(batchCard(displayBatch(sessionId, [visitId]), [visit], [d2], false));
    for (const html of [v.html, b.html]) {
      expect(html).toContain(outcome.domainLabel);
      expect(html).toContain(outcome.broadLabel);
      expect(html).not.toMatch(/Delegation:/);
      expect(html).not.toContain(GUARDIAN);
    }
    expect(v.html).toContain('recorded arriving party (guardian or delegate; not shown here)');
    expect(v.calls + b.calls).toBe(0);

    // Mode label: Standard/Enhanced only.
    const header = render(createElement(LiveHeader, { schoolName: 'Oak', session: snap2.session, me: null, healthOk: true, offline: false, modeChoice: 'STANDARD', onModeChoice: noop }));
    expect(header.html).toContain('Enhanced Security Mode');
    expect(header.html).not.toMatch(/Guardian Mode|Delegat/i);

    // Physical handoff through the RCC client; outcome stays consistent.
    const physical = await rcc.confirmPhysicalHandoff(dismissalId, { expectedVersion: handed.version, releaseCommitId: handed.releaseCommitId! });
    const snap3 = (await rcc.getSessionSnapshot(sessionId, null)) as SessionSnapshotDto;
    expect(dismissalOutcomeView(snap3.dismissals.find((d) => d.dismissalId === dismissalId)!)).toEqual(dismissalOutcomeView(physical));
    expect(physical.state).toBe('handed_over');
    expect(JSON.stringify(await db.all(`SELECT id, state, version FROM delegation ORDER BY id`))).toBe(delegationsBefore);
  });
});

describe('P2-096 area 2: session close and reopen (school_admin only)', () => {
  it('VERSION_REQUIRED (planner + server), STALE_VERSION on close, reopen needs a reason (planner + server 422 REASON_REQUIRED)', async () => {
    const admin = as(IDS.userOakAdmin);
    const roles = await rolesOf(admin);
    const sessionId = await newStandardSession();
    // P2-131b R2 provisioning (setup only): settle the provisioned roster so this close is not stopped by DISPOSITION_INCOMPLETE.
    await settleProvisionedRoster(db, sessionId);
    const s0 = await serverSession(admin, sessionId);

    const noVersion = planSessionClose({ roles, sessionId, sessionStatus: s0.status, serverVersion: null, reconciliationReportId: RECON, unresolvedCaseIds: [], acknowledgements: [] });
    expect(noVersion.send).toBe(false);
    if (!noVersion.send) expect(noVersion.code).toBe('VERSION_REQUIRED');
    const vr = await apiError(admin.request('POST', `/v1/sessions/${sessionId}/close`, { body: { reconciliationReportId: RECON, unresolvedCaseAcknowledgements: [] }, idempotencyKey: `test-only-${randomUUID()}` }));
    expect([vr.status, vr.code]).toEqual([409, 'VERSION_REQUIRED']);
    expect(explainSessionError(vr.code)).toMatch(/^VERSION_REQUIRED: /);

    const plan = planSessionClose({ roles, sessionId, sessionStatus: s0.status, serverVersion: s0.version, reconciliationReportId: RECON, unresolvedCaseIds: [], acknowledgements: [] });
    if (!plan.send) throw new Error(plan.message);
    const closed = await admin.closeSession(sessionId, plan.body);
    expect(closed.session.status).toBe('closed');

    // Reopen: no reason → blocked locally; TEST-ONLY raw blank reason → 422 REASON_REQUIRED.
    const s1 = await serverSession(admin, sessionId);
    const noReason = planSessionReopen({ roles, sessionId, sessionStatus: s1.status, serverVersion: s1.version, reason: '' });
    expect(noReason.send).toBe(false);
    if (!noReason.send) expect(noReason.code).toBe('REASON_REQUIRED');
    for (const reason of ['', '   ']) {
      const e = await apiError(admin.request('POST', `/v1/sessions/${sessionId}/reopen`, { body: { expectedVersion: s1.version, reason }, idempotencyKey: `test-only-${randomUUID()}` }));
      expect([e.status, e.code]).toEqual([422, 'REASON_REQUIRED']);
    }
    const rvr = await apiError(admin.request('POST', `/v1/sessions/${sessionId}/reopen`, { body: { reason: REOPEN_REASONS[0] }, idempotencyKey: `test-only-${randomUUID()}` }));
    expect([rvr.status, rvr.code]).toEqual([409, 'VERSION_REQUIRED']);
    expect((await serverSession(admin, sessionId)).status).toBe('closed');

    const reopenPlan = planSessionReopen({ roles, sessionId, sessionStatus: s1.status, serverVersion: s1.version, reason: REOPEN_REASONS[1] });
    if (!reopenPlan.send) throw new Error(reopenPlan.message);
    await admin.reopenSession(sessionId, reopenPlan.body);

    // STALE_VERSION on close with the version loaded before close + reopen.
    const stale = await apiError(admin.closeSession(sessionId, plan.body));
    expect([stale.status, stale.code]).toEqual([409, 'STALE_VERSION']);
    expect(explainSessionError(stale.code)).toMatch(/^STALE_VERSION: /);
    expect((await serverSession(admin, sessionId)).status).toBe('reopened');

    // Non-admins are blocked by the planner (nothing sent).
    const rccRoles = await rolesOf(as(IDS.userOakRcc));
    const rccPlan = planSessionReopen({ roles: rccRoles, sessionId, sessionStatus: 'closed', serverVersion: 9, reason: REOPEN_REASONS[0] });
    expect(rccPlan.send).toBe(false);
    if (!rccPlan.send) expect(rccPlan.code).toBe('ROLE_DENIED');
  });

  it('PRD-009.2: 409 DISPOSITION_INCOMPLETE — generic message when details are absent (1fe6030); the list when Backend P2-094 sends them', async () => {
    const admin = as(IDS.userOakAdmin);
    const sessionId = await newStandardSession();
    await insertDismissal(sessionId, IDS.studentAlice, null, 'expected');
    // P2-131b R2 provisioning (setup only): leave only Alice open so the remaining list is exactly her.
    await settleProvisionedRoster(db, sessionId, [IDS.studentAlice]);
    const s = await serverSession(admin, sessionId);
    const plan = planSessionClose({ roles: await rolesOf(admin), sessionId, sessionStatus: s.status, serverVersion: s.version, reconciliationReportId: RECON, unresolvedCaseIds: [], acknowledgements: [] });
    if (!plan.send) throw new Error(plan.message);
    const err = await apiError(admin.closeSession(sessionId, plan.body));
    expect([err.status, err.code]).toEqual([409, 'DISPOSITION_INCOMPLETE']);
    expect(explainSessionError(err.code)).toBe('DISPOSITION_INCOMPLETE: A student has no terminal disposition yet.');
    if (err.details === undefined) {
      // Backend P2-094 not built (main 1fe6030): generic message only, no list.
      expect(remainingStudentsFromError(err.code, err.details)).toBeNull();
    } else {
      // Backend P2-094 present: the full contract check lives in p2096pending.realapi.test.ts (B).
      expect(remainingStudentsFromError(err.code, err.details)?.remainingStudents.map((r) => r.studentId)).toEqual([IDS.studentAlice]);
    }
  });
});

describe('P2-096 area 3: secondary review — a named reviewer is never shown as approval', () => {
  it('named reviewer, proposal, self-approval refused, approval by a different eligible person; rendered from the real review', async () => {
    const sessionId = await newStandardSession();
    const created = await as(OP_PROPOSER).createException({
      sessionId,
      type: 'staff_disagreement',
      severity: 'high',
      reason: 'Synthetic P2-096 disagreement.',
      secondaryReviewerUserId: OP_NAMED,
    });
    const exceptionId = created.exceptionId;
    const show = async (actorId: string) => {
      const c = as(actorId);
      const item = apiExceptionToView(await c.getException(exceptionId))!;
      const review = await c.getSecondaryReview(exceptionId);
      return {
        item,
        review,
        ...render(createElement(ExceptionCaseDetail, { item, roles: await rolesOf(c), actorId, disabled: false, phase: 'idle', onDisassociate: noop, review })),
      };
    };

    let view = await show(IDS.userOakAdmin);
    expect(view.item.secondaryReviewerName).toBe('P2-096 Named Reviewer');
    expect(view.html).toContain('Named reviewer: P2-096 Named Reviewer.');
    expect(view.html).toContain(NAMED_REVIEWER_NOT_APPROVAL);
    expect(view.html).not.toContain('data-testid="approval-row"');
    expect(view.html).toContain('No independent valid approval for the current revision.');
    expect(view.calls).toBe(0);

    const proposer = as(OP_PROPOSER);
    const pItem = apiExceptionToView(await proposer.getException(exceptionId))!;
    const proposePlan = planResolutionProposal({ roles: await rolesOf(proposer), type: pItem.type, exceptionId, status: pItem.status, serverVersion: pItem.version, proposedResolution: 'retain_missing_student' });
    if (!proposePlan.send) throw new Error(proposePlan.message);
    await proposer.proposeResolution(exceptionId, proposePlan.body);

    // Still no approval: naming a reviewer and storing a proposal approve nothing.
    view = await show(OP_NAMED);
    expect(view.review.approvals).toEqual([]);
    expect(view.review.approvedForCurrentRevision).toBe(false);
    expect(view.html).not.toContain('data-testid="approval-row"');

    // Self-approval: planner blocks; TEST-ONLY raw call is 403 SELF_APPROVAL_FORBIDDEN.
    const selfPlan = planSecondaryApproval({ roles: await rolesOf(proposer), actorId: OP_PROPOSER, type: pItem.type, exceptionId, status: pItem.status, ownerUserId: null, review: view.review });
    expect(selfPlan.send).toBe(false);
    const selfErr = await apiError(proposer.approveSecondary(exceptionId, { expectedVersion: view.review.caseVersion, proposalId: view.review.currentProposal!.proposalId }));
    expect([selfErr.status, selfErr.code]).toEqual([403, 'SELF_APPROVAL_FORBIDDEN']);

    // A different eligible person who is NOT the named reviewer approves (school_admin).
    const admin = as(IDS.userOakAdmin);
    const adminPlan = planSecondaryApproval({ roles: await rolesOf(admin), actorId: IDS.userOakAdmin, type: pItem.type, exceptionId, status: view.item.status, ownerUserId: view.item.ownerUserId ?? null, review: view.review });
    if (!adminPlan.send) throw new Error(adminPlan.message);
    await admin.approveSecondary(exceptionId, adminPlan.body);
    view = await show(OP_NAMED);
    const rows = view.review.approvals;
    expect(rows.map((r) => r.reviewerUserId)).toEqual([IDS.userOakAdmin]);
    expect(approvalStatusText(rows[0]!)).toMatch(/^Valid/);
    expect(view.html).toContain('Named reviewer: P2-096 Named Reviewer.');
    const ledger = view.html.match(/<ul data-testid="approval-ledger">.*?<\/ul>/)![0];
    expect(ledger).toContain(IDS.userOakAdmin);
    expect(ledger).not.toContain(OP_NAMED);

    // A new proposal invalidates the approval.
    const p2 = apiExceptionToView(await proposer.getException(exceptionId))!;
    const plan2 = planResolutionProposal({ roles: await rolesOf(proposer), type: p2.type, exceptionId, status: p2.status, serverVersion: p2.version, proposedResolution: 'reconcile_duplicate_visit' });
    if (!plan2.send) throw new Error(plan2.message);
    await proposer.proposeResolution(exceptionId, plan2.body);
    view = await show(IDS.userOakAdmin);
    expect(view.review.approvedForCurrentRevision).toBe(false);
    expect(approvalStatusText(view.review.approvals[0]!)).toMatch(/^Invalidated/);
    expect(view.html).toContain('data-valid="false"');
    expect((await admin.getException(exceptionId)).status).not.toBe('resolved');
  });
});

describe('P2-096 area 5: rcc_operator sees Hold read-only', () => {
  it('the held row shows the server reason and responsible staff, has no clear/override control, and rendering sends nothing', async () => {
    const rcc = as(IDS.userOakRcc);
    const sessionId = await newStandardSession();
    const visitId = await insertVisit(sessionId, [IDS.studentAlice]);
    const dismissalId = await insertDismissal(sessionId, IDS.studentAlice, visitId, 'ready_for_pickup');
    const built = buildDismissalHoldBody({ expectedVersion: 1, reason: 'Office check before release', responsibleStaffId: HOLD_STAFF });
    if (!built.ok) throw new Error(built.message);
    const held = await rcc.holdDismissal(dismissalId, built.body);
    expect(held.state).toBe('held');

    const snap = (await rcc.getSessionSnapshot(sessionId, null)) as SessionSnapshotDto;
    const d = snap.dismissals.find((x) => x.dismissalId === dismissalId)!;
    expect(d.reason).toBe('Office check before release');
    expect(d.responsibleStaffId).toBe(HOLD_STAFF);
    const hv = holdView(d)!;
    expect(hv.text).toBe(`Held · Reason: Office check before release · Responsible staff: ${HOLD_STAFF}. ${HOLD_READ_ONLY_NOTE}`);

    const visit = snap.visits.find((v) => v.visitId === visitId)!;
    const before = calls.length;
    const b = render(batchCard(displayBatch(sessionId, [visitId]), [visit], [d], false));
    const v = render(createElement(VisitCard, { visit, enhanced: false, selected: false, onToggle: noop, dismissals: [d] }));
    expect(calls.length - before).toBe(0);
    expect(b.html).toContain(`data-testid="batch-hold-${dismissalId}"`);
    expect(b.html).toContain('Reason: Office check before release');
    expect(v.html).toContain(`data-testid="hold-detail-${dismissalId}"`);
    const labels = buttons(b.html);
    expect(labels.find((x) => x.label === 'Hold student')).toEqual({ label: 'Hold student', disabled: true });
    expect(labels.map((x) => x.label)).not.toContain('Advance handoff (sim)');
    expect(labels.some((x) => /clear|override|unhold|release hold|edit hold/i.test(x.label))).toBe(false);
    // Open question (handoff): "Retain (not collected)" stays offered on a held row because the
    // server allows rcc_operator to retain (held → dismissed_other_method). Not changed here.
    expect(labels.some((x) => x.label === 'Retain (not collected)')).toBe(true);
    expect(buttons(v.html)).toEqual([]);
    // The read model is unchanged by viewing it.
    const again = (await rcc.getSessionSnapshot(sessionId, null)) as SessionSnapshotDto;
    expect(again.dismissals.find((x) => x.dismissalId === dismissalId)!.version).toBe(d.version);
  });
});

describe('P2-096 area 6: stale and disconnected handling', () => {
  it('snapshot age: fresh from the server, stale after recommendedStaleAfterMs, stale when the stream is disconnected', async () => {
    const snap = (await as(IDS.userOakRcc).getSessionSnapshot(IDS.sessionOakEnhanced, null)) as SessionSnapshotDto;
    const generated = Date.parse(snap.generatedAt);
    const window = snap.recommendedStaleAfterMs ?? 10_000;
    expect(isSnapshotAgeStale(snap, generated + 1)).toBe(false);
    expect(isSnapshotAgeStale(snap, generated + window + 1)).toBe(true);
    expect(shouldShowStaleBanner({ generatedAt: snap.generatedAt, recommendedStaleAfterMs: window, nowMs: generated + 1 })).toBe(false);
    expect(shouldShowStaleBanner({ generatedAt: snap.generatedAt, recommendedStaleAfterMs: window, sseDisconnected: true, nowMs: generated + 1 })).toBe(true);
  });

  it('lost connection: OFFLINE, offline screen, every high-impact action disabled', async () => {
    const other = await buildApp(db);
    await other.listen({ host: '127.0.0.1', port: 0 });
    const deadPort = (other.server.address() as AddressInfo).port;
    await other.close();
    expect([4000, 5173]).not.toContain(deadPort);
    const dead = new CloudApiClient({ baseUrl: `http://127.0.0.1:${deadPort}`, actorId: IDS.userOakRcc, schoolId: IDS.schoolOak });
    const err = await apiError(dead.getSessionSnapshot(IDS.sessionOakEnhanced, null));
    expect([err.status, err.code]).toEqual([0, 'OFFLINE']);
    expect(classifyLiveError(err)).toBe('offline');
    const state = resolveScreenState({ loading: false, offline: true, denied: false, error: true, stale: false });
    expect(state).toBe('offline');
    expect(liveHighImpactDisabled({ stale: false, offline: true, screenState: state })).toBe(true);
    const banner = render(createElement(ScreenStateBanner, { state, detail: err.message, onRefresh: noop }));
    expect(banner.html).toContain('Offline');
    expect(banner.html).toContain('Do not queue release/signal for automatic replay after reconnect.');
  });

  it('stale data: a write on an old version is a conflict, the view goes stale, nothing changes, and every mutate control is disabled', async () => {
    const rcc = as(IDS.userOakRcc);
    const sessionId = await newStandardSession();
    const visitId = await insertVisit(sessionId, [IDS.studentAlice]);
    const dismissalId = await insertDismissal(sessionId, IDS.studentAlice, visitId, 'ready_for_pickup');
    const snap = (await rcc.getSessionSnapshot(sessionId, null)) as SessionSnapshotDto;
    const seen = snap.dismissals.find((d) => d.dismissalId === dismissalId)!;
    // Someone else changes the row (TEST-ONLY, another staff user).
    const built = buildDismissalHoldBody({ expectedVersion: seen.version, reason: 'Other staff hold' });
    if (!built.ok) throw new Error(built.message);
    const moved = await as(HOLD_STAFF).holdDismissal(dismissalId, built.body);
    // The RCC acts on what it saw: 409 conflict, classified stale.
    const rccHold = buildDismissalHoldBody({ expectedVersion: seen.version, reason: 'RCC operator hold' });
    if (!rccHold.ok) throw new Error(rccHold.message);
    const stale = await apiError(rcc.holdDismissal(dismissalId, rccHold.body));
    expect(stale.status).toBe(409);
    expect(classifyLiveError(stale)).toBe('conflict');
    const after = (await rcc.getSessionSnapshot(sessionId, null)) as SessionSnapshotDto;
    expect(after.dismissals.find((d) => d.dismissalId === dismissalId)!.version).toBe(moved.version);

    const state = resolveScreenState({ loading: false, offline: false, denied: false, error: false, stale: true });
    expect(state).toBe('stale');
    const disabled = liveHighImpactDisabled({ stale: true, offline: false, screenState: state });
    expect(disabled).toBe(true);
    const visit = snap.visits.find((v) => v.visitId === visitId)!;
    const b = render(batchCard(displayBatch(sessionId, [visitId]), [visit], [seen], disabled));
    const all = buttons(b.html);
    expect(all.length).toBeGreaterThan(0);
    expect(all.every((x) => x.disabled)).toBe(true);
    const banner = render(createElement(ScreenStateBanner, { state, detail: stale.message, onRefresh: noop }));
    expect(banner.html).toContain('View may be out of date');
    expect(banner.html).toContain('>Refresh</button>');
    expect(b.calls + banner.calls).toBe(0);
    expect(calls.filter(MUTATING).every((c) => !c.url.includes('/resolve'))).toBe(true);
  });
});

describe('P2-096 guardrails across this file', () => {
  it('no exception resolve, no guardian-only or guardian-arrival route, never ports 4000/5173', () => {
    expect(calls.some((c) => /\/v1\/exceptions\/[^/]+\/resolve/.test(c.url))).toBe(false);
    expect(calls.some((c) => /guardian-arrival|\/v1\/guardian\//.test(c.url))).toBe(false);
    expect(calls.some((c) => /:(4000|5173)\//.test(c.url))).toBe(false);
  });
});
