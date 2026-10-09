// @vitest-environment node
/**
 * TASK-P2-044 real-API tests. In-process cloud-api (buildApp + in-memory sql.js + synthetic seed)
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
import type { SessionDto } from '../src/api/types.js';
import {
  disassociationText,
  explainTargetMissing,
  planMismatchedVisitResolve,
} from '../src/lib/c3Actions.js';
import { apiExceptionToView } from '../src/lib/exceptions.js';
import { buildDismissalHoldBody } from '../src/lib/holdBody.js';
import {
  explainApprovalError,
  foldApprovals,
  planSecondaryApproval,
  type ApprovalLedgerRow,
} from '../src/lib/secondaryApproval.js';
import {
  NEXT_FOLLOW_UPS,
  REMAINING_OPEN_REASONS,
  REOPEN_REASONS,
  explainSessionError,
  planSessionClose,
  planSessionReopen,
} from '../src/lib/sessionClose.js';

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
    const sessionId = await newSession('2026-11-16');
    const admin = as(IDS.userOakAdmin);
    const rcc = as(IDS.userOakRcc);
    const operator = as(OP_REVIEWER);
    const adminRoles = await rolesOf(admin);
    const rccRoles = await rolesOf(rcc);
    const opRoles = await rolesOf(operator);
    expect(adminRoles).toContain('school_admin');

    const d1 = await insertDismissal(sessionId, IDS.studentAlice, 'expected');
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

describe('P2-044 real cloud-api: secondary approval', () => {
  it('refuses self-approval, records a different reviewer, and tracks invalidation', async () => {
    const sessionId = await newSession('2026-11-17');
    const proposer = as(OP_PROPOSER);
    const reviewer = as(OP_REVIEWER);
    const admin = as(IDS.userOakAdmin);
    const created = await proposer.createException({
      sessionId,
      type: 'staff_disagreement',
      severity: 'high',
      reason: 'Synthetic P2-044 disagreement.',
      secondaryReviewerUserId: OP_REVIEWER,
    });
    let item = apiExceptionToView(await proposer.getException(created.exceptionId))!;
    expect(item.secondaryReviewerName).toBeTruthy();

    // Owner is null on this case, so the client cannot pre-detect the proposer; the server decides.
    const selfPlan = planSecondaryApproval({
      roles: await rolesOf(proposer),
      actorId: OP_PROPOSER,
      type: item.type,
      exceptionId: item.exceptionId,
      status: item.status,
      serverVersion: item.version,
      ownerUserId: item.ownerUserId ?? null,
      proposedResolution: 'retain_missing_student',
    });
    if (!selfPlan.send) throw new Error(selfPlan.message);
    const self = await apiError(proposer.approveSecondary(item.exceptionId, selfPlan.body));
    expect(self.status).toBe(403);
    expect(self.code).toBe('SELF_APPROVAL_FORBIDDEN');
    expect(explainApprovalError(self.code)).toMatch(/^SELF_APPROVAL_FORBIDDEN: /);

    // A named reviewer is not approval: nothing recorded yet.
    expect(Number((await db.get<{ c: number }>(`SELECT COUNT(*) AS c FROM exception_secondary_approval WHERE exception_id = ?`, [item.exceptionId]))?.c)).toBe(0);

    let ledger: ApprovalLedgerRow[] = [];
    const reviewPlan = planSecondaryApproval({
      roles: await rolesOf(reviewer),
      actorId: OP_REVIEWER,
      type: item.type,
      exceptionId: item.exceptionId,
      status: item.status,
      serverVersion: item.version,
      ownerUserId: item.ownerUserId ?? null,
      proposedResolution: 'retain_missing_student',
    });
    if (!reviewPlan.send) throw new Error(reviewPlan.message);
    const first = await reviewer.approveSecondary(item.exceptionId, reviewPlan.body);
    expect(first.approval.reviewerUserId).toBe(OP_REVIEWER);
    expect(first.approval.proposerUserId).toBe(OP_PROPOSER);
    expect(first.approval.valid).toBe(true);
    expect(first.approval.authorizesResolution).toBe(false);
    expect(first.approval.c3Action).toBe('unsupported');
    ledger = foldApprovals(ledger, first.approval);

    item = apiExceptionToView(await reviewer.getException(item.exceptionId))!;
    expect(item.status).not.toBe('resolved');
    expect(item.allowedResolutions).toEqual([]);

    // A changed proposal by another eligible person invalidates the earlier approval.
    const adminPlan = planSecondaryApproval({
      roles: await rolesOf(admin),
      actorId: IDS.userOakAdmin,
      type: item.type,
      exceptionId: item.exceptionId,
      status: item.status,
      serverVersion: item.version,
      ownerUserId: item.ownerUserId ?? null,
      proposedResolution: 'reconcile_duplicate_visit',
    });
    if (!adminPlan.send) throw new Error(adminPlan.message);
    const second = await admin.approveSecondary(item.exceptionId, adminPlan.body);
    expect(second.approval.proposalDigest).not.toBe(first.approval.proposalDigest);
    ledger = foldApprovals(ledger, second.approval);
    expect(ledger.map((row) => row.valid)).toEqual([false, true]);
    const rows = await db.all<{ id: string; valid: number }>(
      `SELECT id, valid FROM exception_secondary_approval WHERE exception_id = ? ORDER BY approved_at, id`,
      [item.exceptionId],
    );
    const byId = Object.fromEntries(rows.map((r) => [r.id, Number(r.valid)]));
    expect(byId[first.approval.approvalId]).toBe(0);
    expect(byId[second.approval.approvalId]).toBe(1);

    // Stale version after the approvals bumped it.
    const stale = await apiError(reviewer.approveSecondary(item.exceptionId, reviewPlan.body));
    expect(stale.code).toBe('STALE_VERSION');

    // Oak rcc_operator is not an eligible reviewer and the planner never sends for it.
    const oakPlan = planSecondaryApproval({
      roles: await rolesOf(as(IDS.userOakRcc)),
      actorId: IDS.userOakRcc,
      type: item.type,
      exceptionId: item.exceptionId,
      status: item.status,
      serverVersion: item.version,
      ownerUserId: item.ownerUserId ?? null,
      proposedResolution: 'retain_missing_student',
    });
    expect(oakPlan.send).toBe(false);
    if (!oakPlan.send) expect(oakPlan.code).toBe('ROLE_DENIED');
  });

  it('shows NO_ELIGIBLE_REVIEWER when no other eligible person is active', async () => {
    const sessionId = await newSession('2026-11-18');
    const proposer = as(OP_PROPOSER);
    const created = await proposer.createException({
      sessionId,
      type: 'staff_disagreement',
      severity: 'high',
      reason: 'Synthetic P2-044 disagreement.',
    });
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
      const plan = planSecondaryApproval({
        roles: await rolesOf(proposer),
        actorId: OP_PROPOSER,
        type: 'staff_disagreement',
        exceptionId: created.exceptionId,
        status: created.status ?? 'open',
        serverVersion: created.version,
        ownerUserId: created.ownerUserId ?? null,
        proposedResolution: 'retain_missing_student',
      });
      if (!plan.send) throw new Error(plan.message);
      const err = await apiError(proposer.approveSecondary(created.exceptionId, plan.body));
      expect(err.status).toBe(409);
      expect(err.code).toBe('NO_ELIGIBLE_REVIEWER');
      expect(explainApprovalError(err.code)).toMatch(/^NO_ELIGIBLE_REVIEWER: /);
    } finally {
      for (const id of others) {
        await db.run(`UPDATE membership SET deactivated_at = NULL WHERE user_id = ? AND school_id = ?`, [id, IDS.schoolOak]);
      }
    }
  });
});

describe('P2-044 real cloud-api: mismatched_tag_plate visit disassociation', () => {
  it('disassociates the visit observation and leaves the exception unresolved', async () => {
    const sessionId = await newSession('2026-11-19');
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
    const sessionId = await newSession('2026-11-20');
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
