/**
 * TASK-P2-042 — RG-016 A2/B1/C3/D1/E1 server work against the frozen P2-041 contract.
 * Contract: docs/architecture/RG016_SESSION_CLOSE_AND_RESOLUTIONS.md (main 03a396f).
 *
 * Synthetic only. Separate synthetic identities are inserted test-locally. exception_operator
 * is never added to the Oak seed or to userOakRcc. RG-016 stays open.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import { seedSyntheticFixture, SEED_SCHOOL_DATE } from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import type { FastifyInstance } from 'fastify';
import { authHeaders } from './helpers/authHeaders.js';
import { outboxPayloads } from './helpers/dbNeutral.js';
import type { ActorContext } from '../src/auth/actor.js';
import {
  assertSecondaryApprovalGate,
} from '../src/services/exceptionsService.js';
import { ApiError } from '../src/util/errors.js';

/** Test-local synthetic identities (never seeded). */
const OP_PROPOSER = '33333333-3333-4333-8333-333333334201'; // exception_operator, case proposer/owner
const OP_REVIEWER = '33333333-3333-4333-8333-333333334202'; // exception_operator, different person
const PICKUP_ONLY = '33333333-3333-4333-8333-333333334203'; // pickup_staff only
const PINE_OPERATOR = '33333333-3333-4333-8333-333333334204'; // exception_operator at Pine only
const HELD_STAFF = '33333333-3333-4333-8333-333333334205'; // pickup_staff named for a held student

const RECON_ID = '0f0f0f0f-0000-4000-8000-000000004201';

/** Days after the seeded school-local date. UTC date-only math so DST cannot skip or duplicate a day. */
function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

// Consecutive five-day span after the seed date, never equal to the seeded active session.
const DATE_1 = schoolDateOffset(1);
const DATE_2 = schoolDateOffset(2);
const DATE_3 = schoolDateOffset(3);
const DATE_4 = schoolDateOffset(4);
const DATE_5 = schoolDateOffset(5);

let db: DbClient;
let app: FastifyInstance;

function inject(
  method: string,
  url: string,
  opts: { actorId: string; schoolId?: string; idem?: string; body?: unknown },
) {
  return app.inject({
    method,
    url,
    headers: authHeaders(opts.actorId, opts.schoolId ?? IDS.schoolOak, opts.idem ?? randomUUID()),
    payload: opts.body as object | undefined,
  });
}

