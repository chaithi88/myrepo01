// @vitest-environment node
/**
 * TASK-P2-044 / P2-044b real-API tests (bound to cloud-api at db97209). In-process cloud-api (buildApp + in-memory sql.js + synthetic seed)
 * listening on 127.0.0.1 with an OS-assigned ephemeral port (never 4000 or 5173). The RCC
 * CloudApiClient mints signed synthetic HS256 Bearer tokens with the same local defaults the
 * cloud-api test helper uses, and sends X-School-Id. No tokens in query strings.
 *
 * Test-local synthetic identities are inserted directly (as the P2-042 cloud-api test does).
 * userOakRcc is never elevated. No guardian-only route is called.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { openCloudDb, type DbClient } from '../../../services/cloud-api/src/db/client.js';
import { seedSyntheticFixture } from '../../../services/cloud-api/src/db/seed.js';
import { IDS } from '../../../services/cloud-api/src/db/ids.js';
import { buildApp } from '../../../services/cloud-api/src/app.js';
import { CloudApiClient, CloudApiError } from '../src/api/client.js';
import type { SecondaryReviewDto, SessionDto } from '../src/api/types.js';
import {
  disassociationText,
  explainTargetMissing,
  planMismatchedVisitResolve,
} from '../src/lib/c3Actions.js';
import { apiExceptionToView } from '../src/lib/exceptions.js';
import { buildDismissalHoldBody } from '../src/lib/holdBody.js';
import {
  approvalStatusText,
  currentProposalText,
  explainApprovalError,
  planResolutionProposal,
  planSecondaryApproval,
} from '../src/lib/secondaryApproval.js';
import { explainServerCode, isRefusalNotConflict } from '../src/lib/serverCodes.js';
import {
  NEXT_FOLLOW_UPS,
  REMAINING_OPEN_REASONS,
  REOPEN_REASONS,
  explainSessionError,
  planSessionClose,
  planSessionReopen,
} from '../src/lib/sessionClose.js';
import { unusedSchoolDate } from './unusedSchoolDate.js';
import { replaceDismissalRow, settleProvisionedRoster } from './rosterSetup.js';

const OP_PROPOSER = '33333333-3333-4333-8333-333333334401'; // exception_operator (test-local)
const OP_REVIEWER = '33333333-3333-4333-8333-333333334402'; // exception_operator (test-local)
const HELD_STAFF = '33333333-3333-4333-8333-333333334403'; // pickup_staff (test-local)
const RECON = '0f0f0f0f-0000-4000-8000-000000004401';

let db: DbClient;
let app: Awaited<ReturnType<typeof buildApp>>;
let baseUrl = '';
let port = 0;

function as(actorId: string): CloudApiClient {
  return new CloudApiClient({ baseUrl, actorId, schoolId: IDS.schoolOak });
}

async function rolesOf(c: CloudApiClient): Promise<string[]> {
  const me = await c.me();
  return me.memberships.find((m) => m.schoolId === IDS.schoolOak)?.roles ?? [];
}

async function insertUser(id: string, name: string, roles: string[]) {
  await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`, [
    id,
    name,
    `${id.slice(-8)}@synthetic.invalid`,
  ]);
  await db.run(
    `INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`,
    [randomUUID(), IDS.tenant, IDS.schoolOak, id, JSON.stringify(roles)],
  );
}

async function insertDismissal(sessionId: string, studentId: string, state: string): Promise<string> {
  await replaceDismissalRow(db, sessionId, studentId);
  const id = randomUUID();
  await db.run(
    `INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, state, version)
     VALUES (?, ?, ?, ?, ?, ?, 1)`,
    [id, IDS.tenant, IDS.schoolOak, sessionId, studentId, state],
  );
  return id;
}

async function insertVisit(sessionId: string, state: string): Promise<string> {
  const id = randomUUID();
  await db.run(
    `INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version)
     VALUES (?, ?, ?, ?, 'lane-1', ?, ?, ?, 1)`,
    [id, IDS.tenant, IDS.schoolOak, sessionId, IDS.vehicleOak, IDS.familyOak, state],
  );
  return id;
}

async function newSession(schoolDate: string): Promise<string> {
  const admin = as(IDS.userOakAdmin);
  const created = await admin.createSession({
    schoolId: IDS.schoolOak,
    schoolDate,
    mode: 'STANDARD',
    policyRevision: 1,
  });
  await admin.startSession(created.sessionId, created.version);
  return created.sessionId;
}

async function serverSession(c: CloudApiClient, sessionId: string): Promise<SessionDto> {
  const listed = await c.listSessions();
  const row = listed.sessions.find((s) => s.sessionId === sessionId);
  if (!row) throw new Error('session not listed');
  return row;
}

async function apiError(p: Promise<unknown>): Promise<CloudApiError> {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(CloudApiError);
  return err as CloudApiError;
}

beforeAll(async () => {
  db = await openCloudDb({ filePath: null, seed: seedSyntheticFixture });
  await insertUser(OP_PROPOSER, 'P2-044 Operator Proposer', ['exception_operator']);
  await insertUser(OP_REVIEWER, 'P2-044 Operator Reviewer', ['exception_operator']);
  await insertUser(HELD_STAFF, 'P2-044 Held Staff', ['pickup_staff']);
  app = await buildApp(db);
  await app.listen({ host: '127.0.0.1', port: 0 });
  port = (app.server.address() as AddressInfo).port;
  baseUrl = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await app?.close();
  await db?.close();
});

describe('P2-044 real cloud-api: harness', () => {
  it('uses an ephemeral port, not 4000 or 5173, and userOakRcc keeps its seeded roles', async () => {
    expect(port).toBeGreaterThan(0);
    expect([4000, 5173]).not.toContain(port);
    const roles = await rolesOf(as(IDS.userOakRcc));
    expect(roles).toContain('rcc_operator');
    expect(roles).not.toContain('school_admin');
    expect(roles).not.toContain('exception_operator');
  });
});

describe('P2-044 real cloud-api: session close and reopen', () => {
  it('gates close/reopen to school_admin, shows 409 requirement codes, and keeps cases open', async () => {
    const sessionId = await newSession(unusedSchoolDate());
    const admin = as(IDS.userOakAdmin);
    const rcc = as(IDS.userOakRcc);
    const operator = as(OP_REVIEWER);
    const adminRoles = await rolesOf(admin);
    const rccRoles = await rolesOf(rcc);
    const opRoles = await rolesOf(operator);
    expect(adminRoles).toContain('school_admin');

    const d1 = await insertDismissal(sessionId, IDS.studentAlice, 'expected');
    // P2-131b R2 provisioning: leave only Alice open; the rest of the provisioned roster is settled (setup only).
    await settleProvisionedRoster(db, sessionId, [IDS.studentAlice]);
    let s = await serverSession(admin, sessionId);
    const planFor = (roles: string[], extra: Partial<Parameters<typeof planSessionClose>[0]> = {}) =>
      planSessionClose({
        roles,
        sessionId,
        sessionStatus: s.status,
        serverVersion: s.version,
        reconciliationReportId: RECON,
        unresolvedCaseIds: [],
        acknowledgements: [],
        ...extra,
      });

    // UI planner refuses non-admins; nothing is sent from the RCC for them.
    for (const roles of [rccRoles, opRoles]) {
      const plan = planFor(roles);
      expect(plan.send).toBe(false);
      if (!plan.send) expect(plan.code).toBe('ROLE_DENIED');
    }
    // Defense in depth (test-only direct calls): the server also refuses those roles.
    for (const c of [rcc, operator]) {
      const err = await apiError(
        c.closeSession(sessionId, { expectedVersion: s.version, reconciliationReportId: RECON, unresolvedCaseAcknowledgements: [] }),
      );
      expect(err.status).toBe(403);
      expect(err.code).toBe('ROLE_DENIED');
      const reopenErr = await apiError(c.reopenSession(sessionId, { expectedVersion: s.version, reason: REOPEN_REASONS[0] }));
      expect(reopenErr.status).toBe(403);
      expect(reopenErr.code).toBe('ROLE_DENIED');
    }

    // 409 DISPOSITION_INCOMPLETE through the admin plan + client.
    let plan = planFor(adminRoles);
    expect(plan.send).toBe(true);
    if (!plan.send) throw new Error('admin plan must send');
    let err = await apiError(admin.closeSession(sessionId, plan.body));
    expect(err.status).toBe(409);
    expect(err.code).toBe('DISPOSITION_INCOMPLETE');
    expect(explainSessionError(err.code, err.message)).toMatch(/^DISPOSITION_INCOMPLETE: /);

    // Hold without responsibleStaffId (optional) is accepted; close then needs named staff.
    const noStaff = buildDismissalHoldBody({ expectedVersion: 1, reason: 'RCC operator hold' });
    if (!noStaff.ok) throw new Error('hold body');
    await rcc.holdDismissal(d1, noStaff.body);
    err = await apiError(admin.closeSession(sessionId, plan.body));
    expect(err.code).toBe('HELD_STAFF_REQUIRED');
    await db.run(`UPDATE student_dismissal SET state = 'absent' WHERE id = ?`, [d1]);

    // Hold with optional responsibleStaffId in the existing hold request.
    const d2 = await insertDismissal(sessionId, IDS.studentBob, 'expected');
    const withStaff = buildDismissalHoldBody({ expectedVersion: 1, reason: 'RCC operator hold', responsibleStaffId: HELD_STAFF });
    if (!withStaff.ok) throw new Error('hold body');
    const held = await rcc.holdDismissal(d2, withStaff.body);
    expect(held.responsibleStaffId).toBe(HELD_STAFF);

    // Unresolved case without an owner → ACKNOWLEDGEMENT_INCOMPLETE.
    const opened = await as(OP_PROPOSER).createException({
      sessionId,
      type: 'unknown_tag',
      severity: 'high',
      reason: 'Synthetic P2-044 case.',
    });
    err = await apiError(admin.closeSession(sessionId, plan.body));
    expect(err.code).toBe('ACKNOWLEDGEMENT_INCOMPLETE');
    // Owner set test-locally, as in the P2-042 cloud-api test (no owner-assign route in this contract).
    await db.run(`UPDATE exception_case SET owner_user_id = ?, state = 'in_progress' WHERE id = ?`, [OP_PROPOSER, opened.exceptionId]);

    s = await serverSession(admin, sessionId);
    plan = planFor(adminRoles, {
      unresolvedCaseIds: [opened.exceptionId],
      acknowledgements: [
        { caseId: opened.exceptionId, reasonForRemainingOpen: REMAINING_OPEN_REASONS[1], nextFollowUp: NEXT_FOLLOW_UPS[0] },
      ],
    });
    if (!plan.send) throw new Error(`admin plan must send: ${plan.message}`);
    const versionBeforeClose = plan.body.expectedVersion;
    const closed = await admin.closeSession(sessionId, plan.body);
    expect(closed.session.status).toBe('closed');
    expect(closed.closureReport.unresolvedCasesRemainOpen).toBe(true);
    expect(closed.closureReport.acknowledgements[0]!.acknowledgingActorId).toBe(IDS.userOakAdmin);
    expect(closed.closureReport.acknowledgements[0]!.resolvesCase).toBe(false);
    const stillOpen = await admin.getException(opened.exceptionId);
    expect(stillOpen.status).not.toBe('resolved');

    // Planner blocks a second close locally; reopen needs a reason.
    s = await serverSession(admin, sessionId);
    const again = planFor(adminRoles);
    expect(again.send).toBe(false);
    if (!again.send) expect(again.code).toBe('ALREADY_CLOSED');
    const noReason = planSessionReopen({ roles: adminRoles, sessionId, sessionStatus: s.status, serverVersion: s.version, reason: '' });
    expect(noReason.send).toBe(false);
    if (!noReason.send) expect(noReason.code).toBe('REASON_REQUIRED');

    // STALE_VERSION from the server when a stale version is sent (test-only direct call).
    err = await apiError(admin.reopenSession(sessionId, { expectedVersion: versionBeforeClose, reason: REOPEN_REASONS[0] }));
    expect(err.status).toBe(409);
    expect(err.code).toBe('STALE_VERSION');

    const reopenPlan = planSessionReopen({
      roles: adminRoles,
      sessionId,
      sessionStatus: s.status,
      serverVersion: s.version,
      reason: REOPEN_REASONS[0],
    });
    if (!reopenPlan.send) throw new Error(reopenPlan.message);
    const reopened = await admin.reopenSession(sessionId, reopenPlan.body);
    expect(reopened.session.status).toBe('reopened');
    expect(reopened.closureReportUnchanged).toBe(true);
    expect(reopened.replaysCommands).toBe(false);
    expect(reopened.restoresConsumedAuthorizations).toBe(false);
    expect(reopened.changesHandoffStatus).toBe(false);

    s = await serverSession(admin, sessionId);
    err = await apiError(admin.reopenSession(sessionId, { expectedVersion: s.version, reason: REOPEN_REASONS[0] }));
    expect(err.code).toBe('NOT_CLOSED');
  });
});

// ---- P2-044b: proposal → approval against the P2-042d backend (db97209) ----
// Routes (services/cloud-api/src/routes/register.ts on db97209):
//   POST /v1/exceptions/:exceptionId/resolution-proposals  (exception_operator only, Idempotency-Key, 201)
//   POST /v1/exceptions/:exceptionId/secondary-approvals   (body {expectedVersion, proposalId})
//   GET  /v1/exceptions/:exceptionId/secondary-review      (exception_operator, rcc_operator, school_admin)

async function readReview(actorId: string, exceptionId: string): Promise<SecondaryReviewDto> {
  // A fresh client per read: nothing carried in session memory, as after a page reload.
  return as(actorId).getSecondaryReview(exceptionId);
}

async function newDisagreement(creator: string, schoolDate: string, extra: { secondaryReviewerUserId?: string } = {}) {
  const sessionId = await newSession(schoolDate);
  const created = await as(creator).createException({
    sessionId,
    type: 'staff_disagreement',
    severity: 'high',
    reason: 'Synthetic P2-044b disagreement.',
    ...extra,
  });
  return { sessionId, exceptionId: created.exceptionId };
}

async function proposeVia(actorId: string, exceptionId: string, resolution: string) {
  const c = as(actorId);
  const item = apiExceptionToView(await c.getException(exceptionId))!;
  const plan = planResolutionProposal({
    roles: await rolesOf(c),
    type: item.type,
    exceptionId,
    status: item.status,
    serverVersion: item.version,
    proposedResolution: resolution,
  });
  if (!plan.send) throw new Error(plan.message);
  expect(Object.keys(plan.body).sort()).toEqual(['expectedVersion', 'proposedResolution']);
  return c.proposeResolution(exceptionId, plan.body);
}

async function approvePlanFor(actorId: string, exceptionId: string) {
  const c = as(actorId);
  const item = apiExceptionToView(await c.getException(exceptionId))!;
  const review = await readReview(actorId, exceptionId);
  return planSecondaryApproval({
    roles: await rolesOf(c),
    actorId,
    type: item.type,
    exceptionId,
    status: item.status,
    ownerUserId: item.ownerUserId ?? null,
    review,
  });
}

describe('P2-044b real cloud-api: resolution proposal and secondary approval', () => {
  it('exception_operator proposes; a different eligible person approves with {expectedVersion, proposalId}; GET secondary-review shows it after reload', async () => {
    const { exceptionId } = await newDisagreement(OP_PROPOSER, unusedSchoolDate(), { secondaryReviewerUserId: OP_REVIEWER });

    // A named reviewer is never approval.
    let review = await readReview(OP_REVIEWER, exceptionId);
    expect(review.secondaryReviewerRequired).toBe(true);
    expect(review.currentProposal).toBeNull();
    expect(review.approvals).toEqual([]);
    expect(review.approvedForCurrentRevision).toBe(false);
    const noProposal = await approvePlanFor(OP_REVIEWER, exceptionId);
    expect(noProposal.send).toBe(false);
    if (!noProposal.send) expect(noProposal.code).toBe('PROPOSAL_NOT_FOUND');

    const proposed = await proposeVia(OP_PROPOSER, exceptionId, 'retain_missing_student');
    expect(proposed.proposal.proposerUserId).toBe(OP_PROPOSER);
    expect(proposed.proposal.proposedResolution).toBe('retain_missing_student');
    expect(proposed.proposal.authorizesResolution).toBe(false);
    expect(proposed.proposal.evidenceRevision).toMatch(/^r\d+:evidence:/);

    // Proposer is pre-blocked locally; the server refuses too (test-only direct call).
    const selfPlan = await approvePlanFor(OP_PROPOSER, exceptionId);
    expect(selfPlan.send).toBe(false);
    if (!selfPlan.send) expect(selfPlan.code).toBe('SELF_APPROVAL_FORBIDDEN');
    review = await readReview(OP_PROPOSER, exceptionId);
    const selfErr = await apiError(
      as(OP_PROPOSER).approveSecondary(exceptionId, {
        expectedVersion: review.caseVersion,
        proposalId: review.currentProposal!.proposalId,
      }),
    );
    expect(selfErr.status).toBe(403);
    expect(selfErr.code).toBe('SELF_APPROVAL_FORBIDDEN');
    expect(explainApprovalError(selfErr.code)).toMatch(/^SELF_APPROVAL_FORBIDDEN: /);

    // Oak rcc_operator may read the review but is never offered approval or proposal.
    const oakPlan = await approvePlanFor(IDS.userOakRcc, exceptionId);
    expect(oakPlan.send).toBe(false);
    if (!oakPlan.send) expect(oakPlan.code).toBe('ROLE_DENIED');

    const plan = await approvePlanFor(OP_REVIEWER, exceptionId);
    if (!plan.send) throw new Error(plan.message);
    expect(Object.keys(plan.body).sort()).toEqual(['expectedVersion', 'proposalId']);
    const approved = await as(OP_REVIEWER).approveSecondary(exceptionId, plan.body);
    expect(approved.approval.reviewerUserId).toBe(OP_REVIEWER);
    expect(approved.approval.proposalId).toBe(proposed.proposal.proposalId);
    expect(approved.approval.authorizesResolution).toBe(false);

    review = await readReview(IDS.userOakAdmin, exceptionId);
    expect(review.currentProposal?.proposalId).toBe(proposed.proposal.proposalId);
    expect(review.approvals).toHaveLength(1);
    expect(review.approvals[0]!.reviewerUserId).toBe(OP_REVIEWER);
    expect(review.approvals[0]!.valid).toBe(true);
    expect(review.approvals[0]!.boundToCurrentRevision).toBe(true);
    expect(review.approvedForCurrentRevision).toBe(true);
    expect(review.authorizesResolution).toBe(false);
    expect(approvalStatusText(review.approvals[0]!)).toMatch(/^Valid/);
    expect(currentProposalText(review)).toMatch(/retain_missing_student/);

    // The case is not resolved by approval.
    const item = await as(OP_REVIEWER).getException(exceptionId);
    expect(item.status).not.toBe('resolved');
  });

  it('a new proposal supersedes the old one: GET secondary-review after reload shows the approval invalidated; approving the old id is PROPOSAL_SUPERSEDED', async () => {
    const { exceptionId } = await newDisagreement(OP_PROPOSER, unusedSchoolDate());
    const first = await proposeVia(OP_PROPOSER, exceptionId, 'retain_missing_student');
    const plan = await approvePlanFor(OP_REVIEWER, exceptionId);
    if (!plan.send) throw new Error(plan.message);
    const approved = await as(OP_REVIEWER).approveSecondary(exceptionId, plan.body);

    const second = await proposeVia(OP_PROPOSER, exceptionId, 'reconcile_duplicate_visit');
    expect(second.proposal.supersedesProposalId).toBe(first.proposal.proposalId);
    expect(second.proposal.revision).toBeGreaterThan(first.proposal.revision);

    const review = await readReview(OP_REVIEWER, exceptionId);
    expect(review.currentProposal?.proposalId).toBe(second.proposal.proposalId);
    expect(review.proposalHistory.find((p) => p.proposalId === first.proposal.proposalId)?.supersededAt).toBeTruthy();
    const old = review.approvals.find((a) => a.approvalId === approved.approval.approvalId)!;
    expect(old.valid).toBe(false);
    expect(old.boundToCurrentRevision).toBe(false);
    expect(old.invalidatedAt).toBeTruthy();
    expect(review.approvedForCurrentRevision).toBe(false);
    expect(approvalStatusText(old)).toMatch(/^Invalidated/);

    const superseded = await apiError(
      as(OP_REVIEWER).approveSecondary(exceptionId, {
        expectedVersion: review.caseVersion,
        proposalId: first.proposal.proposalId,
      }),
    );
    expect(superseded.status).toBe(409);
    expect(superseded.code).toBe('PROPOSAL_SUPERSEDED');
    expect(explainApprovalError(superseded.code)).toMatch(/^PROPOSAL_SUPERSEDED: /);

    const notFound = await apiError(
      as(OP_REVIEWER).approveSecondary(exceptionId, { expectedVersion: review.caseVersion, proposalId: randomUUID() }),
    );
    expect(notFound.status).toBe(404);
    expect(notFound.code).toBe('PROPOSAL_NOT_FOUND');
    expect(explainApprovalError(notFound.code)).toMatch(/^PROPOSAL_NOT_FOUND: /);

    // A school_admin is a different eligible person and can approve the current proposal.
    const adminPlan = await approvePlanFor(IDS.userOakAdmin, exceptionId);
    if (!adminPlan.send) throw new Error(adminPlan.message);
    await as(IDS.userOakAdmin).approveSecondary(exceptionId, adminPlan.body);
    const after = await readReview(OP_PROPOSER, exceptionId);
    expect(after.approvedForCurrentRevision).toBe(true);
    expect(after.approvals.filter((a) => a.valid).map((a) => a.reviewerUserId)).toEqual([IDS.userOakAdmin]);

    // Stale version (test-only direct call with the pre-approval version).
    const stale = await apiError(as(OP_REVIEWER).approveSecondary(exceptionId, adminPlan.body));
    expect(stale.code).toBe('STALE_VERSION');
  });

  it('TEST-ONLY raw calls with server-owned fields return PROPOSAL_SERVER_OWNED / EVIDENCE_REVISION_SERVER_OWNED (the RCC client never sends them)', async () => {
    const { exceptionId } = await newDisagreement(OP_PROPOSER, unusedSchoolDate());
    await proposeVia(OP_PROPOSER, exceptionId, 'retain_missing_student');
    const review = await readReview(OP_REVIEWER, exceptionId);
    const approvalPath = `/v1/exceptions/${exceptionId}/secondary-approvals`;
    const proposalPath = `/v1/exceptions/${exceptionId}/resolution-proposals`;
    const base = { expectedVersion: review.caseVersion, proposalId: review.currentProposal!.proposalId };
    const raw = (actor: string, path: string, body: Record<string, unknown>) =>
      apiError(as(actor).request('POST', path, { body, idempotencyKey: `test-only-${randomUUID()}` }));

    for (const extra of [{ proposedResolution: 'retain_missing_student' }, { proposerUserId: OP_PROPOSER }, { proposalDigest: 'x' }]) {
      const err = await raw(OP_REVIEWER, approvalPath, { ...base, ...extra });
      expect(err.status).toBe(422);
      expect(err.code).toBe('PROPOSAL_SERVER_OWNED');
      expect(explainApprovalError(err.code)).toMatch(/^PROPOSAL_SERVER_OWNED: /);
    }
    let err = await raw(OP_REVIEWER, approvalPath, { ...base, evidenceRevision: 'r1:evidence:none' });
    expect(err.status).toBe(422);
    expect(err.code).toBe('EVIDENCE_REVISION_SERVER_OWNED');
    expect(explainApprovalError(err.code)).toMatch(/^EVIDENCE_REVISION_SERVER_OWNED: /);

    for (const extra of [{ evidenceRevision: 'r9:evidence:none' }, { revision: 9 }, { proposalDigest: 'x' }]) {
      err = await raw(OP_PROPOSER, proposalPath, {
        expectedVersion: review.caseVersion,
        proposedResolution: 'reconcile_duplicate_visit',
        ...extra,
      });
      expect(err.status).toBe(422);
      expect(err.code).toBe('EVIDENCE_REVISION_SERVER_OWNED');
    }
    // Nothing changed on the server.
    const after = await readReview(OP_REVIEWER, exceptionId);
    expect(after.caseVersion).toBe(review.caseVersion);
    expect(after.approvals).toEqual([]);
  });

  it('only exception_operator is offered propose; school_admin and rcc_operator are refused by the planner and by the server', async () => {
    const { exceptionId } = await newDisagreement(OP_PROPOSER, unusedSchoolDate());
    const item = apiExceptionToView(await as(OP_PROPOSER).getException(exceptionId))!;
    for (const actor of [IDS.userOakAdmin, IDS.userOakRcc]) {
      const plan = planResolutionProposal({
        roles: await rolesOf(as(actor)),
        type: item.type,
        exceptionId,
        status: item.status,
        serverVersion: item.version,
        proposedResolution: 'retain_missing_student',
      });
      expect(plan.send).toBe(false);
      if (!plan.send) expect(plan.code).toBe('ROLE_DENIED');
      // Defense in depth (test-only direct call).
      const err = await apiError(
        as(actor).proposeResolution(exceptionId, { expectedVersion: item.version, proposedResolution: 'retain_missing_student' }),
      );
      expect(err.status).toBe(403);
      expect(err.code).toBe('ROLE_DENIED');
    }
    // Types outside custody_restriction / staff_disagreement are not offered.
    const other = planResolutionProposal({
      roles: ['exception_operator'],
      type: 'unknown_tag',
      exceptionId,
      status: 'open',
      serverVersion: 1,
      proposedResolution: 'retain_missing_student',
    });
    expect(other.send).toBe(false);
    if (!other.send) expect(other.code).toBe('SECONDARY_REVIEW_NOT_APPLICABLE');
  });

  it('the case creator and the case owner cannot approve (SELF_APPROVAL_FORBIDDEN); the proposer as the only eligible person also gets SELF_APPROVAL_FORBIDDEN', async () => {
    // Creator: OP_REVIEWER creates, OP_PROPOSER proposes, OP_REVIEWER approving is refused by the server.
    const { exceptionId } = await newDisagreement(OP_REVIEWER, unusedSchoolDate());
    await proposeVia(OP_PROPOSER, exceptionId, 'retain_missing_student');
    const creatorPlan = await approvePlanFor(OP_REVIEWER, exceptionId);
    if (!creatorPlan.send) throw new Error('creator is not known client-side; the server decides');
    const creatorErr = await apiError(as(OP_REVIEWER).approveSecondary(exceptionId, creatorPlan.body));
    expect(creatorErr.status).toBe(403);
    expect(creatorErr.code).toBe('SELF_APPROVAL_FORBIDDEN');

    // Owner: owner set test-locally (no owner-assign route in this contract).
    await db.run(`UPDATE exception_case SET owner_user_id = ? WHERE id = ?`, [IDS.userOakAdmin, exceptionId]);
    const ownerPlan = await approvePlanFor(IDS.userOakAdmin, exceptionId);
    expect(ownerPlan.send).toBe(false);
    if (!ownerPlan.send) expect(ownerPlan.code).toBe('SELF_APPROVAL_FORBIDDEN');
    const review = await readReview(IDS.userOakAdmin, exceptionId);
    const ownerErr = await apiError(
      as(IDS.userOakAdmin).approveSecondary(exceptionId, {
        expectedVersion: review.caseVersion,
        proposalId: review.currentProposal!.proposalId,
      }),
    );
    expect(ownerErr.status).toBe(403);
    expect(ownerErr.code).toBe('SELF_APPROVAL_FORBIDDEN');

    // Proposer as the only active eligible person: SELF_APPROVAL_FORBIDDEN is checked first on db97209.
    const solo = await newDisagreement(OP_PROPOSER, unusedSchoolDate());
    await proposeVia(OP_PROPOSER, solo.exceptionId, 'retain_missing_student');
    const eligible = await db.all<{ user_id: string; roles_json: string }>(
      `SELECT user_id, roles_json FROM membership WHERE school_id = ? AND deactivated_at IS NULL`,
      [IDS.schoolOak],
    );
    const others = eligible
      .filter((r) => /exception_operator|school_admin/.test(String(r.roles_json)))
      .map((r) => String(r.user_id))
      .filter((id) => id !== OP_PROPOSER);
    const now = new Date().toISOString();
    for (const id of others) {
      await db.run(`UPDATE membership SET deactivated_at = ? WHERE user_id = ? AND school_id = ?`, [now, id, IDS.schoolOak]);
    }
    try {
      const r = await readReview(OP_PROPOSER, solo.exceptionId);
      const err = await apiError(
        as(OP_PROPOSER).approveSecondary(solo.exceptionId, {
          expectedVersion: r.caseVersion,
          proposalId: r.currentProposal!.proposalId,
        }),
      );
      expect(err.status).toBe(403);
      expect(err.code).toBe('SELF_APPROVAL_FORBIDDEN');
    } finally {
      for (const id of others) {
        await db.run(`UPDATE membership SET deactivated_at = NULL WHERE user_id = ? AND school_id = ?`, [id, IDS.schoolOak]);
      }
    }
  });

  it('a session-less case reads sessionId null; screens show it and the visit action is blocked', async () => {
    // POST /v1/exceptions requires a session, so the session-less row is inserted test-locally,
    // the way the backend P2-042b test does (exception_case.session_id is nullable).
    const id = randomUUID();
    const now = new Date().toISOString();
    await db.run(
      `INSERT INTO exception_case (
         id, tenant_id, school_id, session_id, exception_type, severity, owner_user_id, state, reason, version,
         prior_actions_json, allowed_resolutions_json, evidence_refs_json, secondary_reviewer_required,
         opened_at, created_at, actor_id, actor_role
       ) VALUES (?, ?, ?, NULL, 'custody_restriction', 'high', NULL, 'open', 'Synthetic P2-044b session-less case.', 1,
         '[]', '[]', '[]', 1, ?, ?, ?, 'exception_operator')`,
      [id, IDS.tenant, IDS.schoolOak, now, now, OP_REVIEWER],
    );
    const dto = await as(OP_PROPOSER).getException(id);
    expect(dto.sessionId).toBeNull();
    const view = apiExceptionToView(dto)!;
    expect(view.sessionId).toBeNull();
    const gate = planMismatchedVisitResolve({
      roles: ['rcc_operator'],
      type: 'mismatched_tag_plate',
      visitId: randomUUID(),
      sessionId: view.sessionId,
      visitVersion: 1,
    });
    expect(gate.send).toBe(false);
    if (!gate.send) expect(gate.code).toBe('WORKFLOW_TARGET_MISSING');
    // Proposal still works on a session-less custody case.
    const proposed = await proposeVia(OP_PROPOSER, id, 'retain_missing_student');
    expect(proposed.proposal.exceptionId).toBe(id);
  });
});

describe('P2-044b real cloud-api: reconciliation computed at close', () => {
  it('a queued visit or an open batch gives 409 RECONCILIATION_INCOMPLETE through the admin plan; the reference id does not bypass it', async () => {
    const sessionId = await newSession(unusedSchoolDate());
    const admin = as(IDS.userOakAdmin);
    const adminRoles = await rolesOf(admin);
    const visitId = await insertVisit(sessionId, 'queued');
    // P2-131b R2 provisioning: settle the provisioned roster so RECONCILIATION_INCOMPLETE (not DISPOSITION_INCOMPLETE) is the oracle under test.
    await settleProvisionedRoster(db, sessionId);
    const s = await serverSession(admin, sessionId);
    for (const ref of [RECON, randomUUID()]) {
      const plan = planSessionClose({
        roles: adminRoles,
        sessionId,
        sessionStatus: s.status,
        serverVersion: s.version,
        reconciliationReportId: ref,
        unresolvedCaseIds: [],
        acknowledgements: [],
      });
      if (!plan.send) throw new Error(plan.message);
      const err = await apiError(admin.closeSession(sessionId, plan.body));
      expect(err.status).toBe(409);
      expect(err.code).toBe('RECONCILIATION_INCOMPLETE');
      expect(isRefusalNotConflict(err.status, err.code)).toBe(true);
      const shown = explainSessionError(err.code, err.message);
      expect(shown).toMatch(/^RECONCILIATION_INCOMPLETE: /);
      expect(shown).toMatch(/computed by the server/);
    }
    expect((await serverSession(admin, sessionId)).status).toBe('active');

    await db.run(`UPDATE vehicle_visit SET state = 'cancelled' WHERE id = ?`, [visitId]);
    const batchId = randomUUID();
    await db.run(
      `INSERT INTO batch (id, tenant_id, school_id, session_id, lane_id, state, version) VALUES (?, ?, ?, ?, 'lane-1', 'forming', 1)`,
      [batchId, IDS.tenant, IDS.schoolOak, sessionId],
    );
    const plan = planSessionClose({
      roles: adminRoles,
      sessionId,
      sessionStatus: s.status,
      serverVersion: s.version,
      reconciliationReportId: RECON,
      unresolvedCaseIds: [],
      acknowledgements: [],
    });
    if (!plan.send) throw new Error(plan.message);
    const err = await apiError(admin.closeSession(sessionId, plan.body));
    expect(err.code).toBe('RECONCILIATION_INCOMPLETE');

    await db.run(`UPDATE batch SET state = 'closed' WHERE id = ?`, [batchId]);
    const closed = await admin.closeSession(sessionId, plan.body);
    expect(closed.session.status).toBe('closed');
  });
});

describe('P2-044b real cloud-api: disassociated visit cannot be batched', () => {
  it('POST /v1/batches with a disassociated visit gives 409 VISIT_DISASSOCIATED, shown as a reason (not a refresh conflict)', async () => {
    const sessionId = await newSession(unusedSchoolDate());
    const rcc = as(IDS.userOakRcc);
    const visitId = await insertVisit(sessionId, 'needs_resolution');
    const disassociated = await rcc.resolveVisitUnknown(visitId, 1);
    expect(disassociated.disassociated).toBe(true);
    const err = await apiError(rcc.createBatch({ sessionId, laneId: 'lane-1', visitIds: [visitId] }));
    expect(err.status).toBe(409);
    expect(err.code).toBe('VISIT_DISASSOCIATED');
    expect(isRefusalNotConflict(err.status, err.code)).toBe(true);
    expect(explainServerCode(err.code, err.message)).toMatch(/^VISIT_DISASSOCIATED: /);
  });
});

describe('P2-044 real cloud-api: mismatched_tag_plate visit disassociation', () => {
  it('disassociates the visit observation and leaves the exception unresolved', async () => {
    const sessionId = await newSession(unusedSchoolDate());
    const rcc = as(IDS.userOakRcc);
    const visitId = await insertVisit(sessionId, 'needs_resolution');
    const created = await rcc.createException({
      sessionId,
      type: 'mismatched_tag_plate',
      severity: 'high',
      reason: 'Synthetic tag/plate mismatch.',
      visitId,
    });
    const before = apiExceptionToView(await rcc.getException(created.exceptionId))!;
    expect(before.visitDisassociation).toBeNull();

    const visits = await rcc.listVisits(sessionId);
    const visit = visits.visits.find((v) => v.visitId === visitId)!;
    expect(visit.disassociated).toBe(false);
    const plan = planMismatchedVisitResolve({
      roles: await rolesOf(rcc),
      type: before.type,
      visitId: before.visitId,
      visitVersion: visit.version,
      evidenceRefs: [],
    });
    if (!plan.send) throw new Error(plan.message);
    const updated = await rcc.resolveVisitUnknown(plan.visitId, plan.body.expectedVersion);
    expect(updated.disassociated).toBe(true);
    expect(updated.disassociation?.resolvesException).toBe(false);
    expect(updated.disassociation?.actorId).toBe(IDS.userOakRcc);

    const after = apiExceptionToView(await rcc.getException(created.exceptionId))!;
    expect(after.status).not.toBe('resolved');
    expect(after.visitDisassociation?.visitId).toBe(visitId);
    expect(after.visitDisassociation?.resolvesException).toBe(false);
    const text = disassociationText({
      visitId,
      actorId: after.visitDisassociation!.actorId,
      disassociatedAt: after.visitDisassociation!.disassociatedAt,
      caseStatus: after.status,
    });
    expect(text).toMatch(/^Visit observation disassociated/);
    expect(text).toMatch(/The exception is not resolved/);

    // A second attempt is blocked locally from the server `disassociated` field.
    const visitsAfter = await rcc.listVisits(sessionId);
    const blocked = planMismatchedVisitResolve({
      roles: await rolesOf(rcc),
      type: after.type,
      visitId,
      visitVersion: visitsAfter.visits.find((v) => v.visitId === visitId)!.version,
      alreadyDisassociated: visitsAfter.visits.find((v) => v.visitId === visitId)!.disassociated,
    });
    expect(blocked.send).toBe(false);
  });

  it('maps a server 422 WORKFLOW_TARGET_MISSING to a visible reason', async () => {
    const sessionId = await newSession(unusedSchoolDate());
    const visitId = await insertVisit(sessionId, 'exited');
    const operator = as(OP_REVIEWER);
    const created = await operator.createException({
      sessionId,
      type: 'mismatched_tag_plate',
      severity: 'high',
      reason: 'Synthetic tag/plate mismatch on an exited visit.',
      visitId,
    });
    // Test-only direct call (exception_operator test identity) to obtain the real server code.
    // The RCC UI never sends exception resolve for this type; it uses visit disassociation.
    const err = await apiError(
      operator.resolveException(created.exceptionId, {
        expectedVersion: created.version,
        resolution: 'disassociate_false_observation',
        reason: 'Synthetic false observation',
      }),
    );
    expect(err.status).toBe(422);
    expect(err.code).toBe('WORKFLOW_TARGET_MISSING');
    const shown = explainTargetMissing(err.message);
    expect(shown).toMatch(/^WORKFLOW_TARGET_MISSING: /);
    expect(shown).toMatch(/exited/);
    const still = await operator.getException(created.exceptionId);
    expect(still.status).not.toBe('resolved');
  });
});
