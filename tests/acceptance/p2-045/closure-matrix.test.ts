/**
 * TASK-P2-045 — RG-016 A2/B1/C3/D1/E1 QA verification over real HTTP (signed-synthetic).
 *
 * Oracles: docs/architecture/RG016_SESSION_CLOSE_AND_RESOLUTIONS.md (cited as RG016:<line>) and
 * packages/contracts/openapi/openapi.yaml. Not copied from cloud-api.
 * Distinct QA identities (harness.ts QA.*). userOakRcc is read only (never elevated).
 * RG-016 and SEC-004 stay open; this is not an acceptance gate for them. G1 not expanded.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { startHarness, makeCaller, count, record, jsonCol, IDS, QA, type Harness, type ApiResult } from './harness.ts';

const EVID = process.env.P2045_EVIDENCE_DIR ?? path.resolve('evidence/test-runs/2026-10-09-p2-045');
const PORT = Number(process.env.P2045_API_PORT ?? 4072);
const LOG = path.join(EVID, 'logs', `closure-matrix-results-${process.env.CLOUD_DB_DRIVER || 'sqljs'}.jsonl`);

let h: Harness;
let call: ReturnType<typeof makeCaller>;
let dateSeq = 0;

function rec(item: string, check: string, expected: string, actual: unknown) {
  record(LOG, { suite: 'closure-matrix', driver: h?.driver, item, check, expected, actual });
}
function expectCode(r: ApiResult, status: number, code: string | null, item: string, check: string) {
  rec(item, check, `${status}${code ? ' ' + code : ''}`, { status: r.status, code: r.code });
  assert.equal(r.status, status, `${check}: ${JSON.stringify(r.body)}`);
  if (code) assert.equal(r.code, code, `${check}: ${JSON.stringify(r.body)}`);
}

async function newSession(): Promise<{ sessionId: string; version: number }> {
  dateSeq += 1;
  const schoolDate = `2027-01-${String(dateSeq).padStart(2, '0')}`;
  const c = await call('POST', '/v1/sessions', QA.adminA, { schoolId: IDS.schoolOak, schoolDate, mode: 'STANDARD', policyRevision: 1 });
  assert.equal(c.status, 201, JSON.stringify(c.body));
  const s = await call('POST', `/v1/sessions/${c.body.sessionId}/start`, QA.adminA, { expectedVersion: 1 });
  assert.equal(s.status, 200, JSON.stringify(s.body));
  return { sessionId: c.body.sessionId, version: Number(s.body.version ?? 2) };
}
async function sessionRow(id: string) {
  return h.db.get<{ status: string; version: number }>(`SELECT status, version FROM dismissal_session WHERE id = ?`, [id]);
}
async function visitWithStudent(sessionId: string, studentId: string) {
  const v = await call('POST', '/v1/visits', QA.rccOnly, { sessionId, laneId: 'lane-1', vehicleId: IDS.vehicleOak, studentIds: [studentId] });
  assert.equal(v.status, 201, JSON.stringify(v.body));
  const d = await h.db.get<{ id: string; version: number }>(`SELECT id, version FROM student_dismissal WHERE session_id = ? AND student_id = ?`, [sessionId, studentId]);
  return { visitId: v.body.visitId as string, dismissalId: String(d!.id), dismissalVersion: Number(d!.version) };
}
async function createCase(actor: string, body: Record<string, unknown>) {
  return call('POST', '/v1/exceptions', actor, { severity: 'high', reason: 'P2-045 synthetic case', ...body });
}
/**
 * P2-131a7 handoff §14.6 item 1: settle the provisioned roster (ADR-014 R2) through product routes before the close
 * under test, so close reaches the step the original oracle targets (HELD_STAFF_REQUIRED / RECONCILIATION_INCOMPLETE /
 * ACKNOWLEDGEMENT_INCOMPLETE). Every `expected` row not in `keepExpected` is recorded `absent` by classroom_staff
 * (POST /dismissals/{id}/mark-absent); the version is read from the row itself. No manual DB writes.
 */
async function settleExpected(sessionId: string, keepExpected: string[] = []): Promise<number> {
  const rows = await h.db.all<{ id: string; student_id: string; version: number; state: string }>(
    `SELECT id, student_id, version, state FROM student_dismissal WHERE session_id = ? ORDER BY id`, [sessionId]);
  let settled = 0;
  for (const r of rows) {
    if (r.state !== 'expected' || keepExpected.includes(r.student_id)) continue;
    const m = await call('POST', `/v1/dismissals/${r.id}/mark-absent`, IDS.userOakTeacher, { expectedVersion: Number(r.version) });
    assert.equal(m.status, 200, `settle ${r.student_id}: ${JSON.stringify(m.body)}`);
    settled += 1;
  }
  return settled;
}
const RECON = () => randomUUID();
const ack = (caseId: string) => ({ caseId, reasonForRemainingOpen: 'awaiting_follow_up', nextFollowUp: 'next_school_day' });

before(async () => {
  h = await startHarness({ port: PORT, dbPath: path.join(EVID, 'db', 'qa-closure-matrix.sqlite') });
  call = makeCaller(h.baseUrl);
});
after(async () => {
  await h?.close();
});

// ---------------------------------------------------------------- 0. identities
describe('0 identities', () => {
  it('QA identities hold the intended roles; userOakRcc unchanged (rcc_operator+pickup_staff)', async () => {
    const roles = async (id: string) => (await call('GET', '/v1/me', id)).body?.memberships?.find((m: any) => m.schoolId === IDS.schoolOak)?.roles;
    assert.deepEqual(await roles(QA.adminA), ['school_admin']);
    assert.deepEqual(await roles(QA.proposer), ['exception_operator']);
    assert.deepEqual(await roles(QA.rccOnly), ['rcc_operator']);
    const oakRcc = await roles(IDS.userOakRcc);
    rec('0', 'userOakRcc roles', "['rcc_operator','pickup_staff']", oakRcc);
    assert.deepEqual(oakRcc, ['rcc_operator', 'pickup_staff']);
  });
});

