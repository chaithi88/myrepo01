/**
 * TASK-P2-045 final — cases that returned 500 on the Postgres path before P2-042g.
 * Runs on sql.js (default) and CLOUD_DB_DRIVER=pglite via harness.ts.
 *
 * Oracles (not from the implementation):
 *  - OpenAPI HoldDismissalRequest/Response: optional responsibleStaffId (active staff at the school,
 *    else 422 RESPONSIBLE_STAFF_INVALID); response echoes responsibleStaffId; disposition const held.
 *  - RG016:32, 118: the named staff is what close checks (409 HELD_STAFF_REQUIRED when unnamed).
 *  - OpenAPI closeSession 200 CloseSessionResponse / SessionClosureReport: counts only
 *    (studentDispositionCounts), additionalProperties false — the report has no staff field, so
 *    "records the held staff" is asserted as: held count recorded on the report + the named staff
 *    persisted on the held dismissal and unchanged by close (clearsHolds false).
 * Any 5xx is a failure.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { startHarness, makeCaller, record, jsonCol, IDS, QA, type Harness } from './harness.ts';

const EVID = process.env.P2045_EVIDENCE_DIR ?? path.resolve('evidence/test-runs/2026-10-09-p2-045');
const PORT = Number(process.env.P2045_PG_PORT ?? 4075);
const LOG = path.join(EVID, 'logs', `pg-path-results-${process.env.CLOUD_DB_DRIVER || 'sqljs'}.jsonl`);
const REPORT_KEYS = [
  'closureReportId', 'sessionId', 'schoolId', 'closedByActorId', 'closedAt', 'sessionVersionClosed',
  'reconciliationReportId', 'studentDispositionCounts', 'acknowledgements', 'immutable',
  'unresolvedCasesRemainOpen', 'clearsHolds', 'marksCollected',
];

let h: Harness;
let call: ReturnType<typeof makeCaller>;
const rec = (check: string, expected: string, actual: unknown) =>
  record(LOG, { suite: 'pg-path-cases', driver: h?.driver, check, expected, actual });

/** UTC date-only add so DST cannot skip or duplicate a calendar day. */
function addUtcDays(isoDate: string, days: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  assert.ok(m, `not a YYYY-MM-DD date: ${isoDate}`);
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days)).toISOString().slice(0, 10);
}

function asIsoDate(value: unknown): string {
  if (value instanceof Date) {
    // DATE values are calendar dates; pg typically yields UTC midnight.
    return value.toISOString().slice(0, 10);
  }
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(value));
  assert.ok(m, `seed date is not a calendar date: ${String(value)}`);
  return m[1];
}

/**
 * Read the already-applied seed's own school-day data (fixture rows, not product
 * date-selection helpers such as computeSeedSchoolDate / SEED_SCHOOL_DATE).
 * Return `count` unused YYYY-MM-DD values derived as the latest seeded date + 1, +2, …
 */
async function schoolDatesFromSeed(count: number): Promise<string[]> {
  const used = new Set<string>();
  const sessionRows = await h.db.all<{ school_date: unknown }>(
    `SELECT school_date FROM dismissal_session WHERE school_id = ?`,
    [IDS.schoolOak],
  );
  for (const r of sessionRows ?? []) used.add(asIsoDate(r.school_date));
  const planRows = await h.db.all<{ plan_date: unknown }>(
    `SELECT plan_date FROM pickup_plan WHERE school_id = ?`,
    [IDS.schoolOak],
  );
  for (const r of planRows ?? []) used.add(asIsoDate(r.plan_date));
  const delegationRows = await h.db.all<{ school_date: unknown }>(
    `SELECT school_date FROM delegation WHERE school_id = ?`,
    [IDS.schoolOak],
  );
  for (const r of delegationRows ?? []) used.add(asIsoDate(r.school_date));
  assert.ok(used.size > 0, 'seed must expose at least one school-day date');
  const anchor = [...used].sort().at(-1)!;
  const derived: string[] = [];
  for (let days = 1; derived.length < count; days += 1) {
    const cand = addUtcDays(anchor, days);
    if (!used.has(cand)) derived.push(cand);
  }
  rec('derived school dates from seed', `${count} unused dates after latest seed school-day`, {
    anchor,
    used: [...used].sort(),
    derived,
  });
  return derived;
}

