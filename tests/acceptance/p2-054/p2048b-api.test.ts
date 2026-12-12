import {linkedGuardianFixture} from '../p2-126/positive-fixture.ts';
/**
 * TASK-P2-054 — QA API verification of Backend P2-048b on product commit a505fec (main).
 * TASK-P2-057 (f19e4a7): extended at the end of this file with cases a–f (eligible-owners parity, NEW-1,
 * GET /dismissals gate, custody keys on hold/retain, hold/retain detail on list/snapshot/SSE, retain staff).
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
import { randomUUID, createHash } from 'node:crypto';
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
  return { sessionId: c.body.sessionId as string, version: Number(s.body.version), schoolDate };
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

// P2-085b FIXTURE: optional schoolDate so the delegation is dated for the session it is reserved against.
// Contract: P2-059c rule 2 / TASK-P2-059c-CODES.md — 409 DELEGATION_DATE_MISMATCH when delegation.school_date !=
// session.school_date (reserve + commit). A2/A3/A3-control test VISIT_DISASSOCIATED, not the date rule.
async function newDelegation(studentId = IDS.studentJordan, schoolDate?: string) {
  const now = Date.now();
  const d = await call('POST', '/v1/delegations', IDS.userOakGuardianAvery, {
    studentId, schoolDate: schoolDate ?? new Date(now).toISOString().slice(0, 10),
    windowStart: new Date(now - 3600_000).toISOString(), windowEnd: new Date(now + 24 * 3600_000).toISOString(),
    delegateName: 'P2-054 Synthetic Delegate', delegateContact: '+15555550254', consentAcknowledged: true,
  });
  assert.equal(d.status, 201, JSON.stringify(d.body));
  assert.equal(d.body.state, 'active');
  return d.body.delegationId as string;
}
/** P2-085b FIXTURE: record the delegate's arriving party the normal way (QR validate by the verifier).
 * Contract: P2-059c rule 1 (TASK-P2-059c.md / TASK-P2-059b.md Part B) — reserve needs a visit_party family match,
 * else 409 VISIT_MISMATCH. The QR row is a QA insert (same technique as cloud-api restricted-creator-p2-082 test). */