// ---------------------------------------------------------------- 1. A2
describe('1 A2 server enforcement', { concurrency: 1 }, () => {
  it('1a DISPOSITION_INCOMPLETE then HELD_STAFF_REQUIRED (RG016:31-32)', async () => {
    const { sessionId, version } = await newSession();
    const { dismissalId, dismissalVersion } = await visitWithStudent(sessionId, IDS.studentAlice);
    const close = () => call('POST', `/v1/sessions/${sessionId}/close`, QA.adminA, { expectedVersion: version, reconciliationReportId: RECON(), unresolvedCaseAcknowledgements: [] });
    expectCode(await close(), 409, 'DISPOSITION_INCOMPLETE', '1', 'close with an expected (undispositioned) student');
    const hold = await call('POST', `/v1/dismissals/${dismissalId}/hold`, QA.pickupOnly, { expectedVersion: dismissalVersion, reason: 'synthetic hold' });
    assert.equal(hold.status, 200, JSON.stringify(hold.body));
    assert.equal(hold.body.responsibleStaffId, null);
    // Precedence (§14.1 step 3 before step 4): held without staff + other rows still expected -> DISPOSITION_INCOMPLETE.
    expectCode(await close(), 409, 'DISPOSITION_INCOMPLETE', '1', 'held without staff while other provisioned rows are still expected');
    await settleExpected(sessionId);
    expectCode(await close(), 409, 'HELD_STAFF_REQUIRED', '1', 'close with held student without named staff (other rows settled)');
    const s = await sessionRow(sessionId);
    assert.equal(s?.status, 'active');
    assert.equal(Number(s?.version), version);
    assert.equal(await count(h.db, `SELECT COUNT(*) AS c FROM session_closure_report WHERE session_id = ?`, [sessionId]), 0);
  });

  it('1b RECONCILIATION_INCOMPLETE with a queued visit; any client recon id cannot bypass (RG016:33)', async () => {
    const { sessionId, version } = await newSession();
    const { dismissalId, dismissalVersion } = await visitWithStudent(sessionId, IDS.studentBob);
    const bad = await call('POST', `/v1/dismissals/${dismissalId}/hold`, QA.pickupOnly, { expectedVersion: dismissalVersion, reason: 'hold', responsibleStaffId: IDS.userOakGuardianAvery });
    expectCode(bad, 422, 'RESPONSIBLE_STAFF_INVALID', '1', 'hold naming a guardian as responsible staff');
    const hold = await call('POST', `/v1/dismissals/${dismissalId}/hold`, QA.pickupOnly, { expectedVersion: dismissalVersion, reason: 'hold', responsibleStaffId: QA.heldStaff });
    assert.equal(hold.status, 200, JSON.stringify(hold.body));
    assert.equal(hold.body.responsibleStaffId, QA.heldStaff);
    await settleExpected(sessionId);
    for (const id of [RECON(), '00000000-0000-4000-8000-000000000000']) {
      const r = await call('POST', `/v1/sessions/${sessionId}/close`, QA.adminA, { expectedVersion: version, reconciliationReportId: id, unresolvedCaseAcknowledgements: [] });
      expectCode(r, 409, 'RECONCILIATION_INCOMPLETE', '1', `close with queued visit, recon id ${id}`);
    }
    assert.equal((await sessionRow(sessionId))?.status, 'active');
  });

  it('1c unresolved case: no ack, and no owner even with ack -> ACKNOWLEDGEMENT_INCOMPLETE (RG016:34)', async () => {
    const { sessionId, version } = await newSession();
    const c = await createCase(QA.creator, { sessionId, type: 'stalled_vehicle' });
    assert.equal(c.status, 201, JSON.stringify(c.body));
    assert.equal(c.body.ownerUserId ?? null, null);
    const close = (acks: unknown[]) => call('POST', `/v1/sessions/${sessionId}/close`, QA.adminA, { expectedVersion: version, reconciliationReportId: RECON(), unresolvedCaseAcknowledgements: acks });
    await settleExpected(sessionId);
    expectCode(await close([]), 409, 'ACKNOWLEDGEMENT_INCOMPLETE', '1', 'unresolved case, no acknowledgement');
    expectCode(await close([ack(c.body.exceptionId)]), 409, 'ACKNOWLEDGEMENT_INCOMPLETE', '1', 'unresolved case without named owner, with acknowledgement');
    // Client-supplied actor/timestamp on an ack is rejected (RG016:34; additionalProperties false).
    const forged = await close([{ ...ack(c.body.exceptionId), acknowledgingActorId: QA.adminB }]);
    rec('1', 'ack with client acknowledgingActorId', '422', { status: forged.status, code: forged.code });
    assert.equal(forged.status, 422, JSON.stringify(forged.body));
    // Owned case, ack missing -> also incomplete.
    const owned = await createCase(QA.creator, { sessionId, type: 'overtaking', ownerUserId: QA.owner });
    assert.equal(owned.status, 201, JSON.stringify(owned.body));
    expectCode(await close([ack(owned.body.exceptionId)]), 409, 'ACKNOWLEDGEMENT_INCOMPLETE', '1', 'one of two cases acknowledged (other unowned)');
    assert.equal((await sessionRow(sessionId))?.status, 'active');
  });

  // Valid close -> reopen -> re-close on one session with a held student and an owned open case.
  const S: { sessionId: string; version: number; dismissalId: string; visitId: string; caseId: string; report1: string; report1Row: string } =
    { sessionId: '', version: 0, dismissalId: '', visitId: '', caseId: '', report1: '', report1Row: '' };
  let effectsBefore: unknown = null;

  async function effectsSnapshot() {
    return {
      dismissals: await h.db.all(`SELECT id, state, version, release_commit_id FROM student_dismissal WHERE session_id = ? ORDER BY id`, [S.sessionId]),
      signals: await count(h.db, `SELECT COUNT(*) AS c FROM signal_command`),
      reservations: await h.db.all(`SELECT * FROM release_reservation ORDER BY id`),
      qr: await h.db.all(`SELECT * FROM qr_presentation ORDER BY id`),
      delegations: await h.db.all(`SELECT id, status FROM delegation ORDER BY id`).catch(async () => h.db.all(`SELECT * FROM delegation ORDER BY id`)),
      cases: await h.db.all(`SELECT id, state, version FROM exception_case WHERE session_id = ? ORDER BY id`, [S.sessionId]),
    };
  }

  it('1d valid close by school_admin; acknowledgement does not clear hold, resolve, or mark collected (RG016:36, 40)', async () => {
    const { sessionId, version } = await newSession();
    S.sessionId = sessionId;
    // P2-131a7 §14.6 item 1: hold the provisioned (unbound) row through the product route, so no queued visit is left
    // unreconciled; the previous fixture created a visit and forced it to exited with a direct UPDATE.
    const d0 = await h.db.get<{ id: string; version: number }>(`SELECT id, version FROM student_dismissal WHERE session_id = ? AND student_id = ?`, [sessionId, IDS.studentAlice]);
    assert.ok(d0, 'Alice provisioned row missing');
    const v = { dismissalId: String(d0!.id), dismissalVersion: Number(d0!.version), visitId: '' };
    S.dismissalId = v.dismissalId;
    S.visitId = v.visitId;
    const hold = await call('POST', `/v1/dismissals/${v.dismissalId}/hold`, QA.pickupOnly, { expectedVersion: v.dismissalVersion, reason: 'hold', responsibleStaffId: QA.heldStaff });
    assert.equal(hold.status, 200, JSON.stringify(hold.body));
    await settleExpected(sessionId);
    const c = await createCase(QA.creator, { sessionId, type: 'stalled_vehicle', ownerUserId: QA.owner });
    assert.equal(c.status, 201, JSON.stringify(c.body));
    S.caseId = c.body.exceptionId;
    const caseStatusBefore = c.body.status;
    S.version = version;
    const r = await call('POST', `/v1/sessions/${sessionId}/close`, QA.adminA, {
      expectedVersion: version, reconciliationReportId: RECON(), unresolvedCaseAcknowledgements: [ack(S.caseId)],
    });
    rec('1', 'valid close', '200 closed; report immutable; ack consts false', { status: r.status, code: r.code, sessionStatus: r.body?.session?.status });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.session.status, 'closed');
    const rep = r.body.closureReport;
    assert.equal(rep.immutable, true);
    assert.equal(rep.clearsHolds, false);
    assert.equal(rep.marksCollected, false);
    assert.equal(rep.unresolvedCasesRemainOpen, true);
    assert.equal(rep.closedByActorId, QA.adminA);
    assert.equal(rep.acknowledgements.length, 1);
    const a = rep.acknowledgements[0];
    assert.equal(a.acknowledgingActorId, QA.adminA);
    assert.equal(a.clearsHold, false);
    assert.equal(a.resolvesCase, false);
    assert.equal(a.marksCollected, false);
    assert.equal(r.body.audit.action, 'session_close');
    assert.deepEqual(rep.studentDispositionCounts.find((x: any) => x.disposition === 'held')?.count, 1);
    S.report1 = rep.closureReportId;
    S.version = Number(r.body.session.version);
    // Backend state: hold kept with named staff, case not resolved, nothing handed over.
    const d = await h.db.get<{ state: string }>(`SELECT state FROM student_dismissal WHERE id = ?`, [v.dismissalId]);
    assert.equal(d?.state, 'held');
    const g = await call('GET', `/v1/exceptions/${S.caseId}`, QA.owner);
    rec('1', 'case after close', `status ${caseStatusBefore} (not resolved)`, g.body?.status);
    assert.equal(g.body.status, caseStatusBefore);
    assert.notEqual(g.body.status, 'resolved');
    const row = await h.db.get<{ report_json: string }>(`SELECT * FROM session_closure_report WHERE id = ?`, [S.report1]);
    S.report1Row = JSON.stringify(row);
    assert.ok(row);
    assert.equal(await count(h.db, `SELECT COUNT(*) AS c FROM outbox_event WHERE event_type = 'session.closed' AND aggregate_id = ?`, [sessionId]), 1);
    // Already closed.
    expectCode(await call('POST', `/v1/sessions/${sessionId}/close`, QA.adminA, { expectedVersion: S.version, reconciliationReportId: RECON(), unresolvedCaseAcknowledgements: [ack(S.caseId)] }), 409, 'ALREADY_CLOSED', '1', 'close an already closed session');
  });

  it('1e reopen is audited, no replay, no handoff change, report unchanged (RG016:40, 48)', async () => {
    effectsBefore = await effectsSnapshot();
    const auditBefore = await count(h.db, `SELECT COUNT(*) AS c FROM audit_event WHERE action = 'session_reopen' AND entity_id = ?`, [S.sessionId]);
    expectCode(await call('POST', `/v1/sessions/${S.sessionId}/reopen`, QA.adminA, { expectedVersion: S.version }), 422, null, '1', 'reopen without reason');
    const r = await call('POST', `/v1/sessions/${S.sessionId}/reopen`, QA.adminA, { expectedVersion: S.version, reason: 'Reconciliation found a late correction' });
    rec('1', 'reopen', '200 reopened; consts; same report id', { status: r.status, body: r.body && { ...r.body, session: r.body.session?.status } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.session.status, 'reopened');
    assert.equal(r.body.closureReportId, S.report1);
    assert.equal(r.body.closureReportUnchanged, true);
    assert.equal(r.body.replaysCommands, false);
    assert.equal(r.body.restoresConsumedAuthorizations, false);
    assert.equal(r.body.changesHandoffStatus, false);
    assert.equal(r.body.audit.action, 'session_reopen');
    assert.equal(r.body.audit.actorId, QA.adminA);
    assert.equal(await count(h.db, `SELECT COUNT(*) AS c FROM audit_event WHERE action = 'session_reopen' AND entity_id = ?`, [S.sessionId]), auditBefore + 1);
    assert.equal(await count(h.db, `SELECT COUNT(*) AS c FROM outbox_event WHERE event_type = 'session.reopened' AND aggregate_id = ?`, [S.sessionId]), 1);
    const effectsAfter = await effectsSnapshot();
    rec('1', 'reopen side effects', 'dismissals/signals/reservations/qr/delegations/cases unchanged', { same: JSON.stringify(effectsAfter) === JSON.stringify(effectsBefore) });
    assert.deepEqual(effectsAfter, effectsBefore);
    const row = await h.db.get(`SELECT * FROM session_closure_report WHERE id = ?`, [S.report1]);
    assert.equal(JSON.stringify(row), S.report1Row);
    S.version = Number(r.body.session.version);
    expectCode(await call('POST', `/v1/sessions/${S.sessionId}/reopen`, QA.adminA, { expectedVersion: S.version, reason: 'Reconciliation found a late correction' }), 409, 'NOT_CLOSED', '1', 'reopen a reopened session');
  });

  it('1f re-close creates a NEW report; the first report is byte-identical (RG016:48)', async () => {
    const r = await call('POST', `/v1/sessions/${S.sessionId}/close`, QA.adminA, {
      expectedVersion: S.version, reconciliationReportId: RECON(), unresolvedCaseAcknowledgements: [ack(S.caseId)],
    });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const rep2 = r.body.closureReport;
    rec('1', 're-close', 'new closureReportId, higher sessionVersionClosed, old row unchanged', { report1: S.report1, report2: rep2.closureReportId, v2: rep2.sessionVersionClosed });
    assert.notEqual(rep2.closureReportId, S.report1);
    const r1 = jsonCol(JSON.parse(S.report1Row).report_json); // driver-neutral read (P2-045 final)
    assert.ok(rep2.sessionVersionClosed > r1.sessionVersionClosed);
    assert.equal(r.body.session.closureReportId ?? rep2.closureReportId, rep2.closureReportId);
    const row = await h.db.get(`SELECT * FROM session_closure_report WHERE id = ?`, [S.report1]);
    assert.equal(JSON.stringify(row), S.report1Row);
    assert.equal(await count(h.db, `SELECT COUNT(*) AS c FROM session_closure_report WHERE session_id = ?`, [S.sessionId]), 2);
    assert.equal((await h.db.get<{ state: string }>(`SELECT state FROM student_dismissal WHERE id = ?`, [S.dismissalId]))?.state, 'held');
    S.version = Number(r.body.session.version);
  });

  // ---------------------------------------------------------------- 2/3 role + version on close/reopen
  it('2/3 close & reopen: rcc_operator, userOakRcc, exception_operator, pickup_staff, guardian denied; VERSION_REQUIRED; STALE_VERSION', async () => {
    const { sessionId, version } = await newSession();
    const body = { expectedVersion: version, reconciliationReportId: RECON(), unresolvedCaseAcknowledgements: [] };
    const deniedActors: Array<[string, string]> = [
      ['rcc_operator (QA)', QA.rccOnly], ['rcc_operator+pickup (userOakRcc, unchanged)', IDS.userOakRcc],
      ['exception_operator', QA.reviewer], ['pickup_staff', QA.pickupOnly], ['guardian', IDS.userOakGuardianAvery],
    ];
    for (const [label, id] of deniedActors) {
      const r = await call('POST', `/v1/sessions/${sessionId}/close`, id, body);
      expectCode(r, 403, label === 'guardian' ? null : 'ROLE_DENIED', '2', `close as ${label}`);
    }
    expectCode(await call('POST', `/v1/sessions/${sessionId}/close`, QA.adminA, { reconciliationReportId: RECON(), unresolvedCaseAcknowledgements: [] }), 409, 'VERSION_REQUIRED', '3', 'close without expectedVersion');
    expectCode(await call('POST', `/v1/sessions/${sessionId}/close`, QA.adminA, { ...body, expectedVersion: version - 1 }), 409, 'STALE_VERSION', '3', 'close with stale expectedVersion');
    await settleExpected(sessionId); // §14.6 item 1: roster settled so the reopen checks below get a real 200 close
    const ok = await call('POST', `/v1/sessions/${sessionId}/close`, QA.adminA, body);
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const v2 = Number(ok.body.session.version);
    for (const [label, id] of deniedActors) {
      const r = await call('POST', `/v1/sessions/${sessionId}/reopen`, id, { expectedVersion: v2, reason: 'x' });
      expectCode(r, 403, label === 'guardian' ? null : 'ROLE_DENIED', '2', `reopen as ${label}`);
    }
    expectCode(await call('POST', `/v1/sessions/${sessionId}/reopen`, QA.adminA, { reason: 'x' }), 409, 'VERSION_REQUIRED', '3', 'reopen without expectedVersion');
    expectCode(await call('POST', `/v1/sessions/${sessionId}/reopen`, QA.adminA, { expectedVersion: v2 - 1, reason: 'Reconciliation found a late correction' }), 409, 'STALE_VERSION', '3', 'reopen with stale expectedVersion');
    assert.equal((await sessionRow(sessionId))?.status, 'closed');
  });
  // ---------------------------------------------------------------- P2-131a7 §14.6 item 2 additions
  it('P2-131a7 DISPOSITION_INCOMPLETE: fresh session, provisioned expected rows, valid ack list -> 409 with remaining list; unchanged', async () => {
    const { sessionId, version } = await newSession();
    const before = await sessionRow(sessionId);
    const expectedRows = await h.db.all<{ student_id: string }>(`SELECT student_id FROM student_dismissal WHERE session_id = ? AND state = 'expected'`, [sessionId]);
    assert.ok(expectedRows.length >= 1, 'no provisioned expected rows');
    const r = await call('POST', `/v1/sessions/${sessionId}/close`, QA.adminA, { expectedVersion: version, reconciliationReportId: RECON(), unresolvedCaseAcknowledgements: [] });
    rec('a7', 'fresh-session DISPOSITION_INCOMPLETE', `409 DISPOSITION_INCOMPLETE; remainingCount ${expectedRows.length}`, { status: r.status, code: r.code, details: r.body?.details });
    assert.equal(r.status, 409, JSON.stringify(r.body));
    assert.equal(r.code, 'DISPOSITION_INCOMPLETE', JSON.stringify(r.body));
    assert.equal(Number(r.body.details?.remainingCount), expectedRows.length, JSON.stringify(r.body.details));
    const rem = r.body.details?.remainingStudents ?? [];
    assert.equal(rem.length, expectedRows.length);
    for (const x of rem) assert.equal(x.state, 'expected', JSON.stringify(x));
    const after = await sessionRow(sessionId);
    assert.equal(after?.status, before?.status);
    assert.equal(Number(after?.version), Number(before?.version));
    assert.equal(await count(h.db, `SELECT COUNT(*) AS c FROM session_closure_report WHERE session_id = ?`, [sessionId]), 0);
  });

  it('P2-131a7 precedence: one held row without staff plus one still expected row -> DISPOSITION_INCOMPLETE (not HELD_STAFF_REQUIRED)', async () => {
    const { sessionId, version } = await newSession();
    const bob = await h.db.get<{ id: string; version: number }>(`SELECT id, version FROM student_dismissal WHERE session_id = ? AND student_id = ?`, [sessionId, IDS.studentBob]);
    assert.ok(bob);
    const hold = await call('POST', `/v1/dismissals/${bob!.id}/hold`, QA.pickupOnly, { expectedVersion: Number(bob!.version), reason: 'unnamed hold' });
    assert.equal(hold.status, 200, JSON.stringify(hold.body));
    assert.equal(hold.body.responsibleStaffId ?? null, null);
    // settle all expected rows except Alice, so exactly one expected row remains
    await settleExpected(sessionId, [IDS.studentAlice]);
    const states = await h.db.all<{ student_id: string; state: string }>(`SELECT student_id, state FROM student_dismissal WHERE session_id = ? ORDER BY student_id`, [sessionId]);
    assert.equal(states.filter((s) => s.state === 'expected').length, 1, JSON.stringify(states));
    assert.equal(states.filter((s) => s.state === 'held').length, 1, JSON.stringify(states));
    const r = await call('POST', `/v1/sessions/${sessionId}/close`, QA.adminA, { expectedVersion: version, reconciliationReportId: RECON(), unresolvedCaseAcknowledgements: [] });
    rec('a7', 'precedence held-unnamed + expected', '409 DISPOSITION_INCOMPLETE', { status: r.status, code: r.code });
    assert.equal(r.status, 409, JSON.stringify(r.body));
    assert.equal(r.code, 'DISPOSITION_INCOMPLETE', JSON.stringify(r.body));
    assert.equal((await sessionRow(sessionId))?.status, 'active');
  });
});