let sessionDateNamed = '';
let sessionDateUnnamed = '';

async function newSession(date: string) {
  const c = await call('POST', '/v1/sessions', QA.adminA, { schoolId: IDS.schoolOak, schoolDate: date, mode: 'STANDARD', policyRevision: 1 });
  assert.equal(c.status, 201, JSON.stringify(c.body));
  const s = await call('POST', `/v1/sessions/${c.body.sessionId}/start`, QA.adminA, { expectedVersion: 1 });
  assert.equal(s.status, 200, JSON.stringify(s.body));
  return { sessionId: c.body.sessionId as string, version: Number(s.body.version) };
}
async function visitWithStudent(sessionId: string, studentId: string) {
  const v = await call('POST', '/v1/visits', QA.rccOnly, { sessionId, laneId: 'lane-1', vehicleId: IDS.vehicleOak, studentIds: [studentId] });
  assert.equal(v.status, 201, JSON.stringify(v.body));
  const d = await h.db.get<{ id: string; version: number }>(`SELECT id, version FROM student_dismissal WHERE session_id = ? AND student_id = ?`, [sessionId, studentId]);
  return { visitId: v.body.visitId as string, dismissalId: String(d!.id), version: Number(d!.version) };
}

before(async () => {
  h = await startHarness({ port: PORT, dbPath: path.join(EVID, 'db', 'qa-pg-path.sqlite') });
  call = makeCaller(h.baseUrl);
  [sessionDateNamed, sessionDateUnnamed] = await schoolDatesFromSeed(2);
});
after(async () => {
  await h?.close();
});

/**
 * P2-131a7 handoff §14.6 item 1: settle the provisioned roster (ADR-014 R2) via product routes: every `expected`
 * row is recorded `absent` by classroom_staff. Held rows are terminal and untouched. No manual DB writes.
 */
async function settleExpected(sessionId: string): Promise<void> {
  const rows = await h.db.all<{ id: string; version: number; state: string }>(
    `SELECT id, version, state FROM student_dismissal WHERE session_id = ? ORDER BY id`, [sessionId]);
  for (const r of rows) {
    if (r.state !== 'expected') continue;
    const m = await call('POST', `/v1/dismissals/${r.id}/mark-absent`, IDS.userOakTeacher, { expectedVersion: Number(r.version) });
    assert.equal(m.status, 200, `settle: ${JSON.stringify(m.body)}`);
  }
}

