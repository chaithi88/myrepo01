/**
 * TASK-P2-098 live — PRD-006.4 scoping of the staging data a display would consume.
 *
 * HONEST SCOPE: there is no display app, no display_account role and no display endpoint.
 * This proves the SERVER data source a display would read (session snapshot / SSE / lists)
 * is scoped to one school + session, carries freshness, and has no forbidden PII keys, and that
 * no display credential exists. Staff credentials are used as stand-ins and labelled as such.
 *
 * Throwaway cloud-api on a temp port with a fresh isolated DB only. Signed synthetic JWTs only.
 */
import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mintSyntheticToken } from '../../../services/cloud-api/src/auth/syntheticToken';
import { resolveDisplayLiveBase } from './liveGuard';
import {
  classifyFreshness,
  collectScopeViolations,
  findForbiddenDisplayKeys,
  parseSse,
  probeConnection,
  rowKeys,
  studentIdsIn,
} from './scope';

const BASE = resolveDisplayLiveBase(process.env.DISPLAY_LIVE_API_BASE_URL);

// services/cloud-api/src/db/ids.ts (synthetic fixtures)
const OAK = '22222222-2222-4222-8222-222222222201';
const PINE = '22222222-2222-4222-8222-222222222202';
const OAK_RCC = '33333333-3333-4333-8333-333333333301';
const OAK_TEACHER = '33333333-3333-4333-8333-333333333302';
const PINE_RCC = '33333333-3333-4333-8333-333333333303';
const OAK_GUARDIAN_AVERY = '33333333-3333-4333-8333-333333333306';
const ALICE = '44444444-4444-4444-8444-444444444401';
const BOB = '44444444-4444-4444-8444-444444444402';
const CAROL = '44444444-4444-4444-8444-444444444403';
const VEHICLE_OAK = '66666666-6666-4666-8666-666666666601';
const VEHICLE_PINE = '66666666-6666-4666-8666-666666666602';
/** Not seeded: stands for "a display account" — none exists on the server. */
const UNSEEDED_DISPLAY_SUBJECT = '33333333-3333-4333-8333-3333333333d1';

const log: Array<Record<string, unknown>> = [];