// ---------------------------------------------------------------- 2/3/4 B1
describe('2/3/4 B1 proposals and approvals', { concurrency: 1 }, () => {
  let sessionId = '';
  let caseId = '';
  let v = 0;
  let p1 = '';
  const caseVersion = async () => Number((await call('GET', `/v1/exceptions/${caseId}`, QA.creator)).body.version);

  before(async () => {
    ({ sessionId } = await newSession());
    const c = await createCase(QA.creator, { sessionId, type: 'staff_disagreement', ownerUserId: QA.owner });
    assert.equal(c.status, 201, JSON.stringify(c.body));
    caseId = c.body.exceptionId;
    v = Number(c.body.version);
  });

  it('2 propose: only exception_operator (RG016:66); others ROLE_DENIED', async () => {
    for (const [label, id] of [['school_admin', QA.adminA], ['rcc_operator', QA.rccOnly], ['pickup_staff', QA.pickupOnly], ['guardian', IDS.userOakGuardianAvery]] as const) {
      const r = await call('POST', `/v1/exceptions/${caseId}/resolution-proposals`, id, { expectedVersion: v, proposedResolution: 'disassociate_false_observation' });
      expectCode(r, 403, label === 'guardian' ? null : 'ROLE_DENIED', '2', `propose as ${label}`);
    }
    expectCode(await call('POST', `/v1/exceptions/${caseId}/resolution-proposals`, QA.proposer, { proposedResolution: 'disassociate_false_observation' }), 409, 'VERSION_REQUIRED', '3', 'propose without expectedVersion');
    expectCode(await call('POST', `/v1/exceptions/${caseId}/resolution-proposals`, QA.proposer, { expectedVersion: v + 5, proposedResolution: 'disassociate_false_observation' }), 409, 'STALE_VERSION', '3', 'propose stale');
    for (const f of ['revision', 'evidenceRevision', 'proposalDigest']) {
      const r = await call('POST', `/v1/exceptions/${caseId}/resolution-proposals`, QA.proposer, { expectedVersion: v, proposedResolution: 'disassociate_false_observation', [f]: f === 'revision' ? 1 : 'x' });
      expectCode(r, 422, 'EVIDENCE_REVISION_SERVER_OWNED', '4', `proposal with client ${f}`);
    }
    const r = await call('POST', `/v1/exceptions/${caseId}/resolution-proposals`, QA.proposer, { expectedVersion: v, proposedResolution: 'disassociate_false_observation' });
    expectCode(r, 201, null, '2', 'propose as exception_operator');
    assert.equal(r.body.proposal.revision, 1);
    assert.equal(r.body.proposal.proposerUserId, QA.proposer);
    assert.equal(r.body.proposal.authorizesResolution, false);
    assert.equal(r.body.audit.action, 'exception_resolution_proposal');
    p1 = r.body.proposal.proposalId;
    v = await caseVersion();
  });

  it('2 approve: proposer/creator/owner SELF_APPROVAL_FORBIDDEN; non-review roles ROLE_DENIED (RG016:70)', async () => {
    for (const [label, id] of [['proposer', QA.proposer], ['creator', QA.creator], ['owner', QA.owner]] as const) {
      expectCode(await call('POST', `/v1/exceptions/${caseId}/secondary-approvals`, id, { expectedVersion: v, proposalId: p1 }), 403, 'SELF_APPROVAL_FORBIDDEN', '2', `approve as ${label}`);
    }
    for (const [label, id] of [['rcc_operator', QA.rccOnly], ['pickup_staff', QA.pickupOnly], ['guardian', IDS.userOakGuardianAvery], ['userOakRcc', IDS.userOakRcc]] as const) {
      expectCode(await call('POST', `/v1/exceptions/${caseId}/secondary-approvals`, id, { expectedVersion: v, proposalId: p1 }), 403, label === 'guardian' ? null : 'ROLE_DENIED', '2', `approve as ${label}`);
    }
  });

  it('3 approve: VERSION_REQUIRED and STALE_VERSION; 4 client-sent proposal fields rejected', async () => {
    expectCode(await call('POST', `/v1/exceptions/${caseId}/secondary-approvals`, QA.reviewer, { proposalId: p1 }), 409, 'VERSION_REQUIRED', '3', 'approve without expectedVersion');
    expectCode(await call('POST', `/v1/exceptions/${caseId}/secondary-approvals`, QA.reviewer, { expectedVersion: v - 1, proposalId: p1 }), 409, 'STALE_VERSION', '3', 'approve stale');
    for (const [f, val] of [['proposedResolution', 'disassociate_false_observation'], ['proposerUserId', QA.proposer], ['proposalDigest', 'x']] as const) {
      expectCode(await call('POST', `/v1/exceptions/${caseId}/secondary-approvals`, QA.reviewer, { expectedVersion: v, proposalId: p1, [f]: val }), 422, 'PROPOSAL_SERVER_OWNED', '4', `approval with client ${f}`);
    }
    expectCode(await call('POST', `/v1/exceptions/${caseId}/secondary-approvals`, QA.reviewer, { expectedVersion: v, proposalId: p1, evidenceRevision: 'r1:evidence:none' }), 422, 'EVIDENCE_REVISION_SERVER_OWNED', '4', 'approval with client evidenceRevision');
    expectCode(await call('POST', `/v1/exceptions/${caseId}/secondary-approvals`, QA.reviewer, { expectedVersion: v, proposalId: randomUUID() }), 404, 'PROPOSAL_NOT_FOUND', '4', 'approval for unknown proposalId');
  });

  it('2 approve by a different eligible exception_operator succeeds; does not authorize resolution', async () => {
    const r = await call('POST', `/v1/exceptions/${caseId}/secondary-approvals`, QA.reviewer, { expectedVersion: v, proposalId: p1 });
    expectCode(r, 201, null, '2', 'approve as independent exception_operator (OpenAPI 201)');
    assert.equal(r.body.approval.reviewerUserId ?? r.body.approval.reviewerId, QA.reviewer);
    assert.equal(r.body.approval.proposalId, p1);
    assert.equal(r.body.approval.proposalRevision, 1);
    v = await caseVersion();
    const rev = await call('GET', `/v1/exceptions/${caseId}/secondary-review`, QA.reviewer);
    assert.equal(rev.status, 200);
    assert.equal(rev.body.approvedForCurrentRevision, true);
    assert.equal(rev.body.authorizesResolution, false);
    // Resolve stays RESOLUTION_NOT_ALLOWED even with a valid approval (RG016:60).
    const res = await call('POST', `/v1/exceptions/${caseId}/resolve`, QA.resolver, { expectedVersion: v, resolution: 'disassociate_false_observation', reason: 'x' });
    expectCode(res, 422, 'RESOLUTION_NOT_ALLOWED', '2', 'resolve staff_disagreement with valid approval');
  });

  it('2 a different eligible school_admin may also approve', async () => {
    const r = await call('POST', `/v1/exceptions/${caseId}/secondary-approvals`, QA.adminB, { expectedVersion: v, proposalId: p1 });
    expectCode(r, 201, null, '2', 'approve as independent school_admin (OpenAPI 201)');
    v = await caseVersion();
  });

  it('4 B1: a new proposal invalidates approvals; approving the old proposal is PROPOSAL_SUPERSEDED (RG016:66, 135)', async () => {
    const p = await call('POST', `/v1/exceptions/${caseId}/resolution-proposals`, QA.proposer, { expectedVersion: v, proposedResolution: 'reconcile_duplicate_visit' });
    expectCode(p, 201, null, '4', 'second proposal');
    assert.equal(p.body.proposal.revision, 2);
    assert.equal(p.body.proposal.supersedesProposalId, p1);
    v = await caseVersion();
    const rev = await call('GET', `/v1/exceptions/${caseId}/secondary-review`, QA.reviewer);
    rec('4', 'review after supersede', 'all approvals valid=false with invalidatedAt; approvedForCurrentRevision=false', rev.body?.approvals?.map((a: any) => ({ valid: a.valid, invalidatedAt: a.invalidatedAt, bound: a.boundToCurrentRevision })));
    assert.equal(rev.body.approvedForCurrentRevision, false);
    assert.equal(rev.body.currentProposal.proposalId, p.body.proposal.proposalId);
    assert.ok(rev.body.approvals.length >= 2);
    for (const a of rev.body.approvals) {
      assert.equal(a.valid, false);
      assert.ok(a.invalidatedAt);
      assert.equal(a.boundToCurrentRevision, false);
    }
    assert.ok(rev.body.proposalHistory.find((x: any) => x.proposalId === p1)?.supersededAt);
    expectCode(await call('POST', `/v1/exceptions/${caseId}/secondary-approvals`, QA.reviewer, { expectedVersion: v, proposalId: p1 }), 409, 'PROPOSAL_SUPERSEDED', '4', 'approve superseded proposal');
  });

  it('B1 applicability: non-B1 type is SECONDARY_REVIEW_NOT_APPLICABLE (RG016:56)', async () => {
    const c = await createCase(QA.creator, { sessionId, type: 'stalled_vehicle' });
    expectCode(await call('POST', `/v1/exceptions/${c.body.exceptionId}/resolution-proposals`, QA.proposer, { expectedVersion: c.body.version, proposedResolution: 'disassociate_false_observation' }), 409, 'SECONDARY_REVIEW_NOT_APPLICABLE', '4', 'propose on stalled_vehicle');
  });
});

