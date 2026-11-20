/**
 * TASK-P2-045 — Security bypass regression (reported by Security on f3b249e; Backend fix P2-042f).
 *
 * Oracles from the C3 spec, not from the implementation:
 *  - docs/architecture/RG016_SESSION_CLOSE_AND_RESOLUTIONS.md §"Visit disassociation":
 *    disassociation is recorded; it is not resolution; it does not authorize exit.
 *  - same doc, error table: VISIT_DISASSOCIATED (409) on POST /batches, POST /batches/{id}/stage,
 *    POST /batches/{id}/authorize-exit while the visit is disassociated and has no vehicle or family.
 *  - packages/contracts/openapi/openapi.yaml POST /visits/{visitId}/resolve: '409' is a Conflict
 *    response; a rejected request must not change the visit (no partial write / re-link).
 *  - VisitDisassociation.authorizesExit const false; "No signal write" (doc line 82 / 109).
 *
 * Sequence: (1) disassociate via mismatched_tag_plate; (2) visit resolve and exception resolve
 * rejected with 409; (3) batch create / stage / authorize-exit must each still be VISIT_DISASSOCIATED;
 * (4) no signal_command row is emitted (the cloud-api command log that authorize-exit writes, the
 * same dispatch record T24-T29 resilience reasoning relies on).
 *
 * Expected to FAIL on f3b249e (bypass). Do not weaken.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { startHarness, makeCaller, count, record, IDS, QA, type Harness } from './harness.ts';
import { schoolDatesFromSeed } from '../school-dates-from-seed.ts';

const EVID = process.env.P2045_EVIDENCE_DIR ?? path.resolve('evidence/test-runs/2026-10-09-p2-045');
const PORT = Number(process.env.P2045_BYPASS_PORT ?? 4073);
const LOG = path.join(EVID, 'logs', `bypass-results-${process.env.CLOUD_DB_DRIVER || 'sqljs'}.jsonl`);

let h: Harness;
let call: ReturnType<typeof makeCaller>;
let sessionId = '';
let visitId = '';
let caseId = '';
let signalsBefore = 0;

function rec(step: string, expected: string, actual: unknown) {
  record(LOG, { suite: 'disassociation-bypass', step, expected, actual });
}

before(async () => {
  h = await startHarness({ port: PORT, dbPath: path.join(EVID, 'db', 'qa-bypass.sqlite') });
  call = makeCaller(h.baseUrl);
  const schoolDate = (await schoolDatesFromSeed(h.db, IDS.schoolOak, 1)).derived[0];
  const s = await call('POST', '/v1/sessions', QA.adminA, {
    schoolId: IDS.schoolOak, schoolDate, mode: 'STANDARD', policyRevision: 1,
  });
  assert.equal(s.status, 201, JSON.stringify(s.body));
  sessionId = s.body.sessionId;
  const st = await call('POST', `/v1/sessions/${sessionId}/start`, QA.adminA, { expectedVersion: 1 });
  assert.equal(st.status, 200, JSON.stringify(st.body));
});

after(async () => {
  await h?.close();
});

describe('P2-045 Security bypass: rejected 409 resolve must not re-link a disassociated visit', { concurrency: 1 }, () => {
  it('(1) mismatched_tag_plate visit is disassociated; case stays open with visitDisassociation', async () => {
    const v = await call('POST', '/v1/visits', QA.rccOnly, {
      sessionId, laneId: 'lane-1', vehicleId: IDS.vehicleOak, studentIds: [], queueImmediately: false,
    });
    assert.equal(v.status, 201, JSON.stringify(v.body));
    visitId = v.body.visitId;
    const c = await call('POST', '/v1/exceptions', QA.creator, {
      sessionId, type: 'mismatched_tag_plate', severity: 'high', reason: 'P2-045 bypass case', visitId,
    });
    assert.equal(c.status, 201, JSON.stringify(c.body));
    caseId = c.body.exceptionId;
    const d = await call('POST', `/v1/visits/${visitId}/resolve`, QA.rccOnly, { expectedVersion: v.body.version, unknown: true });
    rec('1-disassociate', '200 disassociated=true vehicleId=null', { status: d.status, disassociated: d.body?.disassociated, vehicleId: d.body?.vehicleId });
    assert.equal(d.status, 200, JSON.stringify(d.body));
    assert.equal(d.body.disassociated, true);
    assert.equal(d.body.vehicleId, null);
    assert.equal(d.body.familyId, null);
    assert.equal(d.body.disassociation.authorizesExit, false);
    const g = await call('GET', `/v1/exceptions/${caseId}`, QA.creator);
    assert.equal(g.status, 200);
    assert.notEqual(g.body.status, 'resolved');
    assert.equal(g.body.visitDisassociation?.visitId, visitId);
    signalsBefore = await count(h.db, `SELECT COUNT(*) AS c FROM signal_command`);
  });

  it('(1b control) before any 409, POST /batches with the disassociated visit is VISIT_DISASSOCIATED', async () => {
    const b = await call('POST', '/v1/batches', QA.rccOnly, { sessionId, laneId: 'lane-1', visitIds: [visitId] });
    rec('1b-batch-create-control', '409 VISIT_DISASSOCIATED', { status: b.status, code: b.code });
    assert.equal(b.status, 409, JSON.stringify(b.body));
    assert.equal(b.code, 'VISIT_DISASSOCIATED');
  });

  it('(2) visit resolve (re-associate) and exception resolve are rejected with 409 and change nothing', async () => {
    const before = await h.db.get<{ vehicle_id: string | null; family_id: string | null; version: number; state: string }>(
      `SELECT vehicle_id, family_id, version, state FROM vehicle_visit WHERE id = ?`, [visitId]);
    const vr = await call('POST', `/v1/visits/${visitId}/resolve`, QA.rccOnly, {
      expectedVersion: Number(before!.version), selectedVehicleId: IDS.vehicleOak,
    });
    const er = await call('POST', `/v1/exceptions/${caseId}/resolve`, QA.resolver, {
      expectedVersion: 999, resolution: 'disassociate_false_observation', reason: 'stale attempt',
    });
    const afterRow = await h.db.get<{ vehicle_id: string | null; family_id: string | null; version: number; state: string }>(
      `SELECT vehicle_id, family_id, version, state FROM vehicle_visit WHERE id = ?`, [visitId]);
    rec('2-rejected-409', 'visit resolve 409; exception resolve 409; visit row unchanged (vehicle_id/family_id null)', {
      visitResolve: { status: vr.status, code: vr.code }, exceptionResolve: { status: er.status, code: er.code },
      before, after: afterRow,
    });
    assert.equal(vr.status, 409, JSON.stringify(vr.body));
    assert.equal(er.status, 409, JSON.stringify(er.body));
    assert.deepEqual(afterRow, before, 'a 409-rejected resolve must not write the visit (re-link)');
  });

  let batchId = '';
  let batchVersion = 0;
  let batchFromApi = false;

  it('(3a) POST /batches with the disassociated visit is still VISIT_DISASSOCIATED', async () => {
    const b = await call('POST', '/v1/batches', QA.rccOnly, { sessionId, laneId: 'lane-1', visitIds: [visitId] });
    rec('3a-batch-create', '409 VISIT_DISASSOCIATED', { status: b.status, code: b.code, batchId: b.body?.batchId, state: b.body?.state });
    if (b.status === 201) {
      // Bypass path: keep driving the batch the API created, exactly as an operator could.
      batchFromApi = true;
      batchId = b.body.batchId;
      batchVersion = Number(b.body.version);
    }
    assert.equal(b.status, 409, JSON.stringify(b.body));
    assert.equal(b.code, 'VISIT_DISASSOCIATED');
  });

  it('(3b) POST /batches/{id}/stage is still VISIT_DISASSOCIATED', async () => {
    if (!batchFromApi) {
      // Correct product: no API path batches a disassociated visit, so stage/authorize-exit are
      // exercised on a test-inserted 'locked' batch holding the visit (technique of Backend P2-042d test).
      batchId = randomUUID();
      batchVersion = 2;
      await h.db.run(
        `INSERT INTO batch (id, tenant_id, school_id, session_id, lane_id, state, version) VALUES (?, ?, ?, ?, 'lane-1', 'locked', 2)`,
        [batchId, IDS.tenant, IDS.schoolOak, sessionId],
      );
      await h.db.run(`INSERT INTO batch_visit (batch_id, visit_id, ordinal) VALUES (?, ?, 1)`, [batchId, visitId]);
    } else {
      const lock = await call('POST', `/v1/batches/${batchId}/lock`, QA.rccOnly, { expectedVersion: batchVersion, physicalOrderConfirmed: true });
      rec('3b-pre-lock (bypass path, lock is not a VISIT_DISASSOCIATED route)', 'n/a', { status: lock.status, code: lock.code, state: lock.body?.state });
      if (lock.status === 200) batchVersion = Number(lock.body.version);
    }
    // P2-103 / contract 11e0899 (P2-097g): an empty studentIds is now 422 VALIDATION before any batch
    // lookup, so the disassociation guard must be exercised with a well-formed, real student id.
    // The assertion is unchanged: stage on a batch holding a disassociated visit is 409 VISIT_DISASSOCIATED.
    const r = await call('POST', `/v1/batches/${batchId}/stage`, QA.rccOnly, { expectedVersion: batchVersion, studentIds: [IDS.studentAlice] });
    rec('3b-stage', '409 VISIT_DISASSOCIATED', { batchFromApi, status: r.status, code: r.code, state: r.body?.state ?? r.body?.batch?.state });
    if (r.status === 200) batchVersion = Number(r.body.version ?? r.body.batch?.version ?? batchVersion);
    assert.equal(r.status, 409, JSON.stringify(r.body));
    assert.equal(r.code, 'VISIT_DISASSOCIATED');
  });

  it('(3b-422) POST /batches/{id}/stage with studentIds [] is 422 VALIDATION and writes nothing (contract 11e0899, P2-097g)', async () => {
    const before = await h.db.get<{ version: number; state: string }>(`SELECT version, state FROM batch WHERE id = ?`, [batchId]);
    const r = await call('POST', `/v1/batches/${batchId}/stage`, QA.rccOnly, { expectedVersion: Number(before?.version ?? batchVersion), studentIds: [] });
    const afterRow = await h.db.get<{ version: number; state: string }>(`SELECT version, state FROM batch WHERE id = ?`, [batchId]);
    rec('3b-422-stage-empty', '422 VALIDATION; batch row unchanged', { status: r.status, code: r.code, before, after: afterRow });
    assert.equal(r.status, 422, JSON.stringify(r.body));
    assert.equal(r.code, 'VALIDATION');
    assert.deepEqual(afterRow, before, 'a 422-rejected stage must not write the batch');
  });

  it('(3c) POST /batches/{id}/authorize-exit is still VISIT_DISASSOCIATED', async () => {
    const cur = await h.db.get<{ version: number; state: string }>(`SELECT version, state FROM batch WHERE id = ?`, [batchId]);
    const r = await call('POST', `/v1/batches/${batchId}/authorize-exit`, QA.rccOnly, {
      expectedVersion: Number(cur?.version ?? batchVersion), staffMovementConfirmation: true,
    });
    rec('3c-authorize-exit', '409 VISIT_DISASSOCIATED', { batchFromApi, batchStateBefore: cur?.state, status: r.status, code: r.code });
    assert.equal(r.status, 409, JSON.stringify(r.body));
    assert.equal(r.code, 'VISIT_DISASSOCIATED');
  });

  it('(4) no signal command was emitted for the session', async () => {
    const after = await count(h.db, `SELECT COUNT(*) AS c FROM signal_command`);
    const forSession = await count(h.db, `SELECT COUNT(*) AS c FROM signal_command WHERE session_id = ?`, [sessionId]);
    rec('4-signal-command', `signal_command unchanged (${signalsBefore}) and 0 for session`, { before: signalsBefore, after, forSession });
    assert.equal(forSession, 0);
    assert.equal(after, signalsBefore);
  });
});
