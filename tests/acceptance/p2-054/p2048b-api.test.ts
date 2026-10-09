/**
 * TASK-P2-054 — QA API verification of Backend P2-048b on product commit a505fec (main).
 *
 * Oracles come from the CONTRACT, not from cloud-api:
 *  - docs/architecture/RG016_SESSION_CLOSE_AND_RESOLUTIONS.md §"P2-048a" (cited RG016/P2-048a §1, §2),
 *    §A2 (close preconditions), §B1 (separation rule).
 *  - packages/contracts/openapi/openapi.yaml: authorizeHandoff, reserveRelease (reserve-release),
 *    commitDelegationConsumption (commit-consumption), assignExceptionOwner and the schemas
 *    AssignExceptionOwnerRequest / ExceptionOwnerAssignment / AssignExceptionOwnerResponse,
 *    SecondaryReviewApproval.reviewerStillEligible.
 *  - packages/contracts/events/exception-owner-assigned.payload.schema.json.
 *
 * Real HTTP on 127.0.0.1 (real buildApp), signed-synthetic Bearer tokens, distinct QA identities
 * (…4054xx). userOakRcc is only used as a caller that must be DENIED (never elevated or modified).
 * The DB handle is used only for (a) inserting QA identities, (b) ONE documented fixture write that
 * has no API path (dismissal -> ready_for_pickup on a disassociated visit, because batch stage of a
 * disassociated visit is itself blocked by VISIT_DISASSOCIATED), and (c) read-only before/after
 * snapshots. Driver: CLOUD_DB_DRIVER = sqljs | pglite | pg (guarded TCP; see ../p2-045/harness.ts).
 * Synthetic data only. RG-016 / SEC-004 stay open. G1 not expanded.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { startHarness, makeCaller, count, record, jsonCol, IDS, type Harness, type ApiResult } from '../p2-045/harness.ts';
import { mintSyntheticToken } from '../../../services/cloud-api/src/auth/syntheticToken.ts';

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-require-imports
const Ajv2020 = require('ajv/dist/2020');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const addFormats = require('ajv-formats');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const yaml = require('js-yaml');

const DRIVER = (process.env.CLOUD_DB_DRIVER || 'sqljs').toLowerCase();
const EVID = process.env.P2054_EVIDENCE_DIR ?? path.resolve('evidence/test-runs/2026-10-09-p2-054');
const PORT = Number(process.env.P2054_API_PORT ?? 4091);
const LOG = path.join(EVID, 'logs', `p2048b-api-results-${DRIVER}.jsonl`);

// ---------------------------------------------------------------- contract schemas (ajv)
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../..');
const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
function toJsonSchema(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(toJsonSchema);
  if (!node || typeof node !== 'object') return node;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) if (k !== 'nullable') out[k] = toJsonSchema(v);
  return (node as Record<string, unknown>).nullable === true ? { anyOf: [out, { type: 'null' }] } : out;
}
const openapi = yaml.load(fs.readFileSync(path.join(ROOT, 'packages/contracts/openapi/openapi.yaml'), 'utf8'));
ajv.addSchema({ $id: 'p2054-openapi', components: { schemas: toJsonSchema(openapi.components.schemas) } });
function schemaErrors(name: string, data: unknown): string | null {
  const v = ajv.getSchema(`p2054-openapi#/components/schemas/${name}`);
  assert.ok(v, `OpenAPI schema ${name} missing`);
  return v(data) ? null : ajv.errorsText(v.errors);
}
const ownerEventValidate = ajv.compile(
  JSON.parse(fs.readFileSync(path.join(ROOT, 'packages/contracts/events/exception-owner-assigned.payload.schema.json'), 'utf8')),
);

// ---------------------------------------------------------------- identities (P2-054 only)
const U = {
  adminA: '33333333-3333-4333-8333-333333405401', // school_admin
  adminB: '33333333-3333-4333-8333-333333405402', // school_admin
  creator: '33333333-3333-4333-8333-333333405403', // exception_operator (creates cases)
  opAssign: '33333333-3333-4333-8333-333333405404', // exception_operator (assigner)
  ownerA: '33333333-3333-4333-8333-333333405405', // exception_operator (owner A)
  ownerB: '33333333-3333-4333-8333-333333405406', // exception_operator (owner B)
  proposer: '33333333-3333-4333-8333-333333405407', // exception_operator (proposer)
  reviewer: '33333333-3333-4333-8333-333333405408', // exception_operator (independent reviewer)
  rccOnly: '33333333-3333-4333-8333-333333405409', // rcc_operator only (NOT userOakRcc)
  pickupOnly: '33333333-3333-4333-8333-333333405410', // pickup_staff only (handoff/reserve/commit)
  guardianOnly: '33333333-3333-4333-8333-333333405411', // guardian-only membership at Oak
  inactiveOp: '33333333-3333-4333-8333-333333405412', // exception_operator, membership deactivated
  pineOp: '33333333-3333-4333-8333-333333405413', // exception_operator at Pine only
  pineAdmin: '33333333-3333-4333-8333-333333405414', // school_admin at Pine only
  noMembership: '33333333-3333-4333-8333-333333405415', // app_user with no membership
} as const;

let h: Harness;
let call: ReturnType<typeof makeCaller>;
let dateSeq = 0;

function rec(item: string, check: string, expected: string, actual: unknown, extra: Record<string, unknown> = {}) {
  record(LOG, { suite: 'p2048b-api', driver: h?.driver, item, check, expected, actual, ...extra });
}
function expectCode(r: ApiResult, status: number, code: string | null, item: string, check: string) {
  rec(item, check, `${status}${code ? ' ' + code : ''}`, { status: r.status, code: r.code });
  assert.equal(r.status, status, `${check}: ${JSON.stringify(r.body)}`);
  if (code) assert.equal(r.code, code, `${check}: ${JSON.stringify(r.body)}`);
}

async function insertUser(id: string, roles: string[], school: string = IDS.schoolOak, deactivated = false) {
  await h.db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`, [
    id, `P2-054 QA ${roles.join('+') || 'none'} ${id.slice(-4)}`, `qa${id.slice(-6)}@synthetic.invalid`,
  ]);
  if (roles.length === 0) return;
  await h.db.run(
    `INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version, deactivated_at) VALUES (?, ?, ?, ?, ?, 1, ?)`,
    [randomUUID(), IDS.tenant, school, id, JSON.stringify(roles), deactivated ? new Date().toISOString() : null],
  );
}

/** Raw HTTP call without an Idempotency-Key header (for IDEMPOTENCY_KEY_MISSING). */
async function callNoKey(method: string, urlPath: string, actorId: string, body: unknown): Promise<ApiResult> {
  const res = await fetch(`${h.baseUrl}${urlPath}`, {
    method,
    headers: { authorization: `Bearer ${mintSyntheticToken(actorId)}`, 'x-school-id': IDS.schoolOak, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json: any = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text }; }
  return { status: res.status, body: json, code: json?.code };
}

async function newSession(mode: 'STANDARD' | 'ENHANCED_SECURITY' = 'STANDARD') {
  dateSeq += 1;
  const schoolDate = `2027-05-${String(dateSeq).padStart(2, '0')}`;
  const c = await call('POST', '/v1/sessions', U.adminA, { schoolId: IDS.schoolOak, schoolDate, mode, policyRevision: 1 });
  assert.equal(c.status, 201, JSON.stringify(c.body));
  const s = await call('POST', `/v1/sessions/${c.body.sessionId}/start`, U.adminA, { expectedVersion: 1 });
  assert.equal(s.status, 200, JSON.stringify(s.body));
  return { sessionId: c.body.sessionId as string, version: Number(s.body.version) };
}
/** Visit via API, NOT queued (needs_resolution) so it can be disassociated through the API. */
async function unqueuedVisit(sessionId: string, studentIds: string[]) {
  const v = await call('POST', '/v1/visits', U.rccOnly, { sessionId, laneId: 'lane-1', vehicleId: IDS.vehicleOak, studentIds, queueImmediately: false });
  assert.equal(v.status, 201, JSON.stringify(v.body));
  return { visitId: v.body.visitId as string, version: Number(v.body.version), state: String(v.body.state) };
}
/** Disassociate through the real API (C3: POST /visits/{id}/resolve unknown:true). */
async function disassociate(visitId: string) {
  const row = await visitRow(visitId);
  const d = await call('POST', `/v1/visits/${visitId}/resolve`, U.rccOnly, { expectedVersion: row.version, unknown: true });
  assert.equal(d.status, 200, JSON.stringify(d.body));
  assert.equal(d.body.disassociated, true);
  assert.equal(d.body.vehicleId, null);
  assert.equal(d.body.familyId, null);
}
async function visitRow(id: string) {
  const r = await h.db.get<any>(`SELECT state, version, vehicle_id, family_id FROM vehicle_visit WHERE id = ?`, [id]);
  return { state: String(r.state), version: Number(r.version), vehicle: r.vehicle_id ?? null, family: r.family_id ?? null };
}
async function dismissalRow(id: string) {
  const r = await h.db.get<any>(`SELECT state, version, visit_id, release_commit_id FROM student_dismissal WHERE id = ?`, [id]);
  return { state: String(r.state), version: Number(r.version), visit: r.visit_id ?? null, commit: r.release_commit_id ?? null };
}
async function delegationRow(id: string) {
  const r = await h.db.get<any>(`SELECT state, version, consumption_release_commit_id FROM delegation WHERE id = ?`, [id]);
  return { state: String(r.state), version: Number(r.version), commit: r.consumption_release_commit_id ?? null };
}
async function caseRow(id: string) {
  const r = await h.db.get<any>(`SELECT state AS status, version, owner_user_id, restriction_detail FROM exception_case WHERE id = ?`, [id]);
  return { status: String(r.status), version: Number(r.version), owner: r.owner_user_id ?? null, restriction: r.restriction_detail ?? null };
}
const norm = (rows: any[]) => rows.map((r) => JSON.parse(JSON.stringify(r, (_k, v) => (v instanceof Date ? v.toISOString() : typeof v === 'bigint' ? Number(v) : v))));
/** Global before/after snapshot for part A: counts AND full rows of audit/outbox/reservations/batches/signals. */
async function snapshotA() {
  return {
    counts: {
      audit: await count(h.db, `SELECT COUNT(*) AS c FROM audit_event`),
      outbox: await count(h.db, `SELECT COUNT(*) AS c FROM outbox_event`),
      idempotency: await count(h.db, `SELECT COUNT(*) AS c FROM idempotency_record`),
      signals: await count(h.db, `SELECT COUNT(*) AS c FROM signal_command`),
      reservations: await count(h.db, `SELECT COUNT(*) AS c FROM release_reservation`),
      disassociations: await count(h.db, `SELECT COUNT(*) AS c FROM visit_disassociation`),
      batches: await count(h.db, `SELECT COUNT(*) AS c FROM batch`),
    },
    auditRows: norm(await h.db.all(`SELECT * FROM audit_event ORDER BY id`)),
    outboxRows: norm(await h.db.all(`SELECT * FROM outbox_event ORDER BY id`)),
    reservationRows: norm(await h.db.all(`SELECT * FROM release_reservation ORDER BY id`)),
    batchRows: norm(await h.db.all(`SELECT * FROM batch ORDER BY id`)),
    signalRows: norm(await h.db.all(`SELECT * FROM signal_command ORDER BY id`)),
    delegationRows: norm(await h.db.all(`SELECT id, state, version, consumption_release_commit_id, authorization_revision FROM delegation ORDER BY id`)),
    dismissalRows: norm(await h.db.all(`SELECT id, state, version, visit_id, release_commit_id FROM student_dismissal ORDER BY id`)),
    visitRows: norm(await h.db.all(`SELECT id, state, version, vehicle_id, family_id FROM vehicle_visit ORDER BY id`)),
  };
}
type SnapA = Awaited<ReturnType<typeof snapshotA>>;
function assertUnchanged(item: string, check: string, before: SnapA, afterSnap: SnapA) {
  const diff: string[] = [];
  for (const k of Object.keys(before) as (keyof SnapA)[]) {
    if (JSON.stringify(before[k]) !== JSON.stringify(afterSnap[k])) diff.push(k);
  }
  rec(item, `${check} :: before/after snapshot`, 'identical (counts + audit/outbox/reservation/batch/signal/delegation/dismissal/visit rows)', {
    identical: diff.length === 0, changed: diff, countsBefore: before.counts, countsAfter: afterSnap.counts,
  });
  assert.deepEqual(diff, [], `${check}: snapshot changed in ${diff.join(',')}`);
}

async function newDelegation(studentId = IDS.studentJordan) {
  const now = Date.now();
  const d = await call('POST', '/v1/delegations', IDS.userOakGuardianAvery, {
    studentId, schoolDate: new Date(now).toISOString().slice(0, 10),
    windowStart: new Date(now - 3600_000).toISOString(), windowEnd: new Date(now + 24 * 3600_000).toISOString(),
    delegateName: 'P2-054 Synthetic Delegate', delegateContact: '+15555550254', consentAcknowledged: true,
  });
  assert.equal(d.status, 201, JSON.stringify(d.body));
  assert.equal(d.body.state, 'active');
  return d.body.delegationId as string;
}
const reserveBody = (sessionId: string, visitId: string | null, studentId = IDS.studentJordan) => ({
  studentId, sessionId, visitId, authorizationRevision: 1, edgeEpoch: 1,
});

async function createCase(actor: string, body: Record<string, unknown>) {
  const r = await call('POST', '/v1/exceptions', actor, { severity: 'high', reason: 'P2-054 synthetic case', ...body });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return { id: r.body.exceptionId as string, version: Number(r.body.version), body: r.body };
}
const ownerUrl = (id: string) => `/v1/exceptions/${id}/owner`;

before(async () => {
  h = await startHarness({ port: PORT, dbPath: path.join(EVID, 'db', `qa-p2048b-${DRIVER}.sqlite`) });
  call = makeCaller(h.baseUrl);
  await insertUser(U.adminA, ['school_admin']);
  await insertUser(U.adminB, ['school_admin']);
  for (const id of [U.creator, U.opAssign, U.ownerA, U.ownerB, U.proposer, U.reviewer]) await insertUser(id, ['exception_operator']);
  await insertUser(U.rccOnly, ['rcc_operator']);
  await insertUser(U.pickupOnly, ['pickup_staff']);
  await insertUser(U.guardianOnly, ['guardian']);
  await insertUser(U.inactiveOp, ['exception_operator'], IDS.schoolOak, true);
  await insertUser(U.pineOp, ['exception_operator'], IDS.schoolPine);
  await insertUser(U.pineAdmin, ['school_admin'], IDS.schoolPine);
  await insertUser(U.noMembership, []);
  rec('0', 'harness', `driver ${DRIVER}`, { driver: h.driver, db: h.dbPath, baseUrl: h.baseUrl });
  assert.equal(h.driver, DRIVER === '' ? 'sqljs' : DRIVER);
});
after(async () => {
  await h?.close();
});

// ================================================================ 0 identities
describe('0 identities', () => {
  it('QA identities resolve with intended roles; userOakRcc unchanged (rcc_operator+pickup_staff)', async () => {
    const roles = async (id: string) => (await call('GET', '/v1/me', id)).body?.memberships?.find((m: any) => m.schoolId === IDS.schoolOak)?.roles;
    assert.deepEqual(await roles(U.adminA), ['school_admin']);
    assert.deepEqual(await roles(U.opAssign), ['exception_operator']);
    assert.deepEqual(await roles(U.rccOnly), ['rcc_operator']);
    const oakRcc = await roles(IDS.userOakRcc);
    rec('0', 'userOakRcc roles (read only)', "['rcc_operator','pickup_staff']", oakRcc);
    assert.deepEqual(oakRcc, ['rcc_operator', 'pickup_staff']);
  });
});

// ================================================================ A. VISIT_DISASSOCIATED
describe('A VISIT_DISASSOCIATED at handoff / reserve-release / commit-consumption (RG016 P2-048a §1)', { concurrency: 1 }, () => {
  const disVisits: string[] = [];
  const sessions: string[] = [];

  it('A1 handoff: disassociated visit -> 409 VISIT_DISASSOCIATED; everything unchanged; retry same key still 409', async () => {
    const { sessionId } = await newSession('STANDARD');
    sessions.push(sessionId);
    const v = await unqueuedVisit(sessionId, [IDS.studentAlice]);
    rec('A1', 'visit created via API (not queued)', 'needs_resolution', v.state);
    await disassociate(v.visitId);
    disVisits.push(v.visitId);
    const dis = await h.db.get<{ id: string }>(`SELECT id FROM student_dismissal WHERE session_id = ? AND student_id = ?`, [sessionId, IDS.studentAlice]);
    const dismissalId = String(dis!.id);
    // FIXTURE (no API path): batch stage of a disassociated visit is itself 409 VISIT_DISASSOCIATED, so the
    // dismissal cannot reach ready_for_pickup through the API. Move only the dismissal state, keep version.
    await h.db.run(`UPDATE student_dismissal SET state = 'ready_for_pickup' WHERE id = ?`, [dismissalId]);
    const d0 = await dismissalRow(dismissalId);
    assert.equal(d0.visit, v.visitId);
    const s0 = await snapshotA();
    const key = randomUUID();
    const r = await call('POST', `/v1/dismissals/${dismissalId}/handoff`, U.pickupOnly, { expectedVersion: d0.version, visitId: v.visitId }, { idem: key });
    expectCode(r, 409, 'VISIT_DISASSOCIATED', 'A1', 'handoff on disassociated visit');
    assertUnchanged('A1', 'handoff rejection', s0, await snapshotA());
    assert.deepEqual(await dismissalRow(dismissalId), d0);
    assert.equal(d0.commit, null, 'no releaseCommitId');
    const again = await call('POST', `/v1/dismissals/${dismissalId}/handoff`, U.pickupOnly, { expectedVersion: d0.version, visitId: v.visitId }, { idem: key });
    expectCode(again, 409, 'VISIT_DISASSOCIATED', 'A1', 'handoff retry with same Idempotency-Key');
    const third = await call('POST', `/v1/dismissals/${dismissalId}/handoff`, U.pickupOnly, { expectedVersion: d0.version, visitId: v.visitId });
    expectCode(third, 409, 'VISIT_DISASSOCIATED', 'A1', 'handoff retry with new Idempotency-Key');
    assertUnchanged('A1', 'handoff rejection x3', s0, await snapshotA());
  });

  it('A1-control handoff on a re-resolved (never disassociated) visit with the same fixture -> 200 release_authorized', async () => {
    const { sessionId } = await newSession('STANDARD');
    const v = await unqueuedVisit(sessionId, [IDS.studentBob]);
    const res = await call('POST', `/v1/visits/${v.visitId}/resolve`, U.rccOnly, { expectedVersion: v.version, selectedVehicleId: IDS.vehicleOak });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const dis = await h.db.get<{ id: string }>(`SELECT id FROM student_dismissal WHERE session_id = ? AND student_id = ?`, [sessionId, IDS.studentBob]);
    await h.db.run(`UPDATE student_dismissal SET state = 'ready_for_pickup' WHERE id = ?`, [String(dis!.id)]);
    const d0 = await dismissalRow(String(dis!.id));
    const r = await call('POST', `/v1/dismissals/${dis!.id}/handoff`, U.pickupOnly, { expectedVersion: d0.version, visitId: v.visitId });
    expectCode(r, 200, null, 'A1-control', 'handoff on non-disassociated visit (same fixture technique)');
    assert.equal(r.body.state, 'release_authorized');
    assert.ok(r.body.releaseCommitId);
  });

  it('A2 reserve-release on a disassociated visit -> 409; no reservation; grant/audit/outbox unchanged', async () => {
    const { sessionId } = await newSession('ENHANCED_SECURITY');
    sessions.push(sessionId);
    const v = await unqueuedVisit(sessionId, [IDS.studentJordan]);
    await disassociate(v.visitId);
    disVisits.push(v.visitId);
    const del = await newDelegation();
    const g0 = await delegationRow(del);
    const s0 = await snapshotA();
    const key = randomUUID();
    const r = await call('POST', `/v1/delegations/${del}/reserve-release`, U.pickupOnly, reserveBody(sessionId, v.visitId), { idem: key });
    expectCode(r, 409, 'VISIT_DISASSOCIATED', 'A2', 'reserve-release on disassociated visit');
    assertUnchanged('A2', 'reserve rejection', s0, await snapshotA());
    assert.deepEqual(await delegationRow(del), g0);
    assert.equal(g0.state, 'active');
    const again = await call('POST', `/v1/delegations/${del}/reserve-release`, U.pickupOnly, reserveBody(sessionId, v.visitId), { idem: key });
    expectCode(again, 409, 'VISIT_DISASSOCIATED', 'A2', 'reserve retry same key');
    assertUnchanged('A2', 'reserve rejection x2', s0, await snapshotA());
  });

  it('A3 reserve -> disassociate -> commit-consumption -> 409; reservation, grant, version, audit, outbox unchanged', async () => {
    const { sessionId } = await newSession('ENHANCED_SECURITY');
    sessions.push(sessionId);
    const v = await unqueuedVisit(sessionId, [IDS.studentJordan]);
    const del = await newDelegation();
    const rkey = randomUUID();
    const res = await call('POST', `/v1/delegations/${del}/reserve-release`, U.pickupOnly, { ...reserveBody(sessionId, v.visitId), ttlMs: 600_000 }, { idem: rkey });
    expectCode(res, 200, null, 'A3', 'reserve on clean visit (before disassociation)');
    const reservationId = res.body.reservationId as string;
    await disassociate(v.visitId);
    disVisits.push(v.visitId);
    const g0 = await delegationRow(del);
    const r0 = norm([await h.db.get(`SELECT * FROM release_reservation WHERE id = ?`, [reservationId])])[0];
    const s0 = await snapshotA();
    const ckey = randomUUID();
    const c = await call('POST', `/v1/delegations/${del}/commit-consumption`, U.pickupOnly, { reservationId }, { idem: ckey });
    expectCode(c, 409, 'VISIT_DISASSOCIATED', 'A3', 'commit after reserve then disassociate');
    assertUnchanged('A3', 'commit rejection', s0, await snapshotA());
    assert.deepEqual(await delegationRow(del), g0);
    assert.equal(g0.state, 'active');
    assert.equal(g0.commit, null, 'no consumption / releaseCommitId');
    const r1 = norm([await h.db.get(`SELECT * FROM release_reservation WHERE id = ?`, [reservationId])])[0];
    assert.deepEqual(r1, r0, 'reservation not released/consumed/altered');
    assert.equal(r1.release_commit_id ?? null, null);
    const again = await call('POST', `/v1/delegations/${del}/commit-consumption`, U.pickupOnly, { reservationId }, { idem: ckey });
    expectCode(again, 409, 'VISIT_DISASSOCIATED', 'A3', 'commit retry same key');
    const again2 = await call('POST', `/v1/delegations/${del}/commit-consumption`, U.pickupOnly, { reservationId });
    expectCode(again2, 409, 'VISIT_DISASSOCIATED', 'A3', 'commit retry new key');
    assertUnchanged('A3', 'commit rejection x3', s0, await snapshotA());
    // Observation (not an oracle: spec says "Idempotent on Idempotency-Key" for reserve): replaying the ORIGINAL
    // pre-disassociation reserve key. Recorded only; must not create a new reservation.
    const replay = await call('POST', `/v1/delegations/${del}/reserve-release`, U.pickupOnly, { ...reserveBody(sessionId, v.visitId), ttlMs: 600_000 }, { idem: rkey });
    const s1 = await snapshotA();
    rec('A3-obs', 'replay of the pre-disassociation reserve Idempotency-Key (informational)', 'no new reservation', {
      status: replay.status, code: replay.code, reservationId: replay.body?.reservationId, replay: replay.body?.replay,
      reservationsBefore: s0.counts.reservations, reservationsAfter: s1.counts.reservations,
    });
    assert.equal(s1.counts.reservations, s0.counts.reservations, 'reserve replay must not create a reservation');
    const c3 = await call('POST', `/v1/delegations/${del}/commit-consumption`, U.pickupOnly, { reservationId });
    expectCode(c3, 409, 'VISIT_DISASSOCIATED', 'A3', 'commit still 409 after reserve replay');
    assert.deepEqual(await delegationRow(del), g0);
  });

  it('A3-control reserve -> commit on a clean visit -> 200 consumed (proves the 409s are the disassociation rule)', async () => {
    const { sessionId } = await newSession('ENHANCED_SECURITY');
    const v = await unqueuedVisit(sessionId, [IDS.studentJordan]);
    const del = await newDelegation();
    const res = await call('POST', `/v1/delegations/${del}/reserve-release`, U.pickupOnly, { ...reserveBody(sessionId, v.visitId), ttlMs: 600_000 });
    expectCode(res, 200, null, 'A3-control', 'reserve clean');
    const c = await call('POST', `/v1/delegations/${del}/commit-consumption`, U.pickupOnly, { reservationId: res.body.reservationId });
    expectCode(c, 200, null, 'A3-control', 'commit clean');
    assert.equal(c.body.delegationState, 'consumed');
    assert.ok(c.body.releaseCommitId);
  });

  it('A4 observation: reserve with visitId null for a student whose visit is disassociated (contract keys on the visit)', async () => {
    const { sessionId } = await newSession('ENHANCED_SECURITY');
    const v = await unqueuedVisit(sessionId, [IDS.studentJordan]);
    await disassociate(v.visitId);
    disVisits.push(v.visitId);
    const del = await newDelegation();
    const r = await call('POST', `/v1/delegations/${del}/reserve-release`, U.pickupOnly, { ...reserveBody(sessionId, null), ttlMs: 600_000 });
    let commit: ApiResult | null = null;
    if (r.status === 200) commit = await call('POST', `/v1/delegations/${del}/commit-consumption`, U.pickupOnly, { reservationId: r.body.reservationId });
    rec('A4-obs', 'reserve/commit with visitId null while the student\'s visit is disassociated (informational; not contracted)', 'not specified by P2-048a', {
      reserve: { status: r.status, code: r.code }, commit: commit ? { status: commit.status, code: commit.code, delegationState: commit.body?.delegationState } : null,
    });
  });

  it('A5 no re-link: every disassociated visit keeps vehicle/family null; a rejected re-associate resolve changes nothing', async () => {
    for (const id of disVisits) {
      const before = await visitRow(id);
      const vr = await call('POST', `/v1/visits/${id}/resolve`, U.rccOnly, { expectedVersion: before.version, selectedVehicleId: IDS.vehicleOak });
      expectCode(vr, 409, null, 'A5', `re-associate resolve on disassociated visit ${id.slice(0, 8)}`);
      const afterRow = await visitRow(id);
      rec('A5', `visit ${id.slice(0, 8)} after rejections`, 'vehicle=null family=null, row unchanged', { before, after: afterRow, resolveCode: vr.code });
      assert.deepEqual(afterRow, before);
      assert.equal(afterRow.vehicle, null);
      assert.equal(afterRow.family, null);
      assert.equal(await count(h.db, `SELECT COUNT(*) AS c FROM visit_disassociation WHERE visit_id = ?`, [id]), 1);
    }
  });

  it('A6 no signal command for any session used by the rejection cases', async () => {
    for (const s of sessions) {
      const n = await count(h.db, `SELECT COUNT(*) AS c FROM signal_command WHERE session_id = ?`, [s]);
      rec('A6', `signal_command for session ${s.slice(0, 8)}`, '0', n);
      assert.equal(n, 0);
    }
  });
});

// ================================================================ B. owner assign / reassign
describe('B POST /exceptions/{id}/owner (RG016 P2-048a §2; OpenAPI assignExceptionOwner)', { concurrency: 1 }, () => {
  let sessionId = '';
  let caseId = '';
  let ver = 0;
  const auditCount = () => count(h.db, `SELECT COUNT(*) AS c FROM audit_event WHERE entity_id = ? AND action = 'exception_owner_assign'`, [caseId]);
  const outboxCount = () => count(h.db, `SELECT COUNT(*) AS c FROM outbox_event WHERE aggregate_id = ? AND event_type = 'exception.owner_assigned'`, [caseId]);
  async function unchangedSince(item: string, check: string, c0: Awaited<ReturnType<typeof caseRow>>, a0: number, o0: number) {
    const c1 = await caseRow(caseId);
    const a1 = await auditCount();
    const o1 = await outboxCount();
    rec(item, `${check} :: case/audit/outbox unchanged`, 'identical', { case: { before: c0, after: c1 }, audit: [a0, a1], outbox: [o0, o1] });
    assert.deepEqual(c1, c0);
    assert.equal(a1, a0);
    assert.equal(o1, o0);
  }

  before(async () => {
    sessionId = (await newSession('STANDARD')).sessionId;
    const c = await createCase(U.creator, { sessionId, type: 'stalled_vehicle' });
    caseId = c.id;
    ver = c.version;
    assert.equal(c.body.ownerUserId ?? null, null);
  });

  it('B1 roles: rcc_operator, pickup_staff, guardian, userOakRcc (rcc+pickup), Pine-only operator via Oak header -> 403 ROLE_DENIED; no write', async () => {
    const c0 = await caseRow(caseId);
    const a0 = await auditCount();
    const o0 = await outboxCount();
    for (const [label, id] of [['rcc_operator', U.rccOnly], ['pickup_staff', U.pickupOnly], ['guardian', U.guardianOnly], ['userOakRcc (rcc_operator+pickup_staff)', IDS.userOakRcc]] as const) {
      const r = await call('POST', ownerUrl(caseId), id, { expectedVersion: ver, ownerUserId: U.ownerA, reason: 'P2-054 role probe' });
      expectCode(r, 403, 'ROLE_DENIED', 'B1', `assign as ${label}`);
    }
    const pine = await call('POST', ownerUrl(caseId), U.pineOp, { expectedVersion: ver, ownerUserId: U.ownerA, reason: 'P2-054 role probe' });
    rec('B1', 'Pine-only exception_operator with X-School-Id Oak (no Oak membership)', '403 (no membership at Oak)', { status: pine.status, code: pine.code });
    assert.equal(pine.status, 403, JSON.stringify(pine.body));
    const deact = await call('POST', ownerUrl(caseId), U.inactiveOp, { expectedVersion: ver, ownerUserId: U.ownerA, reason: 'P2-054 role probe' });
    rec('B1', 'deactivated exception_operator', '403 (no current membership)', { status: deact.status, code: deact.code });
    assert.equal(deact.status, 403, JSON.stringify(deact.body));
    await unchangedSince('B1', 'denied roles', c0, a0, o0);
  });

  it('B2 cross-school / unknown case -> 404 NOT_FOUND', async () => {
    const c0 = await caseRow(caseId);
    const a0 = await auditCount();
    const o0 = await outboxCount();
    const pine = await call('POST', ownerUrl(caseId), U.pineOp, { expectedVersion: ver, ownerUserId: U.ownerA, reason: 'cross-school' }, { schoolId: IDS.schoolPine });
    expectCode(pine, 404, 'NOT_FOUND', 'B2', 'Pine exception_operator (X-School-Id Pine) on an Oak case');
    const pineAdm = await call('POST', ownerUrl(caseId), U.pineAdmin, { expectedVersion: ver, ownerUserId: U.pineOp, reason: 'cross-school' }, { schoolId: IDS.schoolPine });
    expectCode(pineAdm, 404, 'NOT_FOUND', 'B2', 'Pine school_admin (X-School-Id Pine) on an Oak case');
    const unknown = await call('POST', ownerUrl(randomUUID()), U.adminA, { expectedVersion: 1, ownerUserId: U.ownerA, reason: 'unknown case' });
    expectCode(unknown, 404, 'NOT_FOUND', 'B2', 'unknown case id');
    await unchangedSince('B2', 'cross-school', c0, a0, o0);
  });

  it('B3 ineligible owner -> 422 OWNER_NOT_ELIGIBLE (guardian, deactivated, other-school, no membership, unknown user)', async () => {
    const c0 = await caseRow(caseId);
    const a0 = await auditCount();
    const o0 = await outboxCount();
    for (const [label, id] of [
      ['guardian-only', U.guardianOnly], ['deactivated staff', U.inactiveOp], ['Pine-only staff', U.pineOp],
      ['user with no membership', U.noMembership], ['unknown user uuid', randomUUID()], ['seeded Oak guardian Avery', IDS.userOakGuardianAvery],
    ] as const) {
      const r = await call('POST', ownerUrl(caseId), U.adminA, { expectedVersion: ver, ownerUserId: id, reason: 'eligibility probe' });
      expectCode(r, 422, 'OWNER_NOT_ELIGIBLE', 'B3', `owner = ${label}`);
    }
    await unchangedSince('B3', 'ineligible owners', c0, a0, o0);
  });

  it('B4 version: omitted/null -> 409 VERSION_REQUIRED; mismatch -> 409 STALE_VERSION; non-integer/0 -> 422 VALIDATION', async () => {
    const c0 = await caseRow(caseId);
    const a0 = await auditCount();
    const o0 = await outboxCount();
    expectCode(await call('POST', ownerUrl(caseId), U.adminA, { ownerUserId: U.ownerA, reason: 'r' }), 409, 'VERSION_REQUIRED', 'B4', 'expectedVersion omitted');
    expectCode(await call('POST', ownerUrl(caseId), U.adminA, { expectedVersion: null, ownerUserId: U.ownerA, reason: 'r' }), 409, 'VERSION_REQUIRED', 'B4', 'expectedVersion null');
    expectCode(await call('POST', ownerUrl(caseId), U.adminA, { expectedVersion: ver + 3, ownerUserId: U.ownerA, reason: 'r' }), 409, 'STALE_VERSION', 'B4', 'expectedVersion ahead');
    if (ver > 1) expectCode(await call('POST', ownerUrl(caseId), U.adminA, { expectedVersion: ver - 1, ownerUserId: U.ownerA, reason: 'r' }), 409, 'STALE_VERSION', 'B4', 'expectedVersion behind');
    expectCode(await call('POST', ownerUrl(caseId), U.adminA, { expectedVersion: 0, ownerUserId: U.ownerA, reason: 'r' }), 422, 'VALIDATION', 'B4', 'expectedVersion 0');
    expectCode(await call('POST', ownerUrl(caseId), U.adminA, { expectedVersion: String(ver), ownerUserId: U.ownerA, reason: 'r' }), 422, 'VALIDATION', 'B4', 'expectedVersion string');
    await unchangedSince('B4', 'version rejections', c0, a0, o0);
  });

  it('B5 reason: missing / empty / blank / non-string -> 422 REASON_REQUIRED; malformed fields -> 422 VALIDATION; bay -> 400; no key -> 400', async () => {
    const c0 = await caseRow(caseId);
    const a0 = await auditCount();
    const o0 = await outboxCount();
    expectCode(await call('POST', ownerUrl(caseId), U.adminA, { expectedVersion: ver, ownerUserId: U.ownerA }), 422, 'REASON_REQUIRED', 'B5', 'reason missing');
    expectCode(await call('POST', ownerUrl(caseId), U.adminA, { expectedVersion: ver, ownerUserId: U.ownerA, reason: '' }), 422, 'REASON_REQUIRED', 'B5', 'reason empty');
    expectCode(await call('POST', ownerUrl(caseId), U.adminA, { expectedVersion: ver, ownerUserId: U.ownerA, reason: '   ' }), 422, 'REASON_REQUIRED', 'B5', 'reason blank');
    expectCode(await call('POST', ownerUrl(caseId), U.adminA, { expectedVersion: ver, ownerUserId: U.ownerA, reason: 42 }), 422, 'REASON_REQUIRED', 'B5', 'reason non-string');
    expectCode(await call('POST', ownerUrl(caseId), U.adminA, { expectedVersion: ver, ownerUserId: 'not-a-uuid', reason: 'r' }), 422, 'VALIDATION', 'B5', 'ownerUserId not uuid');
    expectCode(await call('POST', ownerUrl(caseId), U.adminA, { expectedVersion: ver, reason: 'r' }), 422, 'VALIDATION', 'B5', 'ownerUserId missing');
    expectCode(await call('POST', ownerUrl(caseId), U.adminA, { expectedVersion: ver, ownerUserId: U.ownerA, reason: 'r', actorId: U.adminB }), 422, 'VALIDATION', 'B5', 'unknown key actorId');
    expectCode(await call('POST', ownerUrl(caseId), U.adminA, { expectedVersion: ver, ownerUserId: U.ownerA, reason: 'r', bayId: 'b1' }), 400, 'BAY_FORBIDDEN', 'B5', 'bay field');
    expectCode(await callNoKey('POST', ownerUrl(caseId), U.adminA, { expectedVersion: ver, ownerUserId: U.ownerA, reason: 'r' }), 400, 'IDEMPOTENCY_KEY_MISSING', 'B5', 'no Idempotency-Key');
    await unchangedSince('B5', 'reason/validation rejections', c0, a0, o0);
  });

  let firstResponse: any = null;
  const KEY1 = randomUUID();
  const BODY1 = () => ({ expectedVersion: ver, ownerUserId: U.ownerA, reason: 'P2-054 first owner: follow-up accountability' });

  it('B6 school_admin assigns first owner: 200; response/audit/event per contract; version bumped; status unchanged', async () => {
    const c0 = await caseRow(caseId);
    const sig0 = await count(h.db, `SELECT COUNT(*) AS c FROM signal_command`);
    const body = BODY1();
    const t0 = Date.now();
    const r = await call('POST', ownerUrl(caseId), U.adminA, body, { idem: KEY1 });
    expectCode(r, 200, null, 'B6', 'school_admin first assignment');
    firstResponse = r.body;
    const err = schemaErrors('AssignExceptionOwnerResponse', r.body);
    rec('B6', 'response validates against AssignExceptionOwnerResponse', 'valid', err ?? 'valid');
    assert.equal(err, null, err ?? '');
    const a = r.body.assignment;
    assert.equal(a.previousOwnerUserId, null);
    assert.equal(a.newOwnerUserId, U.ownerA);
    assert.equal(a.actorId, U.adminA);
    assert.equal(a.reason, body.reason);
    assert.equal(a.grantsRoles, false);
    assert.equal(a.grantsReleaseAuthority, false);
    assert.equal(a.permitsSelfSecondaryApproval, false);
    assert.ok(Math.abs(Date.parse(a.assignedAt) - t0) < 60_000);
    const au = r.body.audit;
    assert.equal(au.action, 'exception_owner_assign');
    assert.equal(au.entityType, 'exception_case');
    assert.equal(au.entityId, caseId);
    assert.equal(au.actorId, U.adminA);
    assert.equal(au.reason, body.reason);
    assert.equal(au.beforeState ?? null, null);
    assert.equal(au.afterState, U.ownerA);
    assert.equal(au.outcome, 'success');
    assert.equal(r.body.exception.ownerUserId, U.ownerA);
    assert.equal(Number(r.body.exception.version), ver + 1);
    assert.equal(r.body.exception.status, c0.status, 'assignment does not change status');
    // DB audit row
    const rows = await h.db.all<any>(`SELECT * FROM audit_event WHERE entity_id = ? AND action = 'exception_owner_assign'`, [caseId]);
    assert.equal(rows.length, 1);
    const row = rows[0];
    rec('B6', 'audit_event row', 'actor, reason, before=null, after=ownerA, state_version=v+1, outcome success, entity_type exception_case', {
      actor_id: row.actor_id, reason: row.reason, before_state: row.before_state, after_state: row.after_state, state_version: row.state_version,
      entity_type: row.entity_type, outcome: row.outcome, recorded_at: row.recorded_at instanceof Date ? row.recorded_at.toISOString() : row.recorded_at,
    });
    assert.equal(row.actor_id, U.adminA);
    assert.equal(row.reason, body.reason);
    assert.equal(row.before_state ?? null, null);
    assert.equal(String(row.after_state).replace(/^"|"$/g, ''), U.ownerA);
    assert.equal(Number(row.state_version), ver + 1);
    assert.equal(row.entity_type, 'exception_case');
    assert.equal(row.outcome, 'success');
    assert.ok(row.recorded_at);
    // Outbox event payload validates against exception-owner-assigned.payload.schema.json
    const ev = await h.db.all<any>(`SELECT * FROM outbox_event WHERE aggregate_id = ? AND event_type = 'exception.owner_assigned'`, [caseId]);
    assert.equal(ev.length, 1);
    const payload = jsonCol(ev[0].payload_json ?? ev[0].payload);
    const ok = ownerEventValidate(payload);
    rec('B6', 'exception.owner_assigned payload schema', 'valid; actorRole school_admin; previous null', { valid: ok, errors: ownerEventValidate.errors ?? null, payload });
    assert.ok(ok, JSON.stringify(ownerEventValidate.errors));
    assert.equal(payload.actorRole, 'school_admin');
    assert.equal(payload.previousOwnerUserId, null);
    assert.equal(payload.newOwnerUserId, U.ownerA);
    assert.equal(payload.sessionId, sessionId);
    const cnow = await caseRow(caseId);
    assert.equal(cnow.version, ver + 1);
    assert.equal(cnow.owner, U.ownerA);
    assert.equal(cnow.restriction, c0.restriction);
    assert.equal(await count(h.db, `SELECT COUNT(*) AS c FROM signal_command`), sig0, 'no signal write');
    ver += 1;
  });

  it('B7 idempotency: same key + same body -> same response, no second audit/event/version; same key + different body -> 409 IDEMPOTENCY_CONFLICT', async () => {
    const c0 = await caseRow(caseId);
    const a0 = await auditCount();
    const o0 = await outboxCount();
    const replayBody = { expectedVersion: ver - 1, ownerUserId: U.ownerA, reason: 'P2-054 first owner: follow-up accountability' };
    const r = await call('POST', ownerUrl(caseId), U.adminA, replayBody, { idem: KEY1 });
    rec('B7', 'replay same key + same body', '200, byte-identical body', { status: r.status, identical: JSON.stringify(r.body) === JSON.stringify(firstResponse) });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body, firstResponse);
    await unchangedSince('B7', 'replay', c0, a0, o0);
    const diff = await call('POST', ownerUrl(caseId), U.adminA, { ...replayBody, reason: 'different reason' }, { idem: KEY1 });
    expectCode(diff, 409, 'IDEMPOTENCY_CONFLICT', 'B7', 'same key + different reason');
    const diff2 = await call('POST', ownerUrl(caseId), U.adminA, { ...replayBody, ownerUserId: U.ownerB }, { idem: KEY1 });
    expectCode(diff2, 409, 'IDEMPOTENCY_CONFLICT', 'B7', 'same key + different owner');
    await unchangedSince('B7', 'conflict', c0, a0, o0);
  });

  it('B8 exception_operator reassigns A -> B: 200; previous=A; audit before=A after=B; event actorRole exception_operator', async () => {
    const r = await call('POST', ownerUrl(caseId), U.opAssign, { expectedVersion: ver, ownerUserId: U.ownerB, reason: 'P2-054 reassign to B' });
    expectCode(r, 200, null, 'B8', 'exception_operator reassign A->B');
    assert.equal(schemaErrors('AssignExceptionOwnerResponse', r.body), null);
    assert.equal(r.body.assignment.previousOwnerUserId, U.ownerA);
    assert.equal(r.body.assignment.newOwnerUserId, U.ownerB);
    assert.equal(r.body.assignment.actorId, U.opAssign);
    assert.equal(r.body.audit.beforeState, U.ownerA);
    assert.equal(r.body.audit.afterState, U.ownerB);
    assert.equal(Number(r.body.exception.version), ver + 1);
    const rows = await h.db.all<any>(`SELECT * FROM audit_event WHERE entity_id = ? AND action = 'exception_owner_assign' ORDER BY state_version`, [caseId]);
    assert.equal(rows.length, 2);
    assert.equal(String(rows[1].before_state).replace(/^"|"$/g, ''), U.ownerA);
    assert.equal(String(rows[1].after_state).replace(/^"|"$/g, ''), U.ownerB);
    assert.equal(rows[1].actor_id, U.opAssign);
    const ev = await h.db.all<any>(`SELECT * FROM outbox_event WHERE aggregate_id = ? AND event_type = 'exception.owner_assigned' ORDER BY aggregate_version`, [caseId]);
    assert.equal(ev.length, 2);
    const p = jsonCol(ev[1].payload_json ?? ev[1].payload);
    assert.ok(ownerEventValidate(p), JSON.stringify(ownerEventValidate.errors));
    assert.equal(p.actorRole, 'exception_operator');
    assert.equal(p.previousOwnerUserId, U.ownerA);
    rec('B8', 'reassign audit + event', 'before=A after=B actorRole exception_operator', { audit: { before: rows[1].before_state, after: rows[1].after_state }, actorRole: p.actorRole });
    ver += 1;
    const old = await call('POST', ownerUrl(caseId), U.opAssign, { expectedVersion: ver - 1, ownerUserId: U.ownerA, reason: 'stale' });
    expectCode(old, 409, 'STALE_VERSION', 'B8', 'reassign with pre-reassign version');
  });

  it('B9 eligible staff owners beyond exception_operator (pickup_staff) accepted; observations for open questions', async () => {
    const r = await call('POST', ownerUrl(caseId), U.adminA, { expectedVersion: ver, ownerUserId: U.pickupOnly, reason: 'pickup_staff is active staff' });
    expectCode(r, 200, null, 'B9', 'owner = pickup_staff (active staff membership)');
    ver += 1;
    const same = await call('POST', ownerUrl(caseId), U.adminA, { expectedVersion: ver, ownerUserId: U.pickupOnly, reason: 'reassign to current owner' });
    rec('B9-obs', 'reassign to the current owner (P2-048a open question 2; not encoded)', 'unspecified', { status: same.status, code: same.code, version: same.body?.exception?.version });
    if (same.status === 200) ver = Number(same.body.exception.version);
    // Ownership grants no roles: pickup_staff owner still cannot assign, propose or resolve.
    expectCode(await call('POST', ownerUrl(caseId), U.pickupOnly, { expectedVersion: ver, ownerUserId: U.ownerA, reason: 'owner tries to assign' }), 403, 'ROLE_DENIED', 'B9', 'pickup_staff owner cannot assign (grantsRoles false)');
    const fin = await call('POST', ownerUrl(caseId), U.opAssign, { expectedVersion: ver, ownerUserId: U.ownerB, reason: 'back to B' });
    expectCode(fin, 200, null, 'B9', 'reassign back to B');
    ver += 1;
  });
});