// ---------------------------------------------------------------- 5 C3
describe('5 C3 per-type enforcement', { concurrency: 1 }, () => {
  let sessionId = '';
  before(async () => {
    ({ sessionId } = await newSession());
  });
  const RESOLUTIONS = ['correct_misread_plate', 'disassociate_false_observation', 'retain_missing_student', 'reschedule_pickup_method', 'reject_invalid_delegation', 'reconcile_duplicate_visit'];
  const BLOCKED: Record<string, { resolution: string; code: string }> = {
    unreadable_plate: { resolution: 'correct_misread_plate', code: 'EVIDENCE_REQUIRED' }, // RG016:86, 150
    duplicate_active_visit: { resolution: 'reconcile_duplicate_visit', code: 'RESOLUTION_ACTION_BLOCKED' }, // RG016:88
    missing_student: { resolution: 'retain_missing_student', code: 'RESOLUTION_ACTION_BLOCKED' }, // RG016:89
    invalid_qr: { resolution: 'reject_invalid_delegation', code: 'RESOLUTION_ACTION_BLOCKED' }, // RG016:90
    late_parent: { resolution: 'reschedule_pickup_method', code: 'RESOLUTION_ACTION_BLOCKED' }, // RG016:91
  };
  const UNSUPPORTED = ['unknown_tag', 'changed_driver', 'custody_restriction', 'stalled_vehicle', 'overtaking', 'staff_disagreement']; // RG016:92-97

  for (const [type, b] of Object.entries(BLOCKED)) {
    it(`5 blocked ${type}: allowedResolutions [] ; ${b.resolution} -> ${b.code}; case stays open`, async () => {
      const c = await createCase(QA.creator, { sessionId, type });
      assert.equal(c.status, 201, JSON.stringify(c.body));
      assert.deepEqual(c.body.allowedResolutions, []);
      assert.equal(c.body.resolutionActions[0].status, 'blocked');
      assert.equal(c.body.resolutionActions[0].resolution ?? c.body.resolutionActions[0].action, b.resolution);
      const r = await call('POST', `/v1/exceptions/${c.body.exceptionId}/resolve`, QA.resolver, { expectedVersion: c.body.version, resolution: b.resolution, reason: 'attempt' });
      expectCode(r, 422, b.code, '5', `${type} resolve ${b.resolution}`);
      const g = await call('GET', `/v1/exceptions/${c.body.exceptionId}`, QA.resolver);
      assert.notEqual(g.body.status, 'resolved');
    });
  }

  for (const type of UNSUPPORTED) {
    it(`5 unsupported ${type}: allowedResolutions []; every non-evidence resolution -> RESOLUTION_NOT_ALLOWED`, async () => {
      const c = await createCase(QA.creator, { sessionId, type });
      assert.equal(c.status, 201, JSON.stringify(c.body));
      assert.deepEqual(c.body.allowedResolutions, []);
      assert.equal(c.body.resolutionActions[0].status, 'unsupported');
      const codes: Record<string, string | undefined> = {};
      for (const res of RESOLUTIONS) {
        const r = await call('POST', `/v1/exceptions/${c.body.exceptionId}/resolve`, QA.resolver, { expectedVersion: c.body.version, resolution: res, reason: 'attempt' });
        codes[res] = `${r.status} ${r.code}`;
      }
      rec('5', `${type} resolve attempts`, 'RESOLUTION_NOT_ALLOWED for all (correct_misread_plate: EVIDENCE_REQUIRED is D1-first, recorded)', codes);
      for (const res of RESOLUTIONS.filter((x) => x !== 'correct_misread_plate')) assert.equal(codes[res], '422 RESOLUTION_NOT_ALLOWED', `${type}/${res}`);
      const g = await call('GET', `/v1/exceptions/${c.body.exceptionId}`, QA.resolver);
      assert.notEqual(g.body.status, 'resolved');
    });
  }

  it('5 mismatched_tag_plate: disassociation executes, case stays open with visitDisassociation; VISIT_DISASSOCIATED blocks batching; separate resolve executes', async () => {
    const v = await call('POST', '/v1/visits', QA.rccOnly, { sessionId, laneId: 'lane-1', vehicleId: IDS.vehicleOak, studentIds: [], queueImmediately: false });
    assert.equal(v.status, 201, JSON.stringify(v.body));
    const visitId = v.body.visitId;
    const c = await createCase(QA.creator, { sessionId, type: 'mismatched_tag_plate', visitId });
    assert.equal(c.status, 201, JSON.stringify(c.body));
    assert.deepEqual(c.body.allowedResolutions, ['disassociate_false_observation']);
    assert.equal(c.body.resolutionActions[0].status, 'executable');
    // resolve roles: rcc_operator & school_admin cannot resolve (RG016:9)
    expectCode(await call('POST', `/v1/exceptions/${c.body.exceptionId}/resolve`, QA.rccOnly, { expectedVersion: c.body.version, resolution: 'disassociate_false_observation', reason: 'x' }), 403, 'ROLE_DENIED', '2', 'resolve as rcc_operator');
    expectCode(await call('POST', `/v1/exceptions/${c.body.exceptionId}/resolve`, QA.adminA, { expectedVersion: c.body.version, resolution: 'disassociate_false_observation', reason: 'x' }), 403, 'ROLE_DENIED', '2', 'resolve as school_admin');
    const d = await call('POST', `/v1/visits/${visitId}/resolve`, QA.rccOnly, { expectedVersion: v.body.version, unknown: true });
    expectCode(d, 200, null, '5', 'visit disassociation (unknown:true)');
    assert.equal(d.body.disassociated, true);
    assert.equal(d.body.disassociation.resolvesException, false);
    assert.equal(d.body.disassociation.marksCollected, false);
    assert.equal(d.body.disassociation.authorizesExit, false);
    const g = await call('GET', `/v1/exceptions/${c.body.exceptionId}`, QA.resolver);
    rec('5', 'case after disassociation', 'status open, visitDisassociation set, resolvesException false', { status: g.body.status, vd: g.body.visitDisassociation });
    assert.equal(g.body.status, 'open');
    assert.equal(g.body.visitDisassociation.visitId, visitId);
    assert.equal(g.body.visitDisassociation.resolvesException, false);
    assert.equal(await count(h.db, `SELECT COUNT(*) AS c FROM audit_event WHERE action = 'visit_disassociate_observation' AND entity_id = ?`, [visitId]), 1);
    expectCode(await call('POST', '/v1/batches', QA.rccOnly, { sessionId, laneId: 'lane-1', visitIds: [visitId] }), 409, 'VISIT_DISASSOCIATED', '5', 'batch create with disassociated visit');
    const res = await call('POST', `/v1/exceptions/${c.body.exceptionId}/resolve`, QA.resolver, { expectedVersion: g.body.version, resolution: 'disassociate_false_observation', reason: 'false plate observation' });
    expectCode(res, 200, null, '5', 'separate exception_operator resolve disassociate_false_observation');
    assert.equal(res.body.exception.status, 'resolved');
    assert.equal(await count(h.db, `SELECT COUNT(*) AS c FROM visit_disassociation WHERE visit_id = ?`, [visitId]), 1);
    expectCode(await call('POST', `/v1/exceptions/${c.body.exceptionId}/resolve`, QA.resolver, { expectedVersion: res.body.exception.version, resolution: 'disassociate_false_observation', reason: 'again' }), 409, 'ALREADY_RESOLVED', '5', 'resolve again');
  });

  it('5 resolve: forbidden resolution value -> RESOLUTION_FORBIDDEN; missing reason -> REASON_REQUIRED; missing version -> 422 VALIDATION (RG016:124-128, 50)', async () => {
    const c = await createCase(QA.creator, { sessionId, type: 'stalled_vehicle' });
    expectCode(await call('POST', `/v1/exceptions/${c.body.exceptionId}/resolve`, QA.resolver, { expectedVersion: c.body.version, resolution: 'mark_collected', reason: 'x' }), 422, 'RESOLUTION_FORBIDDEN', '5', 'resolve mark_collected');
    expectCode(await call('POST', `/v1/exceptions/${c.body.exceptionId}/resolve`, QA.resolver, { expectedVersion: c.body.version, resolution: 'reconcile_duplicate_visit', reason: '  ' }), 422, 'REASON_REQUIRED', '5', 'resolve blank reason');
    expectCode(await call('POST', `/v1/exceptions/${c.body.exceptionId}/resolve`, QA.resolver, { resolution: 'reconcile_duplicate_visit', reason: 'x' }), 422, 'VALIDATION', '3', 'resolve missing expectedVersion (stays 422)');
  });
});

