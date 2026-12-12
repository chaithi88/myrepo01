/**
 * TASK-P2-131t — LIVE direct-API tests for classroom dispositions (P2-131a contract §2.1/§2.2/§3;
 * ADR-014). Needs Backend P2-131b routes + roster provisioning at session start (R2).
 *
 * P2-131t2: runs against Backend P2-131b/c (1902b424). Plan-dependent cases use the SEEDED
 * Enhanced session (school date = SEED_SCHOOL_DATE, the date the synthetic plans exist on):
 * Alice no plan, Bob bus, Riley walker, Jordan car. Sessions started by the tests get later
 * school dates, which have no plan (so bus/walker there is METHOD_MISMATCH by design).
 *
 * Run only against a throwaway cloud-api on a temp port with an isolated, freshly seeded TCP
 * Postgres DB (NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:<port>). Fails loudly when the base is
 * unset / a demo port / unreachable (P2-085u/v) — never skips.
 *
 * Every refusal is followed by a read-back: the row's state and version are unchanged
 * (nothing recorded). Fixtures go through product APIs only (no SQL).
 */
import { before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { SYNTHETIC_IDS } from '../src/lib/actors';
import {
  ApiClientError,
  dismissOtherMethod,
  getApiBaseUrl,
  holdDismissal,
  listDismissals,
  listSessions,
  markDismissalAbsent,
  type ActorAuth,
} from '../src/lib/api';
import { dispositionErrorMessage, dispositionOutcomeFromResponse } from '../src/lib/classroomDisposition';
import { newIdempotencyKey } from '../src/lib/idempotency';
import { mintDemoToken } from '../src/lib/mintDemoToken';
import { assertApiReachable } from '../src/lib/apiTargetGuard';
import type { DismissalDto } from '../src/lib/types';
import { resolveLiveApiBase } from './liveTestGuard';
import { nextUnusedSchoolDate } from './liveSchoolDate';

const BASE = resolveLiveApiBase(process.env.NEXT_PUBLIC_API_BASE_URL);
assert.equal(getApiBaseUrl(), BASE, 'api client must use the guarded base');

const OAK: string = SYNTHETIC_IDS.schoolOak;
const PINE: string = SYNTHETIC_IDS.schoolPine;
const USER_OAK_ADMIN = '33333333-3333-4333-8333-333333333304';
const tokens = new Map<string, string>();
async function auth(actorId: string, schoolId = OAK): Promise<ActorAuth> {
  if (!tokens.has(actorId)) tokens.set(actorId, await mintDemoToken(actorId));
  return { actorId, schoolId, accessToken: tokens.get(actorId)! };
}

async function raw(method: string, path: string, a: ActorAuth, body?: unknown, idem = newIdempotencyKey('it131')) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${a.accessToken}`,
      'x-school-id': a.schoolId,
      'content-type': 'application/json',
      'idempotency-key': idem,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
async function ok(method: string, path: string, a: ActorAuth, body?: unknown) {
  const r = await raw(method, path, a, body);
  assert.ok(r.status < 300, `${method} ${path} → ${r.status} ${JSON.stringify(r.body)}`);
  return r.body;
}

const log: Array<Record<string, unknown>> = [];
async function refused(p: Promise<unknown>, status: number, codes: string[], step: string): Promise<ApiClientError> {
  try {
    await p;
  } catch (e) {
    assert.ok(e instanceof ApiClientError, String(e));
    assert.equal(e.status, status, `${step}: ${e.status} ${e.code} ${e.message}`);
    assert.ok(codes.includes(e.code), `${step}: got ${e.code}, want one of ${codes.join('|')}`);
    const ui = dispositionErrorMessage(e);
    assert.match(ui, /^Not recorded/);
    log.push({ step, status: e.status, code: e.code, ui });
    return e;
  }
  assert.fail(`${step}: expected ${status} ${codes.join('|')}, got success`);
}

let teacher: ActorAuth;
let rcc: ActorAuth;
let admin: ActorAuth;

async function startSession(label: string): Promise<{ sessionId: string; version: number }> {
  const s = await ok('POST', '/v1/sessions', rcc, {
    schoolId: OAK,
    schoolDate: await nextUnusedSchoolDate(rcc),
    mode: 'STANDARD',
    policyRevision: 1,
  });
  await ok('POST', `/v1/sessions/${s.sessionId}/start`, rcc, { expectedVersion: s.version });
  void label;
  return { sessionId: s.sessionId, version: s.version };
}

async function rows(sessionId: string): Promise<DismissalDto[]> {
  return (await listDismissals(teacher, sessionId, undefined, 'room-101')).dismissals;
}
async function rowFor(sessionId: string, studentId: string): Promise<DismissalDto> {
  const r = (await rows(sessionId)).find((d) => d.studentId === studentId);
  assert.ok(r, `no dismissal row for ${studentId} in ${sessionId} — roster provisioning at start (P2-131a R2) missing?`);
  return r!;
}
async function unchanged(sessionId: string, before: DismissalDto, step: string) {
  const after = await rowFor(sessionId, before.studentId);
  assert.equal(after.state, before.state, `${step}: state changed`);
  assert.equal(after.version, before.version, `${step}: version changed`);
  assert.equal(after.otherMethod ?? null, before.otherMethod ?? null, `${step}: otherMethod changed`);
}

before(async () => {
  await assertApiReachable(BASE);
  teacher = await auth(SYNTHETIC_IDS.userOakTeacher);
  rcc = await auth(SYNTHETIC_IDS.userOakRcc);
  admin = await auth(USER_OAK_ADMIN);
});

describe('P2-131t live: classroom dispositions (requires Backend P2-131b)', () => {
  let S = '';

  it('fixture: start a fresh Standard session → roster provisioned expected rows for room-101', async () => {
    S = (await startSession('main')).sessionId;
    const r = await rows(S);
    for (const id of [SYNTHETIC_IDS.studentAlice, SYNTHETIC_IDS.studentBob, SYNTHETIC_IDS.studentRiley]) {
      const d = r.find((x) => x.studentId === id);
      assert.ok(d, `roster row missing for ${id} (P2-131a R2)`);
      assert.equal(d!.state, 'expected');
      assert.equal(d!.visitId, null);
    }
  });

  it('wrong role: rcc_operator → 403 ROLE_DENIED; school_admin without reasonCode → 422 VALIDATION (Q1/Q-A12: admin may record, reasonCode required); nothing recorded', async () => {
    const d = await rowFor(S, SYNTHETIC_IDS.studentBob);
    await refused(markDismissalAbsent(rcc, d, newIdempotencyKey('it131-rcc')), 403, ['ROLE_DENIED'], 'rcc mark-absent');
    // P2-131a4: school_admin is no longer role-denied (RCC-side recording, approved Q1); without the required reasonCode it is refused 422.
    await refused(dismissOtherMethod(admin, d, 'bus', newIdempotencyKey('it131-adm')), 422, ['VALIDATION'], 'admin bus without reasonCode');
    await unchanged(S, d, 'wrong role');
  });

  it('cross-school: X-School-Id Pine → 403 CROSS_SCHOOL_DENIED; nothing recorded', async () => {
    const d = await rowFor(S, SYNTHETIC_IDS.studentBob);
    const pineHeader = { ...teacher, schoolId: PINE };
    await refused(markDismissalAbsent(pineHeader, d, newIdempotencyKey('it131-xs')), 403, ['CROSS_SCHOOL_DENIED'], 'cross-school');
    await unchanged(S, d, 'cross-school');
  });

  it('other school record: Oak teacher on a Pine dismissal → 404 DISMISSAL_NOT_FOUND', async () => {
    const pine = await auth(SYNTHETIC_IDS.userPineRcc, PINE);
    const s = await ok('POST', '/v1/sessions', pine, { schoolId: PINE, schoolDate: await nextUnusedSchoolDate(pine), mode: 'STANDARD', policyRevision: 1 });
    await ok('POST', `/v1/sessions/${s.sessionId}/start`, pine, { expectedVersion: s.version });
    const pineRows = (await listDismissals(pine, s.sessionId)).dismissals;
    const carol = pineRows.find((x) => x.studentId === SYNTHETIC_IDS.studentCarol);
    assert.ok(carol, 'Pine roster row for Carol missing (P2-131a R2)');
    await refused(markDismissalAbsent(teacher, carol!, newIdempotencyKey('it131-404')), 404, ['DISMISSAL_NOT_FOUND'], 'pine row via oak');
    const after = (await listDismissals(pine, s.sessionId)).dismissals.find((x) => x.dismissalId === carol!.dismissalId)!;
    assert.equal(after.state, carol!.state);
    assert.equal(after.version, carol!.version);
  });

  it('non-assigned: classroom_staff with no room-101 assignment → 403 CLASSROOM_DENIED', async () => {
    // Fixture on the throwaway DB only: school_admin grants classroom_staff to the verifier via
    // the product membership API (no classroom assignment is granted).
    const grant = await raw('POST', '/v1/memberships', admin, {
      userId: SYNTHETIC_IDS.userOakVerifier,
      role: 'classroom_staff',
      reason: 'P2-131t synthetic fixture (throwaway DB)',
      expectedVersion: 1,
    });
    assert.equal(grant.status, 200, JSON.stringify(grant.body));
    const unassigned = await auth(SYNTHETIC_IDS.userOakVerifier);
    const d = await rowFor(S, SYNTHETIC_IDS.studentBob);
    await refused(markDismissalAbsent(unassigned, d, newIdempotencyKey('it131-cd')), 403, ['CLASSROOM_DENIED'], 'unassigned');
    await refused(dismissOtherMethod(unassigned, d, 'walker', newIdempotencyKey('it131-cd2')), 403, ['CLASSROOM_DENIED'], 'unassigned walker');
    await unchanged(S, d, 'unassigned');
  });

  it('vehicle field present → 422 VALIDATION; nothing recorded', async () => {
    const d = await rowFor(S, SYNTHETIC_IDS.studentBob);
    for (const extra of [{ plate: 'SYN001' }, { visitId: d.dismissalId }, { vehicleId: SYNTHETIC_IDS.vehicleOak }, { receivingStaffId: SYNTHETIC_IDS.userOakRcc }]) {
      const r = await raw('POST', `/v1/dismissals/${d.dismissalId}/dismiss-other-method`, teacher, { expectedVersion: d.version, method: 'bus', ...extra });
      assert.equal(r.status, 422, JSON.stringify(r.body));
      assert.equal(r.body.code, 'VALIDATION');
    }
    const car = await raw('POST', `/v1/dismissals/${d.dismissalId}/dismiss-other-method`, teacher, { expectedVersion: d.version, method: 'car' });
    assert.equal(car.status, 422);
    await unchanged(S, d, 'vehicle fields');
  });

  it('no plan for the session date: bus (new session, later school date) → 409 METHOD_MISMATCH; nothing recorded', async () => {
    const d = await rowFor(S, SYNTHETIC_IDS.studentBob);
    const e = await refused(dismissOtherMethod(teacher, d, 'bus', newIdempotencyKey('it131-mm')), 409, ['METHOD_MISMATCH'], 'method mismatch');
    assert.match(dispositionErrorMessage(e), /pickup plan/);
    await unchanged(S, d, 'method mismatch');
  });

  it('stale version → 409 VERSION_CONFLICT (or STALE_VERSION); nothing recorded', async () => {
    const d = await rowFor(S, SYNTHETIC_IDS.studentBob);
    await refused(markDismissalAbsent(teacher, { ...d, version: d.version + 1 }, newIdempotencyKey('it131-stale')), 409, ['VERSION_CONFLICT', 'STALE_VERSION'], 'stale');
    await unchanged(S, d, 'stale');
  });

  it('held student → 409 INVALID_TRANSITION; hold stays', async () => {
    // Riley: car visit binds the provisioned row → batch → stage → hold (pickup_staff).
    const stamp = Date.now();
    const visit = await ok('POST', '/v1/visits', rcc, { sessionId: S, laneId: 'lane-131', vehicleId: SYNTHETIC_IDS.vehicleOak, studentIds: [SYNTHETIC_IDS.studentRiley], queueImmediately: true });
    const batch = await ok('POST', '/v1/batches', rcc, { sessionId: S, laneId: 'lane-131', visitIds: [visit.visitId] });
    const locked = await ok('POST', `/v1/batches/${batch.batchId}/lock`, rcc, { expectedVersion: batch.version, physicalOrderConfirmed: true });
    await ok('POST', `/v1/batches/${batch.batchId}/stage`, rcc, { expectedVersion: locked.version, studentIds: [SYNTHETIC_IDS.studentRiley] });
    void stamp;
    const staged = await rowFor(S, SYNTHETIC_IDS.studentRiley);
    assert.equal(staged.state, 'staging_requested');
    const held = await holdDismissal(rcc, staged.dismissalId, { expectedVersion: staged.version, reason: 'P2-131t synthetic hold' }, newIdempotencyKey('it131-hold'));
    assert.equal(held.state, 'held');
    const before = await rowFor(S, SYNTHETIC_IDS.studentRiley);
    await refused(markDismissalAbsent(teacher, before, newIdempotencyKey('it131-held')), 409, ['INVALID_TRANSITION'], 'held absent');
    await refused(dismissOtherMethod(teacher, before, 'walker', newIdempotencyKey('it131-held2')), 409, ['INVALID_TRANSITION', 'METHOD_MISMATCH'], 'held walker');
    await unchanged(S, before, 'held');
    assert.equal((await rowFor(S, SYNTHETIC_IDS.studentRiley)).state, 'held');
  });

  it('success: assigned teacher marks Alice absent → 200 row absent (not a release); replay returns stored row', async () => {
    const d = await rowFor(S, SYNTHETIC_IDS.studentAlice);
    const key = newIdempotencyKey('it131-absent');
    const res = await markDismissalAbsent(teacher, d, key);
    const outcome = dispositionOutcomeFromResponse('absent', d.dismissalId, res);
    assert.equal(outcome.kind, 'recorded');
    assert.equal(res.state, 'absent');
    assert.equal(res.version, d.version + 1);
    assert.equal(res.releaseCommitId ?? null, null);
    const replay = await markDismissalAbsent(teacher, d, key);
    assert.equal(replay.version, res.version);
    const after = await rowFor(S, SYNTHETIC_IDS.studentAlice);
    assert.equal(after.state, 'absent');
    assert.equal(after.version, res.version, 'replay wrote nothing');
    log.push({ step: 'absent success', state: res.state, version: res.version });
  });

  it('final student: absent again / bus on absent (new key) → 409 INVALID_TRANSITION; nothing recorded', async () => {
    const d = await rowFor(S, SYNTHETIC_IDS.studentAlice);
    await refused(markDismissalAbsent(teacher, d, newIdempotencyKey('it131-final')), 409, ['INVALID_TRANSITION'], 'final absent');
    await refused(dismissOtherMethod(teacher, d, 'bus', newIdempotencyKey('it131-final2')), 409, ['INVALID_TRANSITION'], 'final bus');
    await unchanged(S, d, 'final');
  });

  it('closed session → 409 SESSION_CLOSED; nothing recorded', async () => {
    const s2 = (await startSession('closed')).sessionId;
    const r = await rows(s2);
    assert.ok(r.length >= 1, 'roster rows missing in second session');
    for (const d of r) {
      if (d.state === 'expected' || d.state === 'staging_requested') {
        await markDismissalAbsent(teacher, d, newIdempotencyKey('it131-close-prep'));
      }
    }
    const sess = (await listSessions(admin)).sessions.find((x) => x.sessionId === s2)!;
    const close = await raw('POST', `/v1/sessions/${s2}/close`, admin, {
      expectedVersion: sess.version,
      reconciliationReportId: crypto.randomUUID(),
      unresolvedCaseAcknowledgements: [],
    });
    assert.equal(close.status, 200, `close fixture: ${JSON.stringify(close.body)}`);
    const d = await rowFor(s2, SYNTHETIC_IDS.studentBob);
    await refused(markDismissalAbsent(teacher, d, newIdempotencyKey('it131-closed')), 409, ['SESSION_CLOSED'], 'closed session');
    await refused(dismissOtherMethod(teacher, d, 'walker', newIdempotencyKey('it131-closed2')), 409, ['SESSION_CLOSED'], 'closed session walker');
    await unchanged(s2, d, 'closed');
  });

  describe('plan-dependent (seeded session on SEED_SCHOOL_DATE: Alice none, Bob bus, Riley walker, Jordan car)', () => {
    const E = SYNTHETIC_IDS.sessionOakEnhanced;

    it('fixture: seeded session has provisioned expected rows for Alice, Bob, Riley (seed R2)', async () => {
      for (const id of [SYNTHETIC_IDS.studentAlice, SYNTHETIC_IDS.studentBob, SYNTHETIC_IDS.studentRiley]) {
        const d = await rowFor(E, id);
        assert.equal(d.state, 'expected', id);
        assert.equal(d.visitId, null, id);
        assert.equal(d.otherMethod ?? null, null, id);
      }
    });

    it('Alice (no plan): bus and walker → 409 METHOD_MISMATCH; nothing recorded', async () => {
      const d = await rowFor(E, SYNTHETIC_IDS.studentAlice);
      const e = await refused(dismissOtherMethod(teacher, d, 'bus', newIdempotencyKey('it131-a-bus')), 409, ['METHOD_MISMATCH'], 'alice no plan bus');
      assert.match(dispositionErrorMessage(e), /pickup plan/);
      await refused(dismissOtherMethod(teacher, d, 'walker', newIdempotencyKey('it131-a-walk')), 409, ['METHOD_MISMATCH'], 'alice no plan walker');
      await unchanged(E, d, 'alice no plan');
    });

    it('wrong method vs plan: Bob (bus) as walker, Riley (walker) as bus → 409 METHOD_MISMATCH; nothing recorded', async () => {
      const bob = await rowFor(E, SYNTHETIC_IDS.studentBob);
      const riley = await rowFor(E, SYNTHETIC_IDS.studentRiley);
      await refused(dismissOtherMethod(teacher, bob, 'walker', newIdempotencyKey('it131-b-walk')), 409, ['METHOD_MISMATCH'], 'bob walker');
      await refused(dismissOtherMethod(teacher, riley, 'bus', newIdempotencyKey('it131-r-bus')), 409, ['METHOD_MISMATCH'], 'riley bus');
      await unchanged(E, bob, 'bob wrong method');
      await unchanged(E, riley, 'riley wrong method');
    });

    for (const [name, studentId, method] of [
      ['Bob', SYNTHETIC_IDS.studentBob, 'bus'],
      ['Riley', SYNTHETIC_IDS.studentRiley, 'walker'],
    ] as const) {
      it(`${name} (${method} plan): record ${method} → 200 dismissed_other_method, otherMethod=${method}, not a release; replay writes nothing; visit stays null`, async () => {
        const d = await rowFor(E, studentId);
        const key = newIdempotencyKey(`it131-${method}`);
        const res = await dismissOtherMethod(teacher, d, method, key);
        const outcome = dispositionOutcomeFromResponse(method, d.dismissalId, res);
        assert.equal(outcome.kind, 'recorded', JSON.stringify(res));
        assert.equal(res.state, 'dismissed_other_method');
        assert.equal(res.otherMethod, method);
        assert.equal(res.version, d.version + 1);
        assert.equal(res.visitId ?? null, null);
        assert.equal(res.releaseCommitId ?? null, null);
        assert.notEqual(res.disposition, 'retained');
        const replay = await dismissOtherMethod(teacher, d, method, key);
        assert.equal(replay.version, res.version);
        const after = await rowFor(E, studentId);
        assert.equal(after.state, 'dismissed_other_method');
        assert.equal(after.otherMethod, method, 'list/snapshot row carries otherMethod');
        assert.equal(after.version, res.version, 'replay wrote nothing');
        log.push({ step: `${name} ${method} success`, state: res.state, otherMethod: res.otherMethod, version: res.version });
      });

      it(`${name}: after ${method} a car visit is refused 409 STUDENT_UNAVAILABLE and other methods are final (INVALID_TRANSITION); nothing recorded`, async () => {
        const d = await rowFor(E, studentId);
        const v = await raw('POST', '/v1/visits', rcc, { sessionId: E, laneId: 'lane-131e', vehicleId: SYNTHETIC_IDS.vehicleOak, studentIds: [studentId], queueImmediately: true });
        assert.equal(v.status, 409, JSON.stringify(v.body));
        assert.equal(v.body.code, 'STUDENT_UNAVAILABLE');
        await refused(markDismissalAbsent(teacher, d, newIdempotencyKey('it131-fin-abs')), 409, ['INVALID_TRANSITION'], `${name} final absent`);
        await refused(dismissOtherMethod(teacher, d, method, newIdempotencyKey('it131-fin-m')), 409, ['INVALID_TRANSITION'], `${name} final same method new key`);
        await unchanged(E, d, `${name} final`);
      });
    }
  });

  it('evidence: refusal log', () => {
    console.log(`[P2-131t live] ${JSON.stringify(log)}`);
    assert.ok(log.length >= 16);
  });
});