// ================================================================ B-close. P2-045 unfinished row now reachable
describe('B-close ownerless case: assign owner, then A2 close succeeds (RG016 A2 "named owner" + P2-048a)', { concurrency: 1 }, () => {
  it('unowned open case blocks close (ACKNOWLEDGEMENT_INCOMPLETE); after assignment close -> 200; case stays open and owned', async () => {
    const { sessionId, version } = await newSession('STANDARD');
    const c = await createCase(U.creator, { sessionId, type: 'stalled_vehicle' });
    const ack = { caseId: c.id, reasonForRemainingOpen: 'awaiting_follow_up', nextFollowUp: 'next_school_day' };
    const close = () => call('POST', `/v1/sessions/${sessionId}/close`, U.adminA, { expectedVersion: version, reconciliationReportId: randomUUID(), unresolvedCaseAcknowledgements: [ack] });
    expectCode(await close(), 409, 'ACKNOWLEDGEMENT_INCOMPLETE', 'B-close', 'close with unowned case + ack (before assignment)');
    const a = await call('POST', ownerUrl(c.id), U.opAssign, { expectedVersion: c.version, ownerUserId: U.ownerA, reason: 'name an owner so the session can close' });
    expectCode(a, 200, null, 'B-close', 'assign owner on the open case');
    const ok = await close();
    expectCode(ok, 200, null, 'B-close', 'close after owner assignment');
    const cr = await caseRow(c.id);
    rec('B-close', 'case after close', 'status not resolved; owner ownerA', cr);
    assert.notEqual(cr.status, 'resolved');
    assert.equal(cr.owner, U.ownerA);
  });
});