async function insertUser(id: string, name: string, roles: string[], schoolId = IDS.schoolOak) {
  await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`, [
    id,
    name,
    `${id.slice(-8)}@synthetic.invalid`,
  ]);
  await db.run(
    `INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`,
    [randomUUID(), IDS.tenant, schoolId, id, JSON.stringify(roles)],
  );
}

async function newSession(schoolDate: string): Promise<{ sessionId: string; version: number }> {
  const create = await inject('POST', '/v1/sessions', {
    actorId: IDS.userOakAdmin,
    body: { schoolId: IDS.schoolOak, schoolDate, mode: 'STANDARD', policyRevision: 1 },
  });
  assert.equal(create.statusCode, 201, create.body);
  const sessionId = create.json().sessionId as string;
  const start = await inject('POST', `/v1/sessions/${sessionId}/start`, {
    actorId: IDS.userOakAdmin,
    body: { expectedVersion: 1 },
  });
  assert.equal(start.statusCode, 200, start.body);
  return { sessionId, version: 2 };
}

async function insertDismissal(sessionId: string, studentId: string, state: string): Promise<string> {
  // P2-131b: session start already inserts expected rows for every active student.
  // Reuse that row (reset to the requested state at version 1) instead of a second insert.
  const existing = await db.get<{ id: string }>(
    `SELECT id FROM student_dismissal WHERE session_id = ? AND student_id = ?`,
    [sessionId, studentId],
  );
  if (existing) {
    await db.run(`UPDATE student_dismissal SET state = ?, version = 1, visit_id = NULL, other_method = NULL WHERE id = ?`, [
      state,
      existing.id,
    ]);
    return existing.id;
  }
  const id = randomUUID();
  await db.run(
    `INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, state, version)
     VALUES (?, ?, ?, ?, ?, ?, 1)`,
    [id, IDS.tenant, IDS.schoolOak, sessionId, studentId, state],
  );
  return id;
}

/** Mark every start-provisioned row not in `keep` absent so close-requirement order can be isolated. */
async function terminalizeExcept(sessionId: string, keepStudentIds: string[]): Promise<void> {
  const rows = await db.all<{ id: string; student_id: string }>(
    `SELECT id, student_id FROM student_dismissal WHERE session_id = ?`,
    [sessionId],
  );
  for (const r of rows) {
    if (keepStudentIds.includes(String(r.student_id))) continue;
    await db.run(`UPDATE student_dismissal SET state = 'absent', other_method = NULL WHERE id = ?`, [r.id]);
  }
}

async function insertVisit(sessionId: string, state: string, withVehicle = false): Promise<string> {
  const id = randomUUID();
  await db.run(
    `INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version)
     VALUES (?, ?, ?, ?, 'lane-1', ?, ?, ?, 1)`,
    [
      id,
      IDS.tenant,
      IDS.schoolOak,
      sessionId,
      withVehicle ? IDS.vehicleOak : null,
      withVehicle ? IDS.familyOak : null,
      state,
    ],
  );
  return id;
}

async function insertBatch(sessionId: string, state: string): Promise<string> {
  const id = randomUUID();
  await db.run(
    `INSERT INTO batch (id, tenant_id, school_id, session_id, lane_id, state, version)
     VALUES (?, ?, ?, ?, 'lane-1', ?, 1)`,
    [id, IDS.tenant, IDS.schoolOak, sessionId, state],
  );
  return id;
}

async function createCase(actorId: string, body: Record<string, unknown>) {
  return inject('POST', '/v1/exceptions', {
    actorId,
    body: { severity: 'high', reason: 'Synthetic P2-042 case.', ...body },
  });
}

async function count(sql: string, params: string[] = []): Promise<number> {
  const row = await db.get<{ c: number }>(sql, params);
  return Number(row?.c ?? 0);
}

function actorCtx(actorId: string, roles: string[]): ActorContext {
  return {
    actorId,
    tenantId: IDS.tenant,
    schoolId: IDS.schoolOak,
    roles,
    displayName: 'synthetic',
    membershipVersion: 1,
  };
}

async function expectApiError(fn: () => Promise<unknown>, code: string) {
  await assert.rejects(fn, (err: unknown) => err instanceof ApiError && err.code === code);
}

before(async () => {
  db = await openCloudDb({ filePath: null, seed: seedSyntheticFixture });
  await insertUser(OP_PROPOSER, 'P2-042 Operator Proposer', ['exception_operator']);
  await insertUser(OP_REVIEWER, 'P2-042 Operator Reviewer', ['exception_operator']);
  await insertUser(PICKUP_ONLY, 'P2-042 Pickup Only', ['pickup_staff']);
  await insertUser(PINE_OPERATOR, 'P2-042 Pine Operator', ['exception_operator'], IDS.schoolPine);
  await insertUser(HELD_STAFF, 'P2-042 Held Staff', ['pickup_staff']);
  app = await buildApp(db);
  await app.ready();
});

after(async () => {
  await app.close();
  await db.close();
});

describe('P2-042 A2 session close and reopen', { concurrency: 1 }, () => {
  let sessionId = '';
  let version = 0;
  let heldDismissal = '';
  let openCase = '';
  let firstReportId = '';
  let firstReportJson = '';

  it('rejects close for every missing requirement, in server-evaluated order', async () => {
    ({ sessionId, version } = await newSession(DATE_1));
    const close = (body: Record<string, unknown>, actorId = IDS.userOakAdmin) =>
      inject('POST', `/v1/sessions/${sessionId}/close`, { actorId, body });
    const base = () => ({
      expectedVersion: version,
      reconciliationReportId: RECON_ID,
      unresolvedCaseAcknowledgements: [] as unknown[],
    });

    // Disposition incomplete — start already provisioned expected rows for Alice, Bob, Jordan, Riley.
    const expected = await insertDismissal(sessionId, IDS.studentAlice, 'expected');
    let res = await close(base());
    assert.equal(res.statusCode, 409, res.body);
    assert.equal(res.json().code, 'DISPOSITION_INCOMPLETE');

    // Held without named staff. Terminalize the other provisioned students first so
    // the next close error is HELD_STAFF_REQUIRED (same check order as before).
    const heldNoStaff = await inject('POST', `/v1/dismissals/${expected}/hold`, {
      actorId: IDS.userOakRcc,
      body: { expectedVersion: 1, reason: 'synthetic hold' },
    });
    assert.equal(heldNoStaff.statusCode, 200, heldNoStaff.body);
    await terminalizeExcept(sessionId, [IDS.studentAlice]);
    res = await close(base());
    assert.equal(res.statusCode, 409, res.body);
    assert.equal(res.json().code, 'HELD_STAFF_REQUIRED');
    await db.run(`UPDATE student_dismissal SET state = 'absent' WHERE id = ?`, [expected]);

    // Held with named staff via the existing hold route.
    heldDismissal = await insertDismissal(sessionId, IDS.studentBob, 'expected');
    const badStaff = await inject('POST', `/v1/dismissals/${heldDismissal}/hold`, {
      actorId: IDS.userOakRcc,
      body: { expectedVersion: 1, reason: 'hold', responsibleStaffId: IDS.userOakGuardianAvery },
    });
    assert.equal(badStaff.statusCode, 422, badStaff.body);
    assert.equal(badStaff.json().code, 'RESPONSIBLE_STAFF_INVALID');
    const held = await inject('POST', `/v1/dismissals/${heldDismissal}/hold`, {
      actorId: IDS.userOakRcc,
      body: { expectedVersion: 1, reason: 'hold', responsibleStaffId: HELD_STAFF },
    });
    assert.equal(held.statusCode, 200, held.body);
    assert.equal(held.json().responsibleStaffId, HELD_STAFF);

    // Visit and batch reconciliation from authoritative rows.
    const visit = await insertVisit(sessionId, 'queued');
    res = await close(base());
    assert.equal(res.statusCode, 409, res.body);
    assert.equal(res.json().code, 'RECONCILIATION_INCOMPLETE');
    await db.run(`UPDATE vehicle_visit SET state = 'exited' WHERE id = ?`, [visit]);
    const batch = await insertBatch(sessionId, 'loading');
    res = await close(base());
    assert.equal(res.statusCode, 409, res.body);
    assert.equal(res.json().code, 'RECONCILIATION_INCOMPLETE');
    await db.run(`UPDATE batch SET state = 'closed' WHERE id = ?`, [batch]);

    // Unresolved case: owner required, then exactly one acknowledgement.
    const created = await createCase(OP_PROPOSER, { sessionId, type: 'unknown_tag' });
    assert.equal(created.statusCode, 201, created.body);
    openCase = created.json().exceptionId as string;
    const ack = {
      caseId: openCase,
      reasonForRemainingOpen: 'Tag not yet identified',
      nextFollowUp: 'Front office checks tag log tomorrow',
    };
    res = await close({ ...base(), unresolvedCaseAcknowledgements: [ack] });
    assert.equal(res.statusCode, 409, res.body);
    assert.equal(res.json().code, 'ACKNOWLEDGEMENT_INCOMPLETE');
    // Owner assignment simulated test-locally (no assign route in this contract).
    await db.run(`UPDATE exception_case SET owner_user_id = ?, state = 'in_progress' WHERE id = ?`, [
      OP_PROPOSER,
      openCase,
    ]);
    res = await close(base());
    assert.equal(res.statusCode, 409, res.body);
    assert.equal(res.json().code, 'ACKNOWLEDGEMENT_INCOMPLETE');

    // Client actor/timestamp, custody text, and effect keys are rejected.
    res = await close({ ...base(), unresolvedCaseAcknowledgements: [{ ...ack, acknowledgingActorId: OP_PROPOSER }] });
    assert.equal(res.statusCode, 422, res.body);
    res = await close({ ...base(), unresolvedCaseAcknowledgements: [{ ...ack, custodyNarrative: 'x' }] });
    assert.equal(res.statusCode, 422, res.body);
    assert.equal(res.json().code, 'RESTRICTION_DETAIL_FORBIDDEN');
    res = await close({ ...base(), unresolvedCaseAcknowledgements: [{ ...ack, clearsHold: true }] });
    assert.equal(res.statusCode, 422, res.body);
    res = await close({ ...base(), markCollected: true, unresolvedCaseAcknowledgements: [ack] });
    assert.equal(res.statusCode, 422, res.body);
    assert.equal(res.json().code, 'CLOSE_EFFECT_FORBIDDEN');
    res = await close({ ...base(), restrictionDetail: 'story', unresolvedCaseAcknowledgements: [ack] });
    assert.equal(res.statusCode, 422, res.body);
    assert.equal(res.json().code, 'RESTRICTION_DETAIL_FORBIDDEN');

    const sessionRow = await db.get<{ status: string; version: number }>(
      `SELECT status, version FROM dismissal_session WHERE id = ?`,
      [sessionId],
    );
    assert.equal(sessionRow?.status, 'active');
    assert.equal(Number(sessionRow?.version), version);
  });

  it('denies rcc_operator, exception_operator, and pickup_staff close; version rules', async () => {
    const ack = {
      caseId: openCase,
      reasonForRemainingOpen: 'Tag not yet identified',
      nextFollowUp: 'Front office checks tag log tomorrow',
    };
    const body = { expectedVersion: version, reconciliationReportId: RECON_ID, unresolvedCaseAcknowledgements: [ack] };
    for (const actorId of [IDS.userOakRcc, OP_PROPOSER, PICKUP_ONLY, IDS.userOakTeacher]) {
      const res = await inject('POST', `/v1/sessions/${sessionId}/close`, { actorId, body });
      assert.equal(res.statusCode, 403, `${actorId}: ${res.body}`);
      assert.equal(res.json().code, 'ROLE_DENIED');
    }
    const stale = await inject('POST', `/v1/sessions/${sessionId}/close`, {
      actorId: IDS.userOakAdmin,
      body: { ...body, expectedVersion: version + 5 },
    });
    assert.equal(stale.statusCode, 409, stale.body);
    assert.equal(stale.json().code, 'STALE_VERSION');
    const { expectedVersion: _omit, ...noVersion } = body;
    const missing = await inject('POST', `/v1/sessions/${sessionId}/close`, {
      actorId: IDS.userOakAdmin,
      body: noVersion,
    });
    assert.equal(missing.statusCode, 409, missing.body);
    assert.equal(missing.json().code, 'VERSION_REQUIRED');
  });

  it('closes with an immutable report; acknowledgement does not clear a hold, resolve, or collect', async () => {
    const ack = {
      caseId: openCase,
      reasonForRemainingOpen: 'Tag not yet identified',
      nextFollowUp: 'Front office checks tag log tomorrow',
    };
    const body = { expectedVersion: version, reconciliationReportId: RECON_ID, unresolvedCaseAcknowledgements: [ack] };
    const signalsBefore = await count(`SELECT COUNT(*) AS c FROM signal_command`);
    const idem = 'p2042-close-1';
    const res = await inject('POST', `/v1/sessions/${sessionId}/close`, { actorId: IDS.userOakAdmin, idem, body });
    assert.equal(res.statusCode, 200, res.body);
    const out = res.json();
    assert.equal(out.session.status, 'closed');
    assert.equal(out.session.version, version + 1);
    const report = out.closureReport;
    assert.equal(report.immutable, true);
    assert.equal(report.unresolvedCasesRemainOpen, true);
    assert.equal(report.clearsHolds, false);
    assert.equal(report.marksCollected, false);
    assert.equal(report.closedByActorId, IDS.userOakAdmin);
    assert.equal(report.reconciliationReportId, RECON_ID);
    assert.equal(report.sessionVersionClosed, version + 1);
    assert.equal(report.acknowledgements.length, 1);
    const rec = report.acknowledgements[0];
    assert.equal(rec.caseId, openCase);
    assert.equal(rec.acknowledgingActorId, IDS.userOakAdmin);
    assert.ok(rec.acknowledgedAt);
    assert.equal(rec.reasonForRemainingOpen, ack.reasonForRemainingOpen);
    assert.equal(rec.nextFollowUp, ack.nextFollowUp);
    assert.equal(rec.clearsHold, false);
    assert.equal(rec.resolvesCase, false);
    assert.equal(rec.marksCollected, false);
    const counts = Object.fromEntries(
      (report.studentDispositionCounts as Array<{ disposition: string; count: number }>).map((c) => [c.disposition, c.count]),
    );
    // P2-131b: start provisioned Jordan and Riley as expected; the fixture terminalized
    // them to absent so close-check order stays the same. Alice is also absent; Bob is held.
    assert.deepEqual(counts, { absent: 3, held: 1 });
    assert.equal(JSON.stringify(out).includes('Synthetic'), false, 'no student names in report');
    assert.equal(out.audit.action, 'session_close');
    assert.equal(out.audit.entityType, 'dismissal_session');
    assert.equal(out.audit.outcome, 'success');
    firstReportId = report.closureReportId;

    // Effects: case still open, hold still held, nothing collected, no signal.
    const caseRow = await inject('GET', `/v1/exceptions/${openCase}`, { actorId: OP_PROPOSER });
    assert.equal(caseRow.json().status, 'in_progress');
    const heldRow = await db.get<{ state: string; held_responsible_staff_id: string }>(
      `SELECT state, held_responsible_staff_id FROM student_dismissal WHERE id = ?`,
      [heldDismissal],
    );
    assert.equal(heldRow?.state, 'held');
    assert.equal(heldRow?.held_responsible_staff_id, HELD_STAFF);
    assert.equal(
      await count(`SELECT COUNT(*) AS c FROM student_dismissal WHERE session_id = ? AND state = 'handed_over'`, [sessionId]),
      0,
    );
    assert.equal(await count(`SELECT COUNT(*) AS c FROM signal_command`), signalsBefore);

    const stored = await db.get<{ report_json: string }>(`SELECT report_json FROM session_closure_report WHERE id = ?`, [
      firstReportId,
    ]);
    firstReportJson = String(stored?.report_json);
    assert.deepEqual(JSON.parse(firstReportJson), report);
    assert.equal(
      await count(`SELECT COUNT(*) AS c FROM audit_event WHERE action = 'session_close' AND entity_id = ?`, [sessionId]),
      1,
    );
    const mine = (await outboxPayloads(db, 'session.closed')).filter((p) => p.sessionId === sessionId);
    assert.equal(mine.length, 1);
    assert.equal(mine[0].delegatedRccClose, false);
    assert.equal(mine[0].actorRole, 'school_admin');

    // Idempotent replay returns the original 200; same key with another body conflicts.
    const replay = await inject('POST', `/v1/sessions/${sessionId}/close`, { actorId: IDS.userOakAdmin, idem, body });
    assert.equal(replay.statusCode, 200, replay.body);
    assert.equal(replay.json().closureReport.closureReportId, firstReportId);
    const conflict = await inject('POST', `/v1/sessions/${sessionId}/close`, {
      actorId: IDS.userOakAdmin,
      idem,
      body: { ...body, reconciliationReportId: randomUUID() },
    });
    assert.equal(conflict.statusCode, 409, conflict.body);
    assert.equal(conflict.json().code, 'IDEMPOTENCY_CONFLICT');
    version += 1;

    const again = await inject('POST', `/v1/sessions/${sessionId}/close`, {
      actorId: IDS.userOakAdmin,
      body: { ...body, expectedVersion: version },
    });
    assert.equal(again.statusCode, 409, again.body);
    assert.equal(again.json().code, 'ALREADY_CLOSED');
    assert.equal(await count(`SELECT COUNT(*) AS c FROM session_closure_report WHERE session_id = ?`, [sessionId]), 1);
  });

  it('reopen is school_admin only, separately audited, and changes nothing else', async () => {
    for (const actorId of [IDS.userOakRcc, OP_PROPOSER]) {
      const denied = await inject('POST', `/v1/sessions/${sessionId}/reopen`, {
        actorId,
        body: { expectedVersion: version, reason: 'Reconciliation found a late correction' },
      });
      assert.equal(denied.statusCode, 403, denied.body);
      assert.equal(denied.json().code, 'ROLE_DENIED');
    }
    const noReason = await inject('POST', `/v1/sessions/${sessionId}/reopen`, {
      actorId: IDS.userOakAdmin,
      body: { expectedVersion: version },
    });
    assert.equal(noReason.statusCode, 422, noReason.body);
    const stale = await inject('POST', `/v1/sessions/${sessionId}/reopen`, {
      actorId: IDS.userOakAdmin,
      body: { expectedVersion: version - 1, reason: 'Reconciliation found a late correction' },
    });
    assert.equal(stale.statusCode, 409, stale.body);
    assert.equal(stale.json().code, 'STALE_VERSION');
    for (const extra of [{ replayCommands: true }, { restoreAuthorizations: true }, { handoffStatus: 'handed_over' }]) {
      const bad = await inject('POST', `/v1/sessions/${sessionId}/reopen`, {
        actorId: IDS.userOakAdmin,
        body: { expectedVersion: version, reason: 'x', ...extra },
      });
      assert.equal(bad.statusCode, 422, bad.body);
    }

    const snapshot = async () =>
      JSON.stringify({
        dismissals: await db.all(`SELECT id, state, version, release_commit_id FROM student_dismissal ORDER BY id`),
        delegations: await db.all(`SELECT id, state, version FROM delegation ORDER BY id`),
        reservations: await db.all(`SELECT id, release_commit_id FROM release_reservation ORDER BY id`),
        signals: await count(`SELECT COUNT(*) AS c FROM signal_command`),
        cases: await db.all(`SELECT id, state, version FROM exception_case ORDER BY id`),
      });
    const before = await snapshot();
    const res = await inject('POST', `/v1/sessions/${sessionId}/reopen`, {
      actorId: IDS.userOakAdmin,
      body: { expectedVersion: version, reason: 'Reconciliation found a late correction' },
    });
    assert.equal(res.statusCode, 200, res.body);
    const out = res.json();
    assert.equal(out.closureReportId, firstReportId);
    assert.equal(out.closureReportUnchanged, true);
    assert.equal(out.replaysCommands, false);
    assert.equal(out.restoresConsumedAuthorizations, false);
    assert.equal(out.changesHandoffStatus, false);
    assert.equal(out.audit.action, 'session_reopen');
    assert.equal(out.audit.reason, 'Reconciliation found a late correction');
    assert.equal(out.session.status, 'reopened');
    version += 1;
    assert.equal(await snapshot(), before);
    const stored = await db.get<{ report_json: string }>(`SELECT report_json FROM session_closure_report WHERE id = ?`, [
      firstReportId,
    ]);
    assert.equal(String(stored?.report_json), firstReportJson);
    assert.equal(
      await count(`SELECT COUNT(*) AS c FROM audit_event WHERE action = 'session_reopen' AND entity_id = ?`, [sessionId]),
      1,
    );

    const notClosed = await inject('POST', `/v1/sessions/${sessionId}/reopen`, {
      actorId: IDS.userOakAdmin,
      body: { expectedVersion: version, reason: 'Reconciliation found a late correction' },
    });
    assert.equal(notClosed.statusCode, 409, notClosed.body);
    assert.equal(notClosed.json().code, 'NOT_CLOSED');
  });

  it('a second close appends a new report; closure history is never rewritten', async () => {
    const res = await inject('POST', `/v1/sessions/${sessionId}/close`, {
      actorId: IDS.userOakAdmin,
      body: {
        expectedVersion: version,
        reconciliationReportId: RECON_ID,
        unresolvedCaseAcknowledgements: [
          { caseId: openCase, reasonForRemainingOpen: 'Still open', nextFollowUp: 'Monday review' },
        ],
      },
    });
    assert.equal(res.statusCode, 200, res.body);
    assert.notEqual(res.json().closureReport.closureReportId, firstReportId);
    assert.equal(await count(`SELECT COUNT(*) AS c FROM session_closure_report WHERE session_id = ?`, [sessionId]), 2);
    const stored = await db.get<{ report_json: string }>(`SELECT report_json FROM session_closure_report WHERE id = ?`, [
      firstReportId,
    ]);
    assert.equal(String(stored?.report_json), firstReportJson);
  });
});

describe('P2-042 B1 secondary approvals', { concurrency: 1 }, () => {
  // P2-042d: approvals bind to a server-stored proposal (POST .../resolution-proposals) and its
  // server-owned revision. Approvers send proposalId only.
  let sessionId = '';
  let custodyCase = '';
  let caseVersion = 1;
  let proposalId = '';

  async function propose(id: string, version: number, actorId = OP_PROPOSER, resolution = 'retain_missing_student') {
    const res = await inject('POST', `/v1/exceptions/${id}/resolution-proposals`, {
      actorId,
      body: { expectedVersion: version, proposedResolution: resolution },
    });
    assert.equal(res.statusCode, 201, res.body);
    return res.json().proposal as { proposalId: string; revision: number; evidenceRevision: string };
  }

  it('setup: custody_restriction case proposed by a separate exception_operator', async () => {
    ({ sessionId } = await newSession(DATE_2));
    const created = await createCase(OP_PROPOSER, {
      sessionId,
      type: 'custody_restriction',
      severity: 'critical',
      ownerUserId: OP_PROPOSER,
    });
    assert.equal(created.statusCode, 201, created.body);
    custodyCase = created.json().exceptionId;
    assert.equal(created.json().secondaryReviewerRequired, true);
    assert.deepEqual(created.json().allowedResolutions, []);
    await db.run(`UPDATE exception_case SET restriction_detail = ? WHERE id = ?`, ['school record only', custodyCase]);
    proposalId = (await propose(custodyCase, caseVersion)).proposalId;
    caseVersion += 1;
  });

  it('denies non-roles, other schools, self-approval, break-glass, evidence, and custody text', async () => {
    const url = () => `/v1/exceptions/${custodyCase}/secondary-approvals`;
    const body = { expectedVersion: caseVersion, proposalId };

    for (const actorId of [PICKUP_ONLY, IDS.userOakRcc, IDS.userOakTeacher]) {
      const res = await inject('POST', url(), { actorId, body });
      assert.equal(res.statusCode, 403, `${actorId}: ${res.body}`);
      assert.equal(res.json().code, 'ROLE_DENIED');
    }
    const pineAsOak = await inject('POST', url(), { actorId: PINE_OPERATOR, body });
    assert.equal(pineAsOak.statusCode, 403, pineAsOak.body);
    const pineAsPine = await inject('POST', url(), { actorId: PINE_OPERATOR, schoolId: IDS.schoolPine, body });
    assert.equal(pineAsPine.statusCode, 404, pineAsPine.body);

    const self = await inject('POST', url(), { actorId: OP_PROPOSER, body });
    assert.equal(self.statusCode, 403, self.body);
    assert.equal(self.json().code, 'SELF_APPROVAL_FORBIDDEN');

    const glass = await inject('POST', url(), { actorId: OP_REVIEWER, body: { ...body, breakGlass: true } });
    assert.equal(glass.statusCode, 422, glass.body);
    assert.equal(glass.json().code, 'BREAK_GLASS_FORBIDDEN');
    const evidence = await inject('POST', url(), { actorId: OP_REVIEWER, body: { ...body, evidenceIds: ['ev-1'] } });
    assert.equal(evidence.statusCode, 422, evidence.body);
    assert.equal(evidence.json().code, 'EVIDENCE_REGISTRY_UNAVAILABLE');
    const narrative = await inject('POST', url(), { actorId: OP_REVIEWER, body: { ...body, custodyText: 'x' } });
    assert.equal(narrative.statusCode, 422, narrative.body);
    assert.equal(narrative.json().code, 'RESTRICTION_DETAIL_FORBIDDEN');
    const naming = await inject('POST', url(), { actorId: OP_REVIEWER, body: { ...body, reviewerUserId: OP_REVIEWER } });
    assert.equal(naming.statusCode, 422, naming.body);
    const authoring = await inject('POST', url(), {
      actorId: OP_REVIEWER,
      body: { ...body, proposedResolution: 'mark_collected' },
    });
    assert.equal(authoring.statusCode, 422, authoring.body);
    assert.equal(authoring.json().code, 'PROPOSAL_SERVER_OWNED');
    const forbiddenProposal = await inject('POST', `/v1/exceptions/${custodyCase}/resolution-proposals`, {
      actorId: OP_PROPOSER,
      body: { expectedVersion: caseVersion, proposedResolution: 'mark_collected' },
    });
    assert.equal(forbiddenProposal.statusCode, 422, forbiddenProposal.body);
    assert.equal(forbiddenProposal.json().code, 'RESOLUTION_FORBIDDEN');
    const { expectedVersion: _v, ...noVersion } = body;
    const missing = await inject('POST', url(), { actorId: OP_REVIEWER, body: noVersion });
    assert.equal(missing.statusCode, 409, missing.body);
    assert.equal(missing.json().code, 'VERSION_REQUIRED');
    const stale = await inject('POST', url(), { actorId: OP_REVIEWER, body: { ...body, expectedVersion: 9 } });
    assert.equal(stale.statusCode, 409, stale.body);
    assert.equal(stale.json().code, 'STALE_VERSION');

    const other = await createCase(OP_PROPOSER, { sessionId, type: 'unknown_tag' });
    const na = await inject('POST', `/v1/exceptions/${other.json().exceptionId}/secondary-approvals`, {
      actorId: OP_REVIEWER,
      body: { expectedVersion: 1, proposalId },
    });
    assert.equal(na.statusCode, 409, na.body);
    assert.equal(na.json().code, 'SECONDARY_REVIEW_NOT_APPLICABLE');
    const naProposal = await inject('POST', `/v1/exceptions/${other.json().exceptionId}/resolution-proposals`, {
      actorId: OP_PROPOSER,
      body: { expectedVersion: 1, proposedResolution: 'retain_missing_student' },
    });
    assert.equal(naProposal.statusCode, 409, naProposal.body);
    assert.equal(naProposal.json().code, 'SECONDARY_REVIEW_NOT_APPLICABLE');

    assert.equal(await count(`SELECT COUNT(*) AS c FROM exception_secondary_approval WHERE exception_id = ?`, [custodyCase]), 0);
  });

  it('records an authenticated approval that does not resolve or enable the type', async () => {
    const res = await inject('POST', `/v1/exceptions/${custodyCase}/secondary-approvals`, {
      actorId: OP_REVIEWER,
      body: { expectedVersion: caseVersion, proposalId },
    });
    assert.equal(res.statusCode, 201, res.body);
    const approval = res.json().approval;
    assert.equal(approval.reviewerUserId, OP_REVIEWER);
    assert.equal(approval.reviewerRole, 'exception_operator');
    assert.equal(approval.proposerUserId, OP_PROPOSER);
    assert.equal(approval.proposalId, proposalId);
    assert.equal(approval.proposedResolution, 'retain_missing_student');
    assert.equal(approval.valid, true);
    assert.equal(approval.authorizesResolution, false);
    assert.equal(approval.c3Action, 'unsupported');
    assert.equal(approval.clearsHold, false);
    assert.equal(approval.breakGlass, false);
    assert.ok(approval.proposalDigest);
    assert.equal(res.json().audit.action, 'exception_secondary_approval');
    caseVersion += 1;

    const after = await inject('GET', `/v1/exceptions/${custodyCase}`, { actorId: OP_PROPOSER });
    assert.equal(after.json().status, 'in_progress');
    assert.equal(after.json().version, caseVersion);
    assert.deepEqual(after.json().allowedResolutions, []);
    assert.equal(after.json().restrictionDetail, 'school record only');

    const resolve = await inject('POST', `/v1/exceptions/${custodyCase}/resolve`, {
      actorId: OP_PROPOSER,
      body: { expectedVersion: caseVersion, resolution: 'retain_missing_student', reason: 'approved by reviewer' },
    });
    assert.equal(resolve.statusCode, 422, resolve.body);
    assert.equal(resolve.json().code, 'RESOLUTION_NOT_ALLOWED');

    // Gate (kept for a later executable action): matches the approved proposal only.
    await assertSecondaryApprovalGate(db, actorCtx(OP_PROPOSER, ['exception_operator']), custodyCase, 'retain_missing_student');
    await expectApiError(
      () => assertSecondaryApprovalGate(db, actorCtx(OP_PROPOSER, ['exception_operator']), custodyCase, 'reconcile_duplicate_visit'),
      'SECONDARY_APPROVAL_INVALID',
    );
    // The reviewer cannot use their own approval to resolve.
    await expectApiError(
      () => assertSecondaryApprovalGate(db, actorCtx(OP_REVIEWER, ['exception_operator']), custodyCase, 'retain_missing_student'),
      'RESOLVER_IS_APPROVER',
    );
  });

  it('a changed proposal or evidence revision invalidates the prior approval', async () => {
    const next = await propose(custodyCase, caseVersion);
    caseVersion += 1;
    assert.equal(next.revision, 2);
    await expectApiError(
      () => assertSecondaryApprovalGate(db, actorCtx(OP_PROPOSER, ['exception_operator']), custodyCase, 'retain_missing_student'),
      'SECONDARY_APPROVAL_STALE',
    );
    const res = await inject('POST', `/v1/exceptions/${custodyCase}/secondary-approvals`, {
      actorId: IDS.userOakAdmin,
      body: { expectedVersion: caseVersion, proposalId: next.proposalId },
    });
    assert.equal(res.statusCode, 201, res.body);
    assert.equal(res.json().approval.reviewerRole, 'school_admin');
    caseVersion += 1;
    const rows = await db.all<{ proposal_revision: number; valid: number; invalidated_at: string | null }>(
      `SELECT proposal_revision, valid, invalidated_at FROM exception_secondary_approval WHERE exception_id = ? ORDER BY approved_at`,
      [custodyCase],
    );
    assert.equal(rows.length, 2);
    assert.equal(Number(rows[0]!.proposal_revision), 1);
    assert.equal(Number(rows[0]!.valid), 0);
    assert.ok(rows[0]!.invalidated_at);
    assert.equal(Number(rows[1]!.proposal_revision), 2);
    assert.equal(Number(rows[1]!.valid), 1);
    await assertSecondaryApprovalGate(db, actorCtx(OP_PROPOSER, ['exception_operator']), custodyCase, 'retain_missing_student');
    const restriction = await db.get<{ restriction_detail: string }>(
      `SELECT restriction_detail FROM exception_case WHERE id = ?`,
      [custodyCase],
    );
    assert.equal(restriction?.restriction_detail, 'school record only');
  });

  it('naming a reviewer is not approval; a reviewer who loses the role no longer counts', async () => {
    const named = await createCase(OP_PROPOSER, {
      sessionId,
      type: 'staff_disagreement',
      ownerUserId: OP_PROPOSER,
      secondaryReviewerUserId: OP_REVIEWER,
    });
    assert.equal(named.statusCode, 201, named.body);
    const id = named.json().exceptionId as string;
    await expectApiError(
      () => assertSecondaryApprovalGate(db, actorCtx(OP_PROPOSER, ['exception_operator']), id, 'retain_missing_student'),
      'SECONDARY_APPROVAL_REQUIRED',
    );
    const p = await propose(id, 1);
    await expectApiError(
      () => assertSecondaryApprovalGate(db, actorCtx(OP_PROPOSER, ['exception_operator']), id, 'retain_missing_student'),
      'SECONDARY_APPROVAL_REQUIRED',
    );
    const ok = await inject('POST', `/v1/exceptions/${id}/secondary-approvals`, {
      actorId: OP_REVIEWER,
      body: { expectedVersion: 2, proposalId: p.proposalId },
    });
    assert.equal(ok.statusCode, 201, ok.body);
    await db.run(`UPDATE membership SET deactivated_at = ? WHERE user_id = ? AND school_id = ?`, [
      new Date().toISOString(),
      OP_REVIEWER,
      IDS.schoolOak,
    ]);
    try {
      await expectApiError(
        () => assertSecondaryApprovalGate(db, actorCtx(OP_PROPOSER, ['exception_operator']), id, 'retain_missing_student'),
        'SECONDARY_APPROVAL_INVALID',
      );
    } finally {
      await db.run(`UPDATE membership SET deactivated_at = NULL WHERE user_id = ? AND school_id = ?`, [OP_REVIEWER, IDS.schoolOak]);
    }
  });

  it('no other eligible reviewer: a non-conflicted caller gets 409 NO_ELIGIBLE_REVIEWER only via role loss; the proposer gets 403 first', async () => {
    const created = await createCase(OP_PROPOSER, {
      sessionId,
      type: 'staff_disagreement',
      ownerUserId: OP_PROPOSER,
    });
    assert.equal(created.statusCode, 201, created.body);
    const id = created.json().exceptionId as string;
    const p = await propose(id, 1);
    const others = [OP_REVIEWER, IDS.userOakAdmin];
    const now = new Date().toISOString();
    for (const user of others) {
      await db.run(`UPDATE membership SET deactivated_at = ? WHERE user_id = ? AND school_id = ?`, [now, user, IDS.schoolOak]);
    }
    try {
      const eligible = await db.all<{ user_id: string; roles_json: string }>(
        `SELECT user_id, roles_json FROM membership WHERE school_id = ? AND deactivated_at IS NULL`,
        [IDS.schoolOak],
      );
      const remaining = eligible.filter((r) => /exception_operator|school_admin/.test(String(r.roles_json)));
      assert.deepEqual(remaining.map((r) => String(r.user_id)), [OP_PROPOSER]);
      // P2-042d obs c: both self-approval and no-eligible-reviewer hold; 403 wins.
      const res = await inject('POST', `/v1/exceptions/${id}/secondary-approvals`, {
        actorId: OP_PROPOSER,
        body: { expectedVersion: 2, proposalId: p.proposalId },
      });
      assert.equal(res.statusCode, 403, res.body);
      assert.equal(res.json().code, 'SELF_APPROVAL_FORBIDDEN');
    } finally {
      for (const user of others) {
        await db.run(`UPDATE membership SET deactivated_at = NULL WHERE user_id = ? AND school_id = ?`, [user, IDS.schoolOak]);
      }
    }
  });
});

describe('P2-042 C3 per-type enforcement, D1, E1', { concurrency: 1 }, () => {
  let sessionId = '';

  const FORBIDDEN_CONSTS = [
    'grantsGuardianAuthority',
    'clearsCustodyRestriction',
    'confirmsPhysicalHandoff',
    'authorizesExit',
    'marksCollected',
    'writesSignalState',
  ];

  const MAP: Record<
    string,
    { status: 'executable' | 'blocked' | 'unsupported'; resolution: string | null; blockCode: string | null; attempt: string; code: string | null }
  > = {
    unknown_tag: { status: 'unsupported', resolution: null, blockCode: null, attempt: 'disassociate_false_observation', code: 'RESOLUTION_NOT_ALLOWED' },
    unreadable_plate: { status: 'blocked', resolution: 'correct_misread_plate', blockCode: 'EVIDENCE_REGISTRY_UNAVAILABLE', attempt: 'correct_misread_plate', code: 'EVIDENCE_REQUIRED' },
    mismatched_tag_plate: { status: 'executable', resolution: 'disassociate_false_observation', blockCode: null, attempt: 'disassociate_false_observation', code: null },
    duplicate_active_visit: { status: 'blocked', resolution: 'reconcile_duplicate_visit', blockCode: 'WORKFLOW_MISSING', attempt: 'reconcile_duplicate_visit', code: 'RESOLUTION_ACTION_BLOCKED' },
    changed_driver: { status: 'unsupported', resolution: null, blockCode: null, attempt: 'reject_invalid_delegation', code: 'RESOLUTION_NOT_ALLOWED' },
    invalid_qr: { status: 'blocked', resolution: 'reject_invalid_delegation', blockCode: 'WORKFLOW_MISSING', attempt: 'reject_invalid_delegation', code: 'RESOLUTION_ACTION_BLOCKED' },
    missing_student: { status: 'blocked', resolution: 'retain_missing_student', blockCode: 'WORKFLOW_MISSING', attempt: 'retain_missing_student', code: 'RESOLUTION_ACTION_BLOCKED' },
    custody_restriction: { status: 'unsupported', resolution: null, blockCode: null, attempt: 'retain_missing_student', code: 'RESOLUTION_NOT_ALLOWED' },
    late_parent: { status: 'blocked', resolution: 'reschedule_pickup_method', blockCode: 'WORKFLOW_MISSING', attempt: 'reschedule_pickup_method', code: 'RESOLUTION_ACTION_BLOCKED' },
    stalled_vehicle: { status: 'unsupported', resolution: null, blockCode: null, attempt: 'reconcile_duplicate_visit', code: 'RESOLUTION_NOT_ALLOWED' },
    overtaking: { status: 'unsupported', resolution: null, blockCode: null, attempt: 'disassociate_false_observation', code: 'RESOLUTION_NOT_ALLOWED' },
    staff_disagreement: { status: 'unsupported', resolution: null, blockCode: null, attempt: 'retain_missing_student', code: 'RESOLUTION_NOT_ALLOWED' },
  };

  it('every one of the 12 types gets its single C3 row and the right refusal', async () => {
    ({ sessionId } = await newSession(DATE_3));
    assert.equal(Object.keys(MAP).length, 12);
    const delegationBefore = await db.get<{ state: string; version: number }>(
      `SELECT state, version FROM delegation WHERE id = ?`,
      [IDS.delegationJordanActive],
    );
    const changeRequestsBefore = await count(`SELECT COUNT(*) AS c FROM pickup_plan_change_request`);
    for (const [type, row] of Object.entries(MAP)) {
      if (row.status === 'executable') continue; // covered by the disassociation test
      const extra: Record<string, unknown> = {};
      if (type === 'invalid_qr') extra.delegationId = IDS.delegationJordanActive;
      if (type === 'late_parent' || type === 'missing_student') extra.studentId = IDS.studentJordan;
      const created = await createCase(OP_PROPOSER, { sessionId, type, ...extra });
      assert.equal(created.statusCode, 201, `${type}: ${created.body}`);
      const dto = created.json();
      assert.deepEqual(dto.allowedResolutions, [], type);
      assert.equal(dto.resolutionActions.length, 1, type);
      const action = dto.resolutionActions[0];
      assert.equal(action.exceptionType, type);
      assert.equal(action.status, row.status, type);
      assert.equal(action.resolution, row.resolution, type);
      assert.equal(action.blockCode, row.blockCode, type);
      for (const key of FORBIDDEN_CONSTS) assert.equal(action[key], false, `${type}.${key}`);

      const res = await inject('POST', `/v1/exceptions/${dto.exceptionId}/resolve`, {
        actorId: OP_PROPOSER,
        body: { expectedVersion: 1, resolution: row.attempt, reason: 'synthetic attempt' },
      });
      assert.equal(res.statusCode, 422, `${type}: ${res.body}`);
      assert.equal(res.json().code, row.code, type);

      const forbidden = await inject('POST', `/v1/exceptions/${dto.exceptionId}/resolve`, {
        actorId: OP_PROPOSER,
        body: { expectedVersion: 1, resolution: 'mark_collected', reason: 'never' },
      });
      assert.equal(forbidden.statusCode, 422, forbidden.body);
      assert.equal(forbidden.json().code, 'RESOLUTION_FORBIDDEN');

      const after = await inject('GET', `/v1/exceptions/${dto.exceptionId}`, { actorId: OP_PROPOSER });
      assert.equal(after.json().status, 'open', type);
      assert.equal(after.json().version, 1, type);
    }
    const delegationAfter = await db.get<{ state: string; version: number }>(
      `SELECT state, version FROM delegation WHERE id = ?`,
      [IDS.delegationJordanActive],
    );
    assert.deepEqual(delegationAfter, delegationBefore, 'guardian-only revoke not used');
    assert.equal(await count(`SELECT COUNT(*) AS c FROM pickup_plan_change_request`), changeRequestsBefore);
  });

  it('D1: non-empty evidence refs are EVIDENCE_REGISTRY_UNAVAILABLE; empty is EVIDENCE_REQUIRED where required', async () => {
    const withRefs = await createCase(OP_PROPOSER, { sessionId, type: 'unreadable_plate', evidenceRefs: ['ev-1'] });
    assert.equal(withRefs.statusCode, 422, withRefs.body);
    assert.equal(withRefs.json().code, 'EVIDENCE_REGISTRY_UNAVAILABLE');
    const created = await createCase(OP_PROPOSER, { sessionId, type: 'unreadable_plate', evidenceRefs: [] });
    assert.equal(created.statusCode, 201, created.body);
    const id = created.json().exceptionId;
    for (const [evidenceRefs, code] of [
      [undefined, 'EVIDENCE_REQUIRED'],
      [[], 'EVIDENCE_REQUIRED'],
      [['ev-1'], 'EVIDENCE_REGISTRY_UNAVAILABLE'],
    ] as const) {
      const body: Record<string, unknown> = { expectedVersion: 1, resolution: 'correct_misread_plate', reason: 'plate fix' };
      if (evidenceRefs !== undefined) body.evidenceRefs = evidenceRefs;
      const res = await inject('POST', `/v1/exceptions/${id}/resolve`, { actorId: OP_PROPOSER, body });
      assert.equal(res.statusCode, 422, res.body);
      assert.equal(res.json().code, code);
    }
  });

  it('E1: custody text is rejected on create, resolve, close, reopen, and approval', async () => {
    for (const key of ['restrictionDetail', 'custodyNarrative', 'custodyText', 'narrative']) {
      const res = await createCase(OP_PROPOSER, { sessionId, type: 'custody_restriction', [key]: 'story' });
      assert.equal(res.statusCode, 422, res.body);
      assert.equal(res.json().code, 'RESTRICTION_DETAIL_FORBIDDEN');
    }
    const created = await createCase(OP_PROPOSER, { sessionId, type: 'unknown_tag' });
    const res = await inject('POST', `/v1/exceptions/${created.json().exceptionId}/resolve`, {
      actorId: OP_PROPOSER,
      body: { expectedVersion: 1, resolution: 'disassociate_false_observation', reason: 'x', custodyNarrative: 'story' },
    });
    assert.equal(res.statusCode, 422, res.body);
    assert.equal(res.json().code, 'RESTRICTION_DETAIL_FORBIDDEN');
    const reopen = await inject('POST', `/v1/sessions/${sessionId}/reopen`, {
      actorId: IDS.userOakAdmin,
      body: { expectedVersion: 2, reason: 'x', narrative: 'story' },
    });
    assert.equal(reopen.statusCode, 422, reopen.body);
    assert.equal(reopen.json().code, 'RESTRICTION_DETAIL_FORBIDDEN');
  });
});

describe('P2-042 mismatched_tag_plate disassociation is not exception resolution', { concurrency: 1 }, () => {
  it('RCC visit resolve unknown:true persists a disassociation; the case stays open until a separate resolve', async () => {
    const { sessionId } = await newSession(DATE_4);
    const visitId = await insertVisit(sessionId, 'needs_resolution', true);
    const created = await createCase(IDS.userOakRcc, { sessionId, type: 'mismatched_tag_plate', visitId });
    assert.equal(created.statusCode, 201, created.body);
    const caseId = created.json().exceptionId as string;
    assert.deepEqual(created.json().allowedResolutions, ['disassociate_false_observation']);
    assert.equal(created.json().resolutionActions[0].status, 'executable');
    assert.equal(created.json().visitDisassociation, null);

    const visit = await inject('POST', `/v1/visits/${visitId}/resolve`, {
      actorId: IDS.userOakRcc,
      body: { expectedVersion: 1, unknown: true },
    });
    assert.equal(visit.statusCode, 200, visit.body);
    assert.equal(visit.json().disassociated, true);
    assert.equal(visit.json().vehicleId, null);
    assert.equal(visit.json().familyId, null);
    assert.equal(visit.json().disassociation.resolvesException, false);
    assert.equal(visit.json().disassociation.actorId, IDS.userOakRcc);
    const record = await db.get<{ prior_vehicle_id: string; prior_family_id: string }>(
      `SELECT prior_vehicle_id, prior_family_id FROM visit_disassociation WHERE visit_id = ?`,
      [visitId],
    );
    assert.equal(record?.prior_vehicle_id, IDS.vehicleOak);
    assert.equal(record?.prior_family_id, IDS.familyOak);

    const open = await inject('GET', `/v1/exceptions/${caseId}`, { actorId: IDS.userOakRcc });
    assert.equal(open.statusCode, 200, open.body);
    assert.equal(open.json().status, 'open');
    assert.equal(open.json().version, 1);
    assert.equal(open.json().visitDisassociation.visitId, visitId);
    assert.equal(open.json().visitDisassociation.resolvesException, false);
    assert.equal(
      await count(`SELECT COUNT(*) AS c FROM outbox_event WHERE event_type = 'exception.resolved' AND aggregate_id = ?`, [caseId]),
      0,
    );

    // RCC still cannot resolve the exception. Evidence refs still rejected.
    const rcc = await inject('POST', `/v1/exceptions/${caseId}/resolve`, {
      actorId: IDS.userOakRcc,
      body: { expectedVersion: 1, resolution: 'disassociate_false_observation', reason: 'false plate' },
    });
    assert.equal(rcc.statusCode, 403, rcc.body);
    const refs = await inject('POST', `/v1/exceptions/${caseId}/resolve`, {
      actorId: OP_PROPOSER,
      body: { expectedVersion: 1, resolution: 'disassociate_false_observation', reason: 'x', evidenceRefs: ['ev'] },
    });
    assert.equal(refs.statusCode, 422, refs.body);
    assert.equal(refs.json().code, 'EVIDENCE_REGISTRY_UNAVAILABLE');

    // Separate permitted resolve by exception_operator. Uses the recorded disassociation.
    const resolved = await inject('POST', `/v1/exceptions/${caseId}/resolve`, {
      actorId: OP_PROPOSER,
      body: { expectedVersion: 1, resolution: 'disassociate_false_observation', reason: 'false plate' },
    });
    assert.equal(resolved.statusCode, 200, resolved.body);
    assert.equal(resolved.json().exception.status, 'resolved');
    assert.equal(resolved.json().audit.action, 'exception_resolve');
    assert.equal(await count(`SELECT COUNT(*) AS c FROM visit_disassociation WHERE visit_id = ?`, [visitId]), 1);
    const visitAfter = await db.get<{ state: string; version: number }>(`SELECT state, version FROM vehicle_visit WHERE id = ?`, [visitId]);
    assert.equal(visitAfter?.state, 'queued');
    assert.equal(Number(visitAfter?.version), 2);
  });

  it('without a disassociation and with the visit already resolved, the workflow target is missing', async () => {
    const { sessionId } = await newSession(DATE_5);
    const visitId = await insertVisit(sessionId, 'queued', true);
    const created = await createCase(OP_PROPOSER, { sessionId, type: 'mismatched_tag_plate', visitId });
    const res = await inject('POST', `/v1/exceptions/${created.json().exceptionId}/resolve`, {
      actorId: OP_PROPOSER,
      body: { expectedVersion: 1, resolution: 'disassociate_false_observation', reason: 'false plate' },
    });
    assert.equal(res.statusCode, 422, res.body);
    assert.equal(res.json().code, 'WORKFLOW_TARGET_MISSING');
  });
});

describe('P2-042 role boundaries', () => {
  it('Oak RCC stays rcc_operator + pickup_staff; seeded cover user stays pickup_staff', async () => {
    const rcc = await inject('GET', '/v1/me', { actorId: IDS.userOakRcc });
    assert.deepEqual(rcc.json().memberships[0].roles, ['rcc_operator', 'pickup_staff']);
    const cover = await inject('GET', '/v1/me', { actorId: IDS.userOakExceptionCover });
    assert.deepEqual(cover.json().memberships[0].roles, ['pickup_staff']);
  });
});