async function arriveDelegate(delegationId: string, visitId: string) {
  const token = `p2085b-${randomUUID()}`;
  await h.db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z', 1)`,
    [randomUUID(), delegationId, createHash('sha256').update(token).digest('hex')]);
  const r = await call('POST', '/v1/qr-presentations/validate', IDS.userOakVerifier, { opaqueToken: token, visitId });
  assert.equal(r.status, 200, JSON.stringify(r.body));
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
    const guardian=await linkedGuardianFixture(h.db,IDS.studentBob);
    const arrival=await call('POST',`/v1/visits/${v.visitId}/guardian-arrival`,U.pickupOnly,{studentId:IDS.studentBob,guardianUserId:guardian});assert.equal(arrival.status,200,JSON.stringify(arrival.body));
    const d0 = await dismissalRow(String(dis!.id));
    const r = await call('POST', `/v1/dismissals/${dis!.id}/handoff`, U.pickupOnly, { expectedVersion: d0.version, visitId: v.visitId });
    expectCode(r, 200, null, 'A1-control', 'handoff on non-disassociated visit (same fixture technique)');
    assert.equal(r.body.state, 'release_authorized');
    assert.ok(r.body.releaseCommitId);
  });

  it('A2 reserve-release on a disassociated visit -> 409; no reservation; grant/audit/outbox unchanged', async () => {
    const { sessionId, schoolDate } = await newSession('ENHANCED_SECURITY');
    sessions.push(sessionId);
    const v = await unqueuedVisit(sessionId, [IDS.studentJordan]);
    await disassociate(v.visitId);
    disVisits.push(v.visitId);
    const del = await newDelegation(IDS.studentJordan, schoolDate); // P2-085b: date matches session (P2-059c)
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
    const { sessionId, schoolDate } = await newSession('ENHANCED_SECURITY');
    sessions.push(sessionId);
    const v = await unqueuedVisit(sessionId, [IDS.studentJordan]);
    const del = await newDelegation(IDS.studentJordan, schoolDate); // P2-085b: date matches session (P2-059c)
    await arriveDelegate(del, v.visitId); // P2-085b: visit_party (P2-059c)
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
    const { sessionId, schoolDate } = await newSession('ENHANCED_SECURITY');
    const v = await unqueuedVisit(sessionId, [IDS.studentJordan]);
    const del = await newDelegation(IDS.studentJordan, schoolDate); // P2-085b: date matches session (P2-059c)
    await arriveDelegate(del, v.visitId); // P2-085b: visit_party (P2-059c)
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

  // P2-085b CONTRACT CHANGE: P2-059a (TASK-P2-059b.md Part A, TASK-P2-059a.md, TASK-P2-059c-CODES.md) narrowed owner
  // eligibility to school_admin | exception_operator; pickup_staff is now 422 OWNER_NOT_ELIGIBLE (was 200 under P2-048a).
  // Kept intent: an eligible owner beyond exception_operator (school_admin) is accepted; ownership grants no roles.
  it('B9 owner eligibility beyond exception_operator: school_admin accepted, pickup_staff 422 (P2-059a); ownership grants no roles', async () => {
    const c0 = await caseRow(caseId);
    const pk = await call('POST', ownerUrl(caseId), U.adminA, { expectedVersion: ver, ownerUserId: U.pickupOnly, reason: 'pickup_staff is active staff' });
    expectCode(pk, 422, 'OWNER_NOT_ELIGIBLE', 'B9', 'owner = pickup_staff (P2-059a: not eligible)');
    assert.deepEqual(await caseRow(caseId), c0, 'refused assign changes nothing');
    const r = await call('POST', ownerUrl(caseId), U.adminA, { expectedVersion: ver, ownerUserId: U.adminB, reason: 'school_admin is eligible' });
    expectCode(r, 200, null, 'B9', 'owner = school_admin (eligible beyond exception_operator)');
    ver += 1;
    const same = await call('POST', ownerUrl(caseId), U.adminA, { expectedVersion: ver, ownerUserId: U.adminB, reason: 'reassign to current owner' });
    rec('B9-obs', 'reassign to the current owner (P2-048a open question 2; not encoded)', 'unspecified', { status: same.status, code: same.code, version: same.body?.exception?.version });
    if (same.status === 200) ver = Number(same.body.exception.version);
    // pickup_staff (cannot be owner any more) still cannot assign.
    expectCode(await call('POST', ownerUrl(caseId), U.pickupOnly, { expectedVersion: ver, ownerUserId: U.ownerA, reason: 'pickup tries to assign' }), 403, 'ROLE_DENIED', 'B9', 'pickup_staff cannot assign');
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
    // P2-131a7 handoff §14.6 item 1: settle the provisioned roster (ADR-014 R2) via product routes (classroom_staff
    // mark-absent on each `expected` row) so close reaches step 6 ACKNOWLEDGEMENT_INCOMPLETE / the 200 close.
    const rows = await h.db.all<{ id: string; version: number; state: string }>(`SELECT id, version, state FROM student_dismissal WHERE session_id = ? ORDER BY id`, [sessionId]);
    for (const row of rows) {
      if (row.state !== 'expected') continue;
      const m = await call('POST', `/v1/dismissals/${row.id}/mark-absent`, IDS.userOakTeacher, { expectedVersion: Number(row.version) });
      assert.equal(m.status, 200, `settle: ${JSON.stringify(m.body)}`);
    }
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

  // P2-085b CONTRACT CHANGE: P2-059a makes pickup_staff ineligible as owner (422 OWNER_NOT_ELIGIBLE), so a
  // "pickup_staff owner" can no longer exist. Kept intent: pickup_staff gains no review/propose/resolve role via the case.
  it('C5 pickup_staff cannot become owner (P2-059a) and gains no review/propose role -> 403 on approve and propose', async () => {
    const c0 = await caseRow(caseId);
    expectCode(await call('POST', ownerUrl(caseId), U.adminA, { expectedVersion: await v(), ownerUserId: U.pickupOnly, reason: 'C5 pickup owner' }), 422, 'OWNER_NOT_ELIGIBLE', 'C5', 'assign pickup_staff owner');
    assert.deepEqual(await caseRow(caseId), c0);
    const a = await approve(U.pickupOnly);
    rec('C5', 'pickup_staff approves', '403 (SELF_APPROVAL_FORBIDDEN or ROLE_DENIED)', { status: a.status, code: a.code });
    assert.equal(a.status, 403, JSON.stringify(a.body));
    assert.ok(['SELF_APPROVAL_FORBIDDEN', 'ROLE_DENIED'].includes(String(a.code)));
    expectCode(await call('POST', `/v1/exceptions/${caseId}/resolution-proposals`, U.pickupOnly, { expectedVersion: await v(), proposedResolution: 'disassociate_false_observation' }), 403, 'ROLE_DENIED', 'C5', 'pickup_staff owner proposes');
    expectCode(await call('POST', `/v1/exceptions/${caseId}/resolve`, U.pickupOnly, { expectedVersion: await v(), resolution: 'disassociate_false_observation', reason: 'owner resolve' }), 403, 'ROLE_DENIED', 'C5', 'pickup_staff owner resolves');
  });
});

// =====================================================================================================
// TASK-P2-057 extension (product commit f19e4a7). Existing assertions above are unchanged.
// Oracles:
//  - RG016 §P2-048e + OpenAPI listEligibleExceptionOwners ("a user on the list must not get 422
//    OWNER_NOT_ELIGIBLE, and a user the route would accept must be on the list").
//  - Security NEW-1 (evidence/handoffs/TASK-P2-054s-security-recheck.md) + OpenAPI createSecondaryApproval
//    separation code 403 SELF_APPROVAL_FORBIDDEN; P2-048d rule "owned at/after the current proposal".
//  - RG016 §P2-048g.2 + OpenAPI listDismissals: guardian and device_adapter -> 403 ROLE_DENIED.
//  - RG016 §P2-048g.4 + OpenAPI holdDismissal: custody keys -> 422 RESTRICTION_DETAIL_FORBIDDEN, nothing
//    changes; "The server's retain endpoint is to reject the same keys with the same code."
//  - RG016 §P2-050c + OpenAPI DismissalRow / DismissalListResponse / SessionSnapshot / x-sse-events.
//  - Retain staff: P2-050d / Coordinator ruling = hold's check, 422 RESPONSIBLE_STAFF_INVALID
//    (OpenAPI HoldDismissalRequest.responsibleStaffId wording; retain itself is not in OpenAPI).
// =====================================================================================================
const V = {
  deactUser: '33333333-3333-4333-8333-333333405701', // exception_operator membership active, app_user.deactivated_at set (P2-050e)
  deviceAdapter: '33333333-3333-4333-8333-333333405702', // device_adapter only
  classroomOnly: '33333333-3333-4333-8333-333333405703', // classroom_staff only (staff, eligible owner)
  xOwner: '33333333-3333-4333-8333-333333405704', // exception_operator: owner at proposal time, then reassigns away (NEW-1)
  yOwner: '33333333-3333-4333-8333-333333405705', // exception_operator: next owner
  preOwner: '33333333-3333-4333-8333-333333405706', // exception_operator: owner only BEFORE the proposal
  holdStaff: '33333333-3333-4333-8333-333333405707', // pickup_staff named responsible on hold/retain
  pineStaff: '33333333-3333-4333-8333-333333405708', // pickup_staff at Pine only
} as const;

describe('P2-057 setup', () => {
  it('insert P2-057 identities', async () => {
    await insertUser(V.deactUser, ['exception_operator']);
    await h.db.run(`UPDATE app_user SET deactivated_at = ? WHERE id = ?`, [new Date().toISOString(), V.deactUser]);
    await insertUser(V.deviceAdapter, ['device_adapter']);
    await insertUser(V.classroomOnly, ['classroom_staff']);
    for (const id of [V.xOwner, V.yOwner, V.preOwner]) await insertUser(id, ['exception_operator']);
    await insertUser(V.holdStaff, ['pickup_staff']);
    await insertUser(V.pineStaff, ['pickup_staff'], IDS.schoolPine);
  });
});

// ---------------------------------------------------------------- (a) eligible-owners parity
describe('P2-057 a: GET eligible-owners <-> POST owner parity (both directions)', { concurrency: 1 }, () => {
  let caseId = '';
  const v = async () => (await caseRow(caseId)).version;
  const eligUrl = () => `/v1/exceptions/${caseId}/eligible-owners`;
  before(async () => {
    const { sessionId } = await newSession('STANDARD');
    caseId = (await createCase(U.creator, { sessionId, type: 'stalled_vehicle' })).id;
  });

  it('a0 read is school_admin/exception_operator only; cross-school 404; writes nothing', async () => {
    const a0 = await count(h.db, `SELECT COUNT(*) AS c FROM audit_event`);
    const o0 = await count(h.db, `SELECT COUNT(*) AS c FROM outbox_event`);
    for (const [label, id] of [['rcc_operator', U.rccOnly], ['pickup_staff', U.pickupOnly], ['guardian', U.guardianOnly], ['userOakRcc', IDS.userOakRcc], ['device_adapter', V.deviceAdapter], ['classroom_staff', V.classroomOnly]] as const) {
      expectCode(await call('GET', eligUrl(), id), 403, 'ROLE_DENIED', 'a0', `eligible-owners as ${label}`);
    }
    expectCode(await call('GET', eligUrl(), U.pineAdmin, undefined, { schoolId: IDS.schoolPine }), 404, 'NOT_FOUND', 'a0', 'Pine school_admin on Oak case');
    expectCode(await call('GET', `/v1/exceptions/${randomUUID()}/eligible-owners`, U.adminA), 404, 'NOT_FOUND', 'a0', 'unknown case');
    const ok = await call('GET', eligUrl(), U.opAssign);
    expectCode(ok, 200, null, 'a0', 'exception_operator reads');
    assert.equal(await count(h.db, `SELECT COUNT(*) AS c FROM audit_event`), a0, 'no audit');
    assert.equal(await count(h.db, `SELECT COUNT(*) AS c FROM outbox_event`), o0, 'no outbox');
  });

  it('a1 every listed user is assignable (200), and the list matches the schema and the expected population', async () => {
    const r = await call('GET', eligUrl(), U.adminA);
    expectCode(r, 200, null, 'a1', 'GET eligible-owners');
    const err = schemaErrors('EligibleExceptionOwnersResponse', r.body);
    rec('a1', 'EligibleExceptionOwnersResponse schema', 'valid', err ?? 'valid');
    assert.equal(err, null, err ?? '');
    const listed: string[] = r.body.eligibleOwners.map((o: any) => o.userId);
    assert.equal(new Set(listed).size, listed.length, 'no duplicates');
    // P2-085b CONTRACT CHANGE: P2-059a narrowed eligibility (owner route AND eligible-owners, TASK-P2-059a.md) to
    // school_admin | exception_operator. rcc_operator / pickup_staff / classroom_staff-only users moved from mustList to
    // mustNot. The parity oracle (RG016 §P2-048e: listed <=> accepted) is unchanged.
    const mustList = [U.adminA, U.adminB, U.creator, U.opAssign, U.ownerA, U.ownerB, U.proposer, U.reviewer, V.xOwner, IDS.userOakAdmin];
    const mustNot = [U.guardianOnly, U.inactiveOp, U.pineOp, U.pineAdmin, U.noMembership, IDS.userOakGuardianAvery, V.deactUser, V.deviceAdapter, V.pineStaff,
      U.rccOnly, U.pickupOnly, V.classroomOnly, V.holdStaff, IDS.userOakRcc];
    rec('a1', 'population', 'all active Oak staff listed; guardian/deactivated(membership or app_user)/other-school/no-membership/device_adapter absent', {
      listedCount: listed.length, missing: mustList.filter((x) => !listed.includes(x)), wronglyListed: mustNot.filter((x) => listed.includes(x)),
    });
    for (const id of mustList) assert.ok(listed.includes(id), `expected ${id} listed`);
    for (const id of mustNot) assert.ok(!listed.includes(id), `expected ${id} NOT listed`);
    for (const o of r.body.eligibleOwners) {
      for (const k of Object.keys(o)) assert.ok(['userId', 'displayName', 'roles'].includes(k), `no extra field ${k}`);
      assert.ok(!o.roles.includes('guardian') && !o.roles.includes('device_adapter'));
    }
    // Direction 1: every listed user is accepted by the owner route.
    const results: Record<string, number | string> = {};
    let cur: string | null = (await caseRow(caseId)).owner;
    for (const id of listed) {
      if (id === cur) { results[id] = 'skipped (current owner; same-owner reassign is open question O3)'; continue; }
      const a = await call('POST', ownerUrl(caseId), U.adminA, { expectedVersion: await v(), ownerUserId: id, reason: 'P2-057 parity: listed user' });
      results[id] = a.status === 200 ? 200 : `${a.status} ${a.code}`;
      if (a.status === 200) cur = id;
    }
    const bad = Object.entries(results).filter(([, s]) => s !== 200 && !String(s).startsWith('skipped'));
    rec('a1', 'each listed user assigned through POST owner', 'all 200 (no listed user gets 422 OWNER_NOT_ELIGIBLE)', { results, failures: bad });
    assert.deepEqual(bad, []);
    assert.equal((await caseRow(caseId)).owner, cur);
  });

  it('a2 every non-listed candidate is refused 422 OWNER_NOT_ELIGIBLE, and anyone the route accepts is listed', async () => {
    const r = await call('GET', eligUrl(), U.opAssign);
    const listed: string[] = r.body.eligibleOwners.map((o: any) => o.userId);
    const users = (await h.db.all<any>(`SELECT id FROM app_user ORDER BY id`)).map((x) => String(x.id));
    const candidates = [...users, randomUUID()];
    const c0 = await caseRow(caseId);
    const out: Record<string, string> = {};
    const mismatch: string[] = [];
    for (const id of candidates) {
      const inList = listed.includes(id);
      if (inList) continue; // direction 1 covered in a1
      const a = await call('POST', ownerUrl(caseId), U.adminA, { expectedVersion: c0.version, ownerUserId: id, reason: 'P2-057 parity: not listed' });
      out[id] = `${a.status} ${a.code ?? ''}`.trim();
      if (!(a.status === 422 && a.code === 'OWNER_NOT_ELIGIBLE')) mismatch.push(id);
    }
    rec('a2', 'every app_user NOT on the list (+ unknown uuid) -> POST owner', '422 OWNER_NOT_ELIGIBLE for each; case unchanged', { tried: Object.keys(out).length, out, mismatch });
    assert.deepEqual(mismatch, []);
    assert.deepEqual(await caseRow(caseId), c0);
  });

  it('a3 list follows a membership change (deactivate) and the route agrees', async () => {
    const tmp = '33333333-3333-4333-8333-333333405709';
    // P2-085b FIXTURE: tmp must be eligible before deactivation (P2-059a: exception_operator), else the test is vacuous.
    await insertUser(tmp, ['exception_operator']);
    let l = (await call('GET', eligUrl(), U.adminA)).body.eligibleOwners.map((o: any) => o.userId);
    assert.ok(l.includes(tmp));
    // FIXTURE: deactivate the membership (memberships route has no deactivate verb in the contract).
    await h.db.run(`UPDATE membership SET deactivated_at = ? WHERE user_id = ?`, [new Date().toISOString(), tmp]);
    l = (await call('GET', eligUrl(), U.adminA)).body.eligibleOwners.map((o: any) => o.userId);
    const a = await call('POST', ownerUrl(caseId), U.adminA, { expectedVersion: await v(), ownerUserId: tmp, reason: 'deactivated now' });
    rec('a3', 'after membership deactivation', 'not listed AND 422 OWNER_NOT_ELIGIBLE', { listed: l.includes(tmp), status: a.status, code: a.code });
    assert.ok(!l.includes(tmp));
    expectCode(a, 422, 'OWNER_NOT_ELIGIBLE', 'a3', 'assign deactivated');
  });
});

// ---------------------------------------------------------------- (b) NEW-1 past-owner approval
describe('P2-057 b: past owner cannot approve (Security NEW-1)', { concurrency: 1 }, () => {
  let caseId = '';
  let proposalId = '';
  const v = async () => (await caseRow(caseId)).version;
  const assign = async (owner: string, actor: string) => {
    const r = await call('POST', ownerUrl(caseId), actor, { expectedVersion: await v(), ownerUserId: owner, reason: `P2-057 b owner -> ${owner.slice(-4)}` });
    expectCode(r, 200, null, 'b', `assign ${owner.slice(-4)} by ${actor.slice(-4)}`);
  };
  const approve = async (actor: string) => call('POST', `/v1/exceptions/${caseId}/secondary-approvals`, actor, { expectedVersion: await v(), proposalId });
  const approvals = () => count(h.db, `SELECT COUNT(*) AS c FROM exception_secondary_approval WHERE exception_id = ?`, [caseId]);

  before(async () => {
    const { sessionId } = await newSession('STANDARD');
    caseId = (await createCase(U.creator, { sessionId, type: 'staff_disagreement' })).id;
    await assign(V.preOwner, U.adminA); // pre-proposal-only owner
    await assign(V.xOwner, U.adminA); // owner at proposal time
    const p = await call('POST', `/v1/exceptions/${caseId}/resolution-proposals`, U.proposer, { expectedVersion: await v(), proposedResolution: 'disassociate_false_observation' });
    assert.equal(p.status, 201, JSON.stringify(p.body));
    proposalId = p.body.proposal.proposalId;
  });

  it('b1 Security repro: owner X self-reassigns to Y after the proposal, then X approves -> 403 SELF_APPROVAL_FORBIDDEN; nothing written', async () => {
    expectCode(await approve(V.xOwner), 403, 'SELF_APPROVAL_FORBIDDEN', 'b1', 'current owner X approves');
    await assign(V.yOwner, V.xOwner); // X (exception_operator) reassigns own case away
    const n0 = await approvals();
    const c0 = await caseRow(caseId);
    const a0 = await count(h.db, `SELECT COUNT(*) AS c FROM audit_event WHERE entity_id = ?`, [caseId]);
    const r = await approve(V.xOwner);
    expectCode(r, 403, 'SELF_APPROVAL_FORBIDDEN', 'b1', 'past owner X (owned at proposal time) approves after reassigning away');
    assert.equal(await approvals(), n0, 'no approval row');
    assert.deepEqual(await caseRow(caseId), c0, 'case unchanged');
    assert.equal(await count(h.db, `SELECT COUNT(*) AS c FROM audit_event WHERE entity_id = ?`, [caseId]), a0, 'no audit row for the refused approval');
    expectCode(await approve(V.yOwner), 403, 'SELF_APPROVAL_FORBIDDEN', 'b1', 'current owner Y approves');
  });

  it('b2 X handed ownership and got it back then away again: still refused; review read shows no valid approval', async () => {
    await assign(V.xOwner, U.adminA);
    await assign(V.yOwner, U.adminA);
    expectCode(await approve(V.xOwner), 403, 'SELF_APPROVAL_FORBIDDEN', 'b2', 'past owner X approves after round trip');
    const rv = await call('GET', `/v1/exceptions/${caseId}/secondary-review`, U.adminA);
    assert.equal(rv.status, 200);
    rec('b2', 'secondary-review after refusals', 'approvedForCurrentRevision false, authorizesResolution false', { approved: rv.body.approvedForCurrentRevision, authorizes: rv.body.authorizesResolution, approvals: rv.body.approvals?.length });
    assert.equal(rv.body.approvedForCurrentRevision, false);
    assert.equal(rv.body.authorizesResolution, false);
  });

  it('b3 approver becomes owner later and ownership moves away: approval no longer counts (reviewerStillEligible false)', async () => {
    expectCode(await approve(U.reviewer), 201, null, 'b3', 'independent reviewer approves');
    await assign(U.reviewer, U.adminA);
    await assign(V.yOwner, U.adminA);
    const rv = await call('GET', `/v1/exceptions/${caseId}/secondary-review`, U.adminA);
    const ap = rv.body.approvals.find((x: any) => x.reviewerUserId === U.reviewer && x.proposalId === proposalId);
    rec('b3', 'approval of a reviewer who owned the case after the proposal', 'reviewerStillEligible false; approvedForCurrentRevision false', { reviewerStillEligible: ap?.reviewerStillEligible, approved: rv.body.approvedForCurrentRevision });
    assert.equal(ap.reviewerStillEligible, false);
    assert.equal(rv.body.approvedForCurrentRevision, false);
  });

  it('b4 control (P2-048d rule): owner only BEFORE the current proposal may approve -> 201', async () => {
    const r = await approve(V.preOwner);
    rec('b4', 'pre-proposal-only owner approves', '201 (rule is "owned at/after the current proposal")', { status: r.status, code: r.code });
    assert.equal(r.status, 201, JSON.stringify(r.body));
  });
});

// ---------------------------------------------------------------- (c) GET /v1/dismissals live-read gate
describe('P2-057 c: GET /v1/dismissals gated to LIVE_SESSION_READ_ROLES', { concurrency: 1 }, () => {
  it('c1 guardian, device_adapter (and seeded guardian Avery) -> 403 ROLE_DENIED, no rows; staff -> 200', async () => {
    const { sessionId } = await newSession('STANDARD');
    await unqueuedVisit(sessionId, [IDS.studentAlice]);
    for (const [label, id] of [['guardian-only', U.guardianOnly], ['device_adapter', V.deviceAdapter], ['seeded guardian Avery', IDS.userOakGuardianAvery]] as const) {
      const r = await call('GET', `/v1/dismissals?sessionId=${sessionId}`, id);
      expectCode(r, 403, 'ROLE_DENIED', 'c1', `GET /v1/dismissals as ${label}`);
      assert.equal(r.body?.dismissals, undefined, 'no rows in a 403 body');
      // Same gate on snapshot + SSE (contract names one role set for all three).
      expectCode(await call('GET', `/v1/sessions/${sessionId}/snapshot`, id), 403, 'ROLE_DENIED', 'c1', `snapshot as ${label}`);
      expectCode(await call('GET', `/v1/sessions/${sessionId}/events?maxDurationMs=100`, id), 403, 'ROLE_DENIED', 'c1', `SSE as ${label}`);
    }
    for (const [label, id] of [['school_admin', U.adminA], ['rcc_operator', U.rccOnly], ['pickup_staff', U.pickupOnly], ['exception_operator', U.opAssign]] as const) {
      const r = await call('GET', `/v1/dismissals?sessionId=${sessionId}`, id);
      expectCode(r, 200, null, 'c1', `GET /v1/dismissals as ${label}`);
    }
    expectCode(await call('GET', `/v1/dismissals?sessionId=${sessionId}`, U.pineOp), 403, 'CROSS_SCHOOL_DENIED', 'c1', 'Pine-only operator with Oak header');
  });
});

// ---------------------------------------------------------------- helpers for d/e/f
async function sessionWithDismissals(students: string[]) {
  const { sessionId } = await newSession('STANDARD');
  await unqueuedVisit(sessionId, students);
  const ids: Record<string, string> = {};
  for (const s of students) {
    const d = await h.db.get<{ id: string }>(`SELECT id FROM student_dismissal WHERE session_id = ? AND student_id = ?`, [sessionId, s]);
    ids[s] = String(d!.id);
  }
  return { sessionId, ids };
}
async function dismissalFull(id: string) {
  return norm([await h.db.get(`SELECT state, version, held_responsible_staff_id, hold_disposition, hold_reason, retain_safe_disposition, retain_responsible_staff_id FROM student_dismissal WHERE id = ?`, [id])])[0];
}
const CUSTODY_KEYS = ['restrictionDetail', 'custodyNarrative', 'custodyText', 'custodyDetail', 'narrative'] as const;

// ---------------------------------------------------------------- (d) custody keys on hold/retain
describe('P2-057 d: hold/retain with custody-text keys -> 422 RESTRICTION_DETAIL_FORBIDDEN, nothing changes', { concurrency: 1 }, () => {
  it('d1 hold: each of the five keys refused; row, audit, outbox, idempotency unchanged', async () => {
    const { ids } = await sessionWithDismissals([IDS.studentBob]);
    const id = ids[IDS.studentBob];
    const d0 = await dismissalFull(id);
    const s0 = await snapshotA();
    for (const k of CUSTODY_KEYS) {
      const r = await call('POST', `/v1/dismissals/${id}/hold`, U.pickupOnly, { expectedVersion: Number(d0.version), reason: 'P2-057 d hold', [k]: 'synthetic custody text' });
      expectCode(r, 422, 'RESTRICTION_DETAIL_FORBIDDEN', 'd1', `hold with ${k}`);
    }
    assertUnchanged('d1', 'hold custody-key rejections', s0, await snapshotA());
    assert.deepEqual(await dismissalFull(id), d0);
    const ok = await call('POST', `/v1/dismissals/${id}/hold`, U.pickupOnly, { expectedVersion: Number(d0.version), reason: 'P2-057 d hold control' });
    expectCode(ok, 200, null, 'd1', 'hold control without custody keys');
  });

  it('d2 retain: each of the five keys refused; nothing changes', async () => {
    const { ids } = await sessionWithDismissals([IDS.studentRiley]);
    const id = ids[IDS.studentRiley];
    const d0 = await dismissalFull(id);
    const s0 = await snapshotA();
    for (const k of CUSTODY_KEYS) {
      const r = await call('POST', `/v1/dismissals/${id}/retain`, U.pickupOnly, {
        expectedVersion: Number(d0.version), reason: 'P2-057 d retain', responsibleStaffId: V.holdStaff, safeDisposition: 'office_supervision', [k]: 'synthetic custody text',
      });
      expectCode(r, 422, 'RESTRICTION_DETAIL_FORBIDDEN', 'd2', `retain with ${k}`);
    }
    assertUnchanged('d2', 'retain custody-key rejections', s0, await snapshotA());
    assert.deepEqual(await dismissalFull(id), d0);
  });
});

// ---------------------------------------------------------------- (e) hold/retain detail on list, snapshot, SSE
function parseSse(body: string): Array<{ event: string; data: any }> {
  const out: Array<{ event: string; data: any }> = [];
  for (const block of body.split('\n\n').map((b) => b.trim()).filter(Boolean)) {
    let event = 'message';
    const data: string[] = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data.push(line.slice(5).trim());
    }
    if (data.length) out.push({ event, data: JSON.parse(data.join('\n')) });
  }
  return out;
}
/** Real SSE subscription over HTTP: opens the stream, runs `during` while subscribed, returns all events. */
async function sseDuring(sessionId: string, actor: string, durationMs: number, during: () => Promise<void>) {
  const res = await fetch(`${h.baseUrl}/v1/sessions/${sessionId}/events?pollMs=100&heartbeatMs=500&maxDurationMs=${durationMs}`, {
    headers: { authorization: `Bearer ${mintSyntheticToken(actor)}`, 'x-school-id': IDS.schoolOak, accept: 'text/event-stream' },
  });
  assert.equal(res.status, 200);
  assert.match(String(res.headers.get('content-type')), /text\/event-stream/);
  const textP = res.text();
  await new Promise((r) => setTimeout(r, 400));
  await during();
  return parseSse(await textP);
}

describe('P2-057 e: hold/retain detail on GET /dismissals, snapshot and live SSE (DismissalRow)', { concurrency: 1 }, () => {
  it('e1 held + retained rows carry the action detail on all three surfaces; SSE event observed live; other rows carry none', async () => {
    const { sessionId, ids } = await sessionWithDismissals([IDS.studentAlice, IDS.studentBob, IDS.studentRiley]);
    const heldId = ids[IDS.studentAlice];
    const retId = ids[IDS.studentBob];
    const plainId = ids[IDS.studentRiley];
    const holdReason = 'P2-057 e waiting for sibling (operational)';
    const retReason = 'P2-057 e not collected; office supervision';
    let holdResp: ApiResult | null = null;
    let retResp: ApiResult | null = null;
    const events = await sseDuring(sessionId, U.rccOnly, 3000, async () => {
      const d1 = await dismissalFull(heldId);
      holdResp = await call('POST', `/v1/dismissals/${heldId}/hold`, U.pickupOnly, { expectedVersion: Number(d1.version), reason: holdReason, responsibleStaffId: V.holdStaff });
      const d2 = await dismissalFull(retId);
      retResp = await call('POST', `/v1/dismissals/${retId}/retain`, U.pickupOnly, { expectedVersion: Number(d2.version), reason: retReason, responsibleStaffId: V.holdStaff, safeDisposition: 'office_supervision' });
    });
    expectCode(holdResp!, 200, null, 'e1', 'hold with reason + staff');
    expectCode(retResp!, 200, null, 'e1', 'retain with reason + staff + safeDisposition');
    assert.equal(schemaErrors('HoldDismissalResponse', holdResp!.body), null);
    const expHeld = { disposition: 'held', reason: holdReason, responsibleStaffId: V.holdStaff };
    const expRet = { disposition: 'retained', reason: retReason, responsibleStaffId: V.holdStaff, safeDisposition: 'office_supervision' };
    const pickRow = (rows: any[], id: string) => rows.find((r) => r.dismissalId === id);
    const detail = (row: any) => Object.fromEntries(['disposition', 'reason', 'responsibleStaffId', 'safeDisposition'].filter((k) => k in row).map((k) => [k, row[k]]));
    const check = (surface: string, rows: any[]) => {
      const held = pickRow(rows, heldId);
      const ret = pickRow(rows, retId);
      const plain = pickRow(rows, plainId);
      for (const [n, row] of [['held', held], ['retained', ret], ['plain', plain]] as const) {
        const e = schemaErrors('DismissalRow', row);
        assert.equal(e, null, `${surface} ${n} row: ${e}`);
      }
      const hd = detail(held);
      const rd = detail(ret);
      rec('e1', `${surface} detail`, 'held {disposition held, reason, staff, safeDisposition absent|null}; retained {all four}; plain none', { held: { state: held.state, ...hd }, retained: { state: ret.state, ...rd }, plain: detail(plain) });
      assert.equal(held.state, 'held');
      assert.equal(held.disposition, expHeld.disposition);
      assert.equal(held.reason, expHeld.reason);
      assert.equal(held.responsibleStaffId, expHeld.responsibleStaffId);
      assert.ok(held.safeDisposition === undefined || held.safeDisposition === null);
      assert.equal(ret.state, 'dismissed_other_method');
      assert.deepEqual(rd, expRet);
      assert.deepEqual(detail(plain), {});
      return { held, ret, plain };
    };
    const list = await call('GET', `/v1/dismissals?sessionId=${sessionId}`, U.rccOnly);
    expectCode(list, 200, null, 'e1', 'GET /v1/dismissals');
    assert.equal(schemaErrors('DismissalListResponse', list.body), null);
    const L = check('list', list.body.dismissals);
    const snap = await call('GET', `/v1/sessions/${sessionId}/snapshot`, U.rccOnly);
    expectCode(snap, 200, null, 'e1', 'GET snapshot');
    assert.equal(schemaErrors('SessionSnapshot', snap.body), null);
    const S = check('snapshot', snap.body.dismissals);
    // SSE: hello once, snapshots validate; the stream delivered a snapshot BEFORE the actions without
    // detail, and a later one WITH it (observed live while subscribed).
    const hello = events.filter((e) => e.event === 'hello');
    const snaps = events.filter((e) => e.event === 'snapshot');
    assert.equal(hello.length, 1);
    assert.equal(schemaErrors('SessionEventsHello', hello[0].data), null);
    for (const s of snaps) assert.equal(schemaErrors('SessionSnapshot', s.data), null);
    const first = pickRow(snaps[0].data.dismissals, heldId);
    const last = snaps[snaps.length - 1].data;
    rec('e1', 'SSE stream', 'hello x1; first snapshot pre-action (no detail); a later snapshot carries the detail', {
      events: events.map((e) => e.event), firstHeldState: first.state, firstHasDetail: 'disposition' in first, snapshots: snaps.length,
    });
    assert.ok(!('disposition' in first), 'first SSE snapshot was before the hold');
    assert.ok(snaps.length >= 2, 'a later snapshot was pushed after the actions');
    const E = check('sse', last.dismissals);
    assert.deepEqual(S.held, L.held);
    assert.deepEqual(E.held, L.held);
    assert.deepEqual(S.ret, L.ret);
    assert.deepEqual(E.ret, L.ret);
    // Backend persisted the same values (read-only check).
    const db1 = await dismissalFull(heldId);
    assert.equal(db1.hold_reason, holdReason);
    assert.equal(db1.held_responsible_staff_id, V.holdStaff);
  });

  it('e2 classroom-scoped read (classroom_staff) still sees detail only for rows in scope; no extra fields', async () => {
    // Informational: classroom scoping is unchanged by P2-050c. Recorded, assert only the shape.
    const { sessionId } = await sessionWithDismissals([IDS.studentRiley]);
    const r = await call('GET', `/v1/dismissals?sessionId=${sessionId}`, V.classroomOnly);
    rec('e2-obs', 'classroom_staff (no assignment) GET /v1/dismissals', '200 empty or 400 CLASSROOM_REQUIRED (scope none => empty list per contract)', { status: r.status, code: r.code, n: r.body?.dismissals?.length });
    if (r.status === 200) assert.equal(schemaErrors('DismissalListResponse', r.body), null);
  });
});

// ---------------------------------------------------------------- (f) retain / hold with invalid staff
describe('P2-057 f: retain (and hold) with invalid responsible staff -> 422 RESPONSIBLE_STAFF_INVALID, nothing changes', { concurrency: 1 }, () => {
  it('f1 retain: unknown, guardian, deactivated membership, deactivated app_user, other-school, no-membership, device_adapter', async () => {
    const { ids } = await sessionWithDismissals([IDS.studentAlice, IDS.studentBob]);
    const rid = ids[IDS.studentAlice];
    const hid = ids[IDS.studentBob];
    const r0 = await dismissalFull(rid);
    const h0 = await dismissalFull(hid);
    const s0 = await snapshotA();
    const bad = [
      ['unknown uuid', randomUUID()], ['guardian-only', U.guardianOnly], ['deactivated membership', U.inactiveOp],
      ['Pine-only staff', V.pineStaff], ['no membership', U.noMembership], ['device_adapter', V.deviceAdapter],
    ] as const;
    for (const [label, staff] of bad) {
      const r = await call('POST', `/v1/dismissals/${rid}/retain`, U.pickupOnly, { expectedVersion: Number(r0.version), reason: 'P2-057 f retain', responsibleStaffId: staff, safeDisposition: 'office_supervision' });
      expectCode(r, 422, 'RESPONSIBLE_STAFF_INVALID', 'f1', `retain staff = ${label}`);
      const hr = await call('POST', `/v1/dismissals/${hid}/hold`, U.pickupOnly, { expectedVersion: Number(h0.version), reason: 'P2-057 f hold', responsibleStaffId: staff });
      expectCode(hr, 422, 'RESPONSIBLE_STAFF_INVALID', 'f1', `hold staff = ${label} (parity)`);
    }
    assertUnchanged('f1', 'invalid-staff rejections', s0, await snapshotA());
    assert.deepEqual(await dismissalFull(rid), r0);
    assert.deepEqual(await dismissalFull(hid), h0);
    const ok = await call('POST', `/v1/dismissals/${rid}/retain`, U.pickupOnly, { expectedVersion: Number(r0.version), reason: 'P2-057 f control', responsibleStaffId: V.classroomOnly, safeDisposition: 'office_supervision' });
    expectCode(ok, 200, null, 'f1', 'retain control with active classroom_staff');
  });

  it('f2 observation: responsible staff whose app_user is deactivated (membership still active)', async () => {
    // Not asserted: the contract says "active staff membership at X-School-Id" (hold) and P2-050e tightened
    // only owner-at-create and secondary reviewer to app_user.deactivated_at. Recorded for RG Architect.
    const { ids } = await sessionWithDismissals([IDS.studentAlice, IDS.studentBob]);
    const r0 = await dismissalFull(ids[IDS.studentAlice]);
    const h0 = await dismissalFull(ids[IDS.studentBob]);
    const r = await call('POST', `/v1/dismissals/${ids[IDS.studentAlice]}/retain`, U.pickupOnly, { expectedVersion: Number(r0.version), reason: 'P2-057 f2', responsibleStaffId: V.deactUser, safeDisposition: 'office_supervision' });
    const hr = await call('POST', `/v1/dismissals/${ids[IDS.studentBob]}/hold`, U.pickupOnly, { expectedVersion: Number(h0.version), reason: 'P2-057 f2', responsibleStaffId: V.deactUser });
    const own = await call('GET', `/v1/me`, V.deactUser);
    rec('f2-obs', 'retain/hold naming a deactivated app_user (active membership)', 'unspecified (contract keys on membership); P2-050e excludes such users as owner/reviewer', {
      retain: { status: r.status, code: r.code }, hold: { status: hr.status, code: hr.code }, meStatus: own.status, meCode: own.code,
    });
  });
});