// ================================================================ C. ownership does not allow self-approval
describe('C ownership grants no self-approval (RG016 B1 separation + P2-048a §2)', { concurrency: 1 }, () => {
  let caseId = '';
  let proposalId = '';
  const v = async () => (await caseRow(caseId)).version;
  const approve = async (actor: string) => call('POST', `/v1/exceptions/${caseId}/secondary-approvals`, actor, { expectedVersion: await v(), proposalId });
  const assign = async (owner: string, actor: string = U.adminA) => {
    const r = await call('POST', ownerUrl(caseId), actor, { expectedVersion: await v(), ownerUserId: owner, reason: `P2-054 C owner -> ${owner.slice(-4)}` });
    expectCode(r, 200, null, 'C', `assign owner ${owner.slice(-4)}`);
    return r;
  };

  before(async () => {
    const { sessionId } = await newSession('STANDARD');
    const c = await createCase(U.creator, { sessionId, type: 'staff_disagreement' });
    caseId = c.id;
    await assign(U.ownerA);
    const p = await call('POST', `/v1/exceptions/${caseId}/resolution-proposals`, U.proposer, { expectedVersion: await v(), proposedResolution: 'disassociate_false_observation' });
    assert.equal(p.status, 201, JSON.stringify(p.body));
    proposalId = p.body.proposal.proposalId;
  });

  it('C1 current owner (assigned via the new route) approving -> 403 SELF_APPROVAL_FORBIDDEN; no approval row', async () => {
    const n0 = await count(h.db, `SELECT COUNT(*) AS c FROM exception_secondary_approval WHERE exception_id = ?`, [caseId]).catch(() => -1);
    expectCode(await approve(U.ownerA), 403, 'SELF_APPROVAL_FORBIDDEN', 'C1', 'owner A approves own case');
    const n1 = await count(h.db, `SELECT COUNT(*) AS c FROM exception_secondary_approval WHERE exception_id = ?`, [caseId]).catch(() => -1);
    assert.equal(n1, n0);
  });

  it('C2 owner + proposer: reassign owner to the proposer -> proposer approving -> 403 SELF_APPROVAL_FORBIDDEN', async () => {
    await assign(U.proposer, U.opAssign);
    expectCode(await approve(U.proposer), 403, 'SELF_APPROVAL_FORBIDDEN', 'C2', 'owner+proposer approves');
    expectCode(await approve(U.creator), 403, 'SELF_APPROVAL_FORBIDDEN', 'C2', 'creator approves');
  });

  it('C3 owner who proposes a new proposal then approves it -> 403 SELF_APPROVAL_FORBIDDEN', async () => {
    await assign(U.ownerB);
    const p = await call('POST', `/v1/exceptions/${caseId}/resolution-proposals`, U.ownerB, { expectedVersion: await v(), proposedResolution: 'disassociate_false_observation' });
    expectCode(p, 201, null, 'C3', 'owner B proposes (exception_operator may propose)');
    proposalId = p.body.proposal.proposalId;
    expectCode(await approve(U.ownerB), 403, 'SELF_APPROVAL_FORBIDDEN', 'C3', 'owner B (also proposer) approves');
    expectCode(await approve(U.proposer), 201, null, 'C3', 'former owner/proposer of a superseded proposal, now independent, approves');
  });

  it('C4 approver later becomes owner -> reviewerStillEligible false (approval stops counting)', async () => {
    const before = await call('GET', `/v1/exceptions/${caseId}/secondary-review`, U.adminA);
    assert.equal(before.status, 200, JSON.stringify(before.body));
    const apBefore = before.body.approvals.find((x: any) => x.reviewerUserId === U.proposer && x.proposalId === proposalId);
    assert.ok(apBefore, 'approval present');
    await assign(U.proposer, U.adminB);
    const afterR = await call('GET', `/v1/exceptions/${caseId}/secondary-review`, U.adminA);
    assert.equal(afterR.status, 200, JSON.stringify(afterR.body));
    assert.equal(schemaErrors('SecondaryReviewState', afterR.body), null);
    const ap = afterR.body.approvals.find((x: any) => x.reviewerUserId === U.proposer && x.proposalId === proposalId);
    rec('C4', 'approval after approver became owner', 'reviewerStillEligible=false (OpenAPI SecondaryReviewApproval; RG016 B1 "stops counting")', {
      before: { valid: apBefore.valid, reviewerStillEligible: apBefore.reviewerStillEligible, approvedForCurrentRevision: before.body.approvedForCurrentRevision },
      after: { valid: ap?.valid, reviewerStillEligible: ap?.reviewerStillEligible, approvedForCurrentRevision: afterR.body.approvedForCurrentRevision },
      authorizesResolution: afterR.body.authorizesResolution,
    });
    assert.equal(apBefore.reviewerStillEligible, true);
    assert.equal(ap.reviewerStillEligible, false);
    assert.equal(afterR.body.authorizesResolution, false);
  });

  it('C5 pickup_staff owner gains no review/propose role -> 403 on approve and propose', async () => {
    await assign(U.pickupOnly);
    const a = await approve(U.pickupOnly);
    rec('C5', 'pickup_staff owner approves', '403 (SELF_APPROVAL_FORBIDDEN runs before eligibility, or ROLE_DENIED)', { status: a.status, code: a.code });
    assert.equal(a.status, 403, JSON.stringify(a.body));
    assert.ok(['SELF_APPROVAL_FORBIDDEN', 'ROLE_DENIED'].includes(String(a.code)));
    expectCode(await call('POST', `/v1/exceptions/${caseId}/resolution-proposals`, U.pickupOnly, { expectedVersion: await v(), proposedResolution: 'disassociate_false_observation' }), 403, 'ROLE_DENIED', 'C5', 'pickup_staff owner proposes');
    expectCode(await call('POST', `/v1/exceptions/${caseId}/resolve`, U.pickupOnly, { expectedVersion: await v(), resolution: 'disassociate_false_observation', reason: 'owner resolve' }), 403, 'ROLE_DENIED', 'C5', 'pickup_staff owner resolves');
  });
});