describe('P2-045 Postgres-path cases (hold with named staff; close with named held staff)', { concurrency: 1 }, () => {
  let sessionId = '';
  let version = 0;
  let dismissalId = '';

  it('hold with responsibleStaffId (valid named staff) succeeds, echoes it, and persists', async () => {
    ({ sessionId, version } = await newSession(sessionDateNamed));
    // P2-131a7 §14.6 item 1: hold the provisioned unbound row (no queued visit), so the later close needs no
    // direct UPDATE of the visit state. Hold response/persistence oracles unchanged.
    const d0 = await h.db.get<{ id: string; version: number }>(`SELECT id, version FROM student_dismissal WHERE session_id = ? AND student_id = ?`, [sessionId, IDS.studentAlice]);
    assert.ok(d0, 'Alice provisioned row missing');
    const v = { dismissalId: String(d0!.id), version: Number(d0!.version), visitId: '' };
    dismissalId = v.dismissalId;
    const bad = await call('POST', `/v1/dismissals/${dismissalId}/hold`, QA.pickupOnly, { expectedVersion: v.version, reason: 'hold', responsibleStaffId: IDS.userOakGuardianAvery });
    rec('hold naming a guardian', '422 RESPONSIBLE_STAFF_INVALID (not 5xx)', { status: bad.status, code: bad.code });
    assert.equal(bad.status, 422, JSON.stringify(bad.body));
    assert.equal(bad.code, 'RESPONSIBLE_STAFF_INVALID');
    const r = await call('POST', `/v1/dismissals/${dismissalId}/hold`, QA.pickupOnly, { expectedVersion: v.version, reason: 'P2-045 pg-path hold', responsibleStaffId: QA.heldStaff });
    rec('hold with named staff', '200, responsibleStaffId echoed, disposition held (not 5xx)', { status: r.status, code: r.code, responsibleStaffId: r.body?.responsibleStaffId, disposition: r.body?.disposition, state: r.body?.state });
    assert.ok(r.status < 500, `5xx: ${JSON.stringify(r.body)}`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.responsibleStaffId, QA.heldStaff);
    assert.equal(r.body.disposition, 'held');
    assert.equal(r.body.state, 'held');
    const row = await h.db.get<{ state: string; held_responsible_staff_id: string | null }>(
      `SELECT state, held_responsible_staff_id FROM student_dismissal WHERE id = ?`, [dismissalId]);
    rec('hold persisted', 'state held, held_responsible_staff_id = named staff', row);
    assert.equal(row?.state, 'held');
    assert.equal(row?.held_responsible_staff_id, QA.heldStaff);
  });

  it('close with a named held student succeeds (valid close), report records the held disposition, staff persists', async () => {
    await settleExpected(sessionId);
    const r = await call('POST', `/v1/sessions/${sessionId}/close`, QA.adminA, {
      expectedVersion: version, reconciliationReportId: randomUUID(), unresolvedCaseAcknowledgements: [],
    });
    rec('close with named held staff', '200 closed (not 5xx)', { status: r.status, code: r.code, session: r.body?.session?.status, counts: r.body?.closureReport?.studentDispositionCounts });
    assert.ok(r.status < 500, `5xx: ${JSON.stringify(r.body)}`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.session.status, 'closed');
    const rep = r.body.closureReport;
    assert.deepEqual(rep.studentDispositionCounts.find((x: any) => x.disposition === 'held')?.count, 1);
    assert.equal(rep.clearsHolds, false);
    assert.equal(rep.marksCollected, false);
    assert.deepEqual(Object.keys(rep).filter((k) => !REPORT_KEYS.includes(k)), [], 'report has only contracted fields');
    const stored = await h.db.get<{ report_json: unknown }>(`SELECT report_json FROM session_closure_report WHERE id = ?`, [rep.closureReportId]);
    const storedJson = jsonCol(stored?.report_json);
    assert.equal(storedJson.closureReportId, rep.closureReportId);
    assert.deepEqual(storedJson.studentDispositionCounts, rep.studentDispositionCounts);
    const row = await h.db.get<{ state: string; held_responsible_staff_id: string | null }>(
      `SELECT state, held_responsible_staff_id FROM student_dismissal WHERE id = ?`, [dismissalId]);
    rec('after close', 'dismissal still held with the named staff', row);
    assert.equal(row?.state, 'held');
    assert.equal(row?.held_responsible_staff_id, QA.heldStaff);
  });

  it('control: close with an unnamed held student is 409 HELD_STAFF_REQUIRED (not 5xx)', async () => {
    const { sessionId: s2, version: v2 } = await newSession(sessionDateUnnamed);
    const d0 = await h.db.get<{ id: string; version: number }>(`SELECT id, version FROM student_dismissal WHERE session_id = ? AND student_id = ?`, [s2, IDS.studentBob]);
    assert.ok(d0, 'Bob provisioned row missing');
    const v = { dismissalId: String(d0!.id), version: Number(d0!.version) };
    const hold = await call('POST', `/v1/dismissals/${v.dismissalId}/hold`, QA.pickupOnly, { expectedVersion: v.version, reason: 'unnamed' });
    assert.equal(hold.status, 200, JSON.stringify(hold.body));
    await settleExpected(s2);
    const r = await call('POST', `/v1/sessions/${s2}/close`, QA.adminA, { expectedVersion: v2, reconciliationReportId: randomUUID(), unresolvedCaseAcknowledgements: [] });
    rec('close with unnamed held', '409 HELD_STAFF_REQUIRED', { status: r.status, code: r.code });
    assert.equal(r.status, 409, JSON.stringify(r.body));
    assert.equal(r.code, 'HELD_STAFF_REQUIRED');
  });
});