// ---------------------------------------------------------------- 6 D1/E1
describe('6 D1 evidence and E1 custody text', { concurrency: 1 }, () => {
  let sessionId = '';
  let caseId = '';
  let ver = 0;
  let pid = '';
  before(async () => {
    ({ sessionId } = await newSession());
    const c = await createCase(QA.creator, { sessionId, type: 'custody_restriction', ownerUserId: QA.owner });
    assert.equal(c.status, 201, JSON.stringify(c.body));
    caseId = c.body.exceptionId;
    ver = c.body.version;
  });

  it('D1 non-empty evidence refs -> EVIDENCE_REGISTRY_UNAVAILABLE on create, resolve, proposal, approval (RG016:149)', async () => {
    expectCode(await createCase(QA.creator, { sessionId, type: 'stalled_vehicle', evidenceRefs: ['ev-1'] }), 422, 'EVIDENCE_REGISTRY_UNAVAILABLE', '6', 'create with evidenceRefs');
    const plate = await createCase(QA.creator, { sessionId, type: 'unreadable_plate' });
    expectCode(await call('POST', `/v1/exceptions/${plate.body.exceptionId}/resolve`, QA.resolver, { expectedVersion: plate.body.version, resolution: 'correct_misread_plate', reason: 'x', evidenceRefs: ['ev-1'] }), 422, 'EVIDENCE_REGISTRY_UNAVAILABLE', '6', 'resolve with evidenceRefs');
    expectCode(await call('POST', `/v1/exceptions/${caseId}/resolution-proposals`, QA.proposer, { expectedVersion: ver, proposedResolution: 'disassociate_false_observation', evidenceIds: ['ev-1'] }), 422, 'EVIDENCE_REGISTRY_UNAVAILABLE', '6', 'proposal with evidenceIds');
    const p = await call('POST', `/v1/exceptions/${caseId}/resolution-proposals`, QA.proposer, { expectedVersion: ver, proposedResolution: 'disassociate_false_observation' });
    assert.equal(p.status, 201, JSON.stringify(p.body));
    pid = p.body.proposal.proposalId;
    ver = Number((await call('GET', `/v1/exceptions/${caseId}`, QA.creator)).body.version);
    expectCode(await call('POST', `/v1/exceptions/${caseId}/secondary-approvals`, QA.reviewer, { expectedVersion: ver, proposalId: pid, evidenceIds: ['ev-1'] }), 422, 'EVIDENCE_REGISTRY_UNAVAILABLE', '6', 'approval with evidenceIds');
  });

  it('D1 evidence-required: correct_misread_plate with omitted or empty refs -> EVIDENCE_REQUIRED (RG016:150)', async () => {
    const plate = await createCase(QA.creator, { sessionId, type: 'unreadable_plate' });
    expectCode(await call('POST', `/v1/exceptions/${plate.body.exceptionId}/resolve`, QA.resolver, { expectedVersion: plate.body.version, resolution: 'correct_misread_plate', reason: 'x' }), 422, 'EVIDENCE_REQUIRED', '6', 'resolve plate, refs omitted');
    expectCode(await call('POST', `/v1/exceptions/${plate.body.exceptionId}/resolve`, QA.resolver, { expectedVersion: plate.body.version, resolution: 'correct_misread_plate', reason: 'x', evidenceRefs: [] }), 422, 'EVIDENCE_REQUIRED', '6', 'resolve plate, refs empty');
  });

  it('E1 custody text rejected (422) on create, resolve, close, reopen, proposal, approval (RG016:157)', async () => {
    const plain = await createCase(QA.creator, { sessionId, type: 'stalled_vehicle' });
    const { sessionId: s2, version: sv } = await newSession();
    const keys = ['restrictionDetail', 'custodyNarrative', 'custodyText', 'narrative'];
    const results: Record<string, string> = {};
    for (const k of keys) {
      const t = 'synthetic custody text';
      const rs: Array<[string, Promise<ApiResult>]> = [
        ['create', createCase(QA.creator, { sessionId, type: 'custody_restriction', [k]: t })],
        ['resolve', call('POST', `/v1/exceptions/${plain.body.exceptionId}/resolve`, QA.resolver, { expectedVersion: plain.body.version, resolution: 'reconcile_duplicate_visit', reason: 'x', [k]: t })],
        ['close', call('POST', `/v1/sessions/${s2}/close`, QA.adminA, { expectedVersion: sv, reconciliationReportId: RECON(), unresolvedCaseAcknowledgements: [], [k]: t })],
        ['reopen', call('POST', `/v1/sessions/${s2}/reopen`, QA.adminA, { expectedVersion: sv, reason: 'x', [k]: t })],
        ['proposal', call('POST', `/v1/exceptions/${caseId}/resolution-proposals`, QA.proposer, { expectedVersion: ver, proposedResolution: 'disassociate_false_observation', [k]: t })],
        ['approval', call('POST', `/v1/exceptions/${caseId}/secondary-approvals`, QA.reviewer, { expectedVersion: ver, proposalId: pid, [k]: t })],
      ];
      for (const [label, p] of rs) {
        const r = await p;
        results[`${label}.${k}`] = `${r.status} ${r.code}`;
      }
    }
    rec('6', 'custody text per route/key', 'all 422', results);
    for (const [k, v] of Object.entries(results)) assert.match(v, /^422 /, k);
    // Nothing was stored: session still active, case not created with restriction detail.
    assert.equal((await sessionRow(s2))?.status, 'active');
    assert.equal(await count(h.db, `SELECT COUNT(*) AS c FROM exception_case WHERE restriction_detail = 'synthetic custody text'`), 0);
  });
});