async function call(actor: string, school: string, method: string, path: string, body?: unknown, extra: Record<string, string> = {}) {
  const headers: Record<string, string> = {
    authorization: `Bearer ${mintSyntheticToken(actor)}`,
    'x-school-id': school,
    accept: 'application/json',
    ...extra,
  };
  if (body !== undefined) {
    headers['content-type'] = 'application/json';
    headers['idempotency-key'] = `p2098-${randomUUID()}`;
  }
  const res = await fetch(`${BASE}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, json, headers: res.headers };
}

async function ok(actor: string, school: string, method: string, path: string, body?: unknown) {
  const r = await call(actor, school, method, path, body);
  assert.ok(r.status < 300, `${method} ${path} → ${r.status} ${JSON.stringify(r.json)}`);
  return r.json;
}

/** Fixture: started Standard session with one visit/batch and one staged student. */
async function stagedSession(actor: string, school: string, date: string, vehicleId: string, studentId: string) {
  const s = await ok(actor, school, 'POST', '/v1/sessions', { schoolId: school, schoolDate: date, mode: 'STANDARD', policyRevision: 1 });
  await ok(actor, school, 'POST', `/v1/sessions/${s.sessionId}/start`, { expectedVersion: s.version });
  const v = await ok(actor, school, 'POST', '/v1/visits', {
    sessionId: s.sessionId,
    laneId: 'lane-p2098',
    vehicleId,
    studentIds: [studentId],
    queueImmediately: true,
  });
  const b = await ok(actor, school, 'POST', '/v1/batches', { sessionId: s.sessionId, laneId: 'lane-p2098', visitIds: [v.visitId] });
  const l = await ok(actor, school, 'POST', `/v1/batches/${b.batchId}/lock`, { expectedVersion: b.version, physicalOrderConfirmed: true });
  const st = await ok(actor, school, 'POST', `/v1/batches/${b.batchId}/stage`, { expectedVersion: l.version, studentIds: [studentId] });
  assert.equal(st.dismissals[0].state, 'staging_requested');
  return s.sessionId as string;
}

let A = '';
let B = '';
let P = '';

before(async () => {
  const h = await fetch(`${BASE}/health`).then((r) => r.json()).catch((e) => assert.fail(`API unreachable at ${BASE}: ${e}`));
  assert.equal(h.ok, true);
  A = await stagedSession(OAK_RCC, OAK, '2026-11-02', VEHICLE_OAK, ALICE);
  B = await stagedSession(OAK_RCC, OAK, '2026-11-03', VEHICLE_OAK, BOB);
  P = await stagedSession(PINE_RCC, PINE, '2026-11-02', VEHICLE_PINE, CAROL);
  log.push({ step: 'fixtures', oakSessionA: A, oakSessionB: B, pineSession: P, staged: { A: 'Alice', B: 'Bob', P: 'Carol' } });
});

describe('P2-098 live — staging data scoped to school + session', () => {
  it('Oak session A snapshot holds only A (Alice); nothing from Oak B (Bob) or Pine (Carol)', async () => {
    const snap = await ok(OAK_RCC, OAK, 'GET', `/v1/sessions/${A}/snapshot`);
    assert.deepEqual(collectScopeViolations(snap, { schoolId: OAK, sessionId: A }), []);
    const ids = studentIdsIn(snap);
    assert.ok(ids.has(ALICE));
    assert.equal(ids.has(BOB), false);
    assert.equal(ids.has(CAROL), false);
    const staged = snap.dismissals.filter((d: any) => d.state === 'staging_requested').map((d: any) => d.studentId);
    assert.deepEqual(staged, [ALICE]);
    assert.doesNotMatch(JSON.stringify(snap), new RegExp(`${B}|${P}|${PINE}`));
    log.push({ step: 'snapshot A (Oak RCC stand-in)', students: [...ids], violations: 0 });
  });

  it('Oak session B snapshot holds only B (Bob)', async () => {
    const snap = await ok(OAK_RCC, OAK, 'GET', `/v1/sessions/${B}/snapshot`);
    assert.deepEqual(collectScopeViolations(snap, { schoolId: OAK, sessionId: B }), []);
    assert.deepEqual([...studentIdsIn(snap)], [BOB]);
    log.push({ step: 'snapshot B', students: [...studentIdsIn(snap)] });
  });

  it('list endpoints (/v1/dismissals, /v1/visits) for A are scoped to A', async () => {
    const d = await ok(OAK_RCC, OAK, 'GET', `/v1/dismissals?sessionId=${A}`);
    const v = await ok(OAK_RCC, OAK, 'GET', `/v1/visits?sessionId=${A}`);
    const payload = { session: { sessionId: A, schoolId: OAK }, dismissals: d.dismissals, visits: v.visits };
    assert.deepEqual(collectScopeViolations(payload, { schoolId: OAK, sessionId: A }), []);
    assert.deepEqual([...studentIdsIn(payload)], [ALICE]);
  });

  it('Pine cannot read Oak A: own-school header → 404, Oak header → 403 CROSS_SCHOOL_DENIED', async () => {
    const r1 = await call(PINE_RCC, PINE, 'GET', `/v1/sessions/${A}/snapshot`);
    assert.equal(r1.status, 404, JSON.stringify(r1.json));
    assert.doesNotMatch(JSON.stringify(r1.json), new RegExp(ALICE));
    const r2 = await call(PINE_RCC, OAK, 'GET', `/v1/sessions/${A}/snapshot`);
    assert.equal(r2.status, 403);
    assert.equal(r2.json.code, 'CROSS_SCHOOL_DENIED');
    const r3 = await call(OAK_RCC, OAK, 'GET', `/v1/sessions/${P}/snapshot`);
    assert.equal(r3.status, 404, 'Oak cannot read Pine session');
    const own = await ok(PINE_RCC, PINE, 'GET', `/v1/sessions/${P}/snapshot`);
    assert.deepEqual(collectScopeViolations(own, { schoolId: PINE, sessionId: P }), []);
    assert.deepEqual([...studentIdsIn(own)], [CAROL]);
    log.push({ step: 'cross-school', pineOnOakA: [r1.status, r1.json?.code], pineWithOakHeader: [r2.status, r2.json?.code], oakOnPine: [r3.status, r3.json?.code] });
  });

  it('SSE /events for A: hello + snapshot scoped to A + ping heartbeat', async () => {
    const res = await fetch(`${BASE}/v1/sessions/${A}/events?heartbeatMs=200&pollMs=100&maxDurationMs=900`, {
      headers: { authorization: `Bearer ${mintSyntheticToken(OAK_RCC)}`, 'x-school-id': OAK, accept: 'text/event-stream' },
    });
    assert.equal(res.status, 200);
    const events = parseSse(await res.text());
    const names = new Set(events.map((e) => e.event));
    assert.ok(names.has('snapshot'), [...names].join(','));
    assert.ok(names.has('ping'), `heartbeat present: ${[...names].join(',')}`);
    for (const e of events.filter((x) => x.event === 'snapshot')) {
      assert.deepEqual(collectScopeViolations(e.data, { schoolId: OAK, sessionId: A }), []);
      assert.equal(studentIdsIn(e.data).has(BOB) || studentIdsIn(e.data).has(CAROL), false);
    }
    log.push({ step: 'SSE A', events: events.map((e) => e.event) });
  });

  it('freshness contract present (stale detection basis); ETag 304 when unchanged', async () => {
    const r = await call(OAK_RCC, OAK, 'GET', `/v1/sessions/${A}/snapshot`);
    const snap = r.json;
    assert.equal(typeof snap.generatedAt, 'string');
    assert.equal(typeof snap.serverTime, 'string');
    assert.equal(typeof snap.recommendedStaleAfterMs, 'number');
    const gen = Date.parse(snap.generatedAt);
    assert.equal(classifyFreshness(snap, gen + 1), 'fresh');
    assert.equal(classifyFreshness(snap, gen + snap.recommendedStaleAfterMs + 1), 'stale');
    assert.equal(r.headers.get('cache-control'), 'no-store');
    const etag = r.headers.get('etag');
    assert.ok(etag);
    const again = await call(OAK_RCC, OAK, 'GET', `/v1/sessions/${A}/snapshot`, undefined, { 'if-none-match': etag! });
    assert.equal(again.status, 304);
    log.push({ step: 'freshness', recommendedStaleAfterMs: snap.recommendedStaleAfterMs, cacheControl: 'no-store', etag304: true });
  });

  it('disconnected: an unreachable API classifies as disconnected (never fresh)', async () => {
    assert.equal(await probeConnection(() => fetch('http://127.0.0.1:1/health')), 'disconnected');
    assert.equal(await probeConnection(() => fetch(`${BASE}/health`)), 'connected');
  });

  it('no forbidden PII keys in snapshot A; record what a display would over-receive', async () => {
    const snap = await ok(OAK_RCC, OAK, 'GET', `/v1/sessions/${A}/snapshot`);
    assert.deepEqual(findForbiddenDisplayKeys(snap), []);
    log.push({
      step: 'fields (snapshot A)',
      topLevel: Object.keys(snap).sort(),
      dismissalKeys: rowKeys(snap.dismissals),
      visitKeys: rowKeys(snap.visits),
      batchKeys: rowKeys(snap.batches),
      classroomAssignmentKeys: rowKeys(snap.classroomAssignments),
    });
  });

  it('classroom-scoped read (Oak classroom_staff stand-in) stays within A', async () => {
    const r = await call(OAK_TEACHER, OAK, 'GET', `/v1/sessions/${A}/snapshot`);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual(collectScopeViolations(r.json, { schoolId: OAK, sessionId: A }), []);
    const ids = studentIdsIn(r.json);
    assert.equal(ids.has(BOB) || ids.has(CAROL), false);
    log.push({ step: 'teacher snapshot A', classroomScope: r.json.classroomScope, students: [...ids] });
  });

  it('no display credential exists: unseeded signed subject, guardian and raw id are all refused', async () => {
    const unseeded = await call(UNSEEDED_DISPLAY_SUBJECT, OAK, 'GET', `/v1/sessions/${A}/snapshot`);
    assert.ok([401, 403].includes(unseeded.status), `${unseeded.status} ${JSON.stringify(unseeded.json)}`);
    const guardian = await call(OAK_GUARDIAN_AVERY, OAK, 'GET', `/v1/sessions/${A}/snapshot`);
    assert.equal(guardian.status, 403);
    assert.equal(guardian.json.code, 'ROLE_DENIED');
    const raw = await fetch(`${BASE}/v1/sessions/${A}/snapshot`, { headers: { authorization: `Bearer ${OAK_RCC}`, 'x-school-id': OAK } });
    assert.equal(raw.status, 401);
    log.push({
      step: 'display credential',
      unseededSignedSubject: [unseeded.status, unseeded.json?.code],
      guardian: [guardian.status, guardian.json.code],
      rawUserIdBearer: [raw.status, (await raw.json()).code],
    });
  });

  it('prints the run log', () => {
    console.log(`P2098_LIVE_LOG ${JSON.stringify(log)}`);
  });
});
