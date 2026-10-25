/**
 * TASK-P2-093 live integration — Enhanced guardian pickup with NO delegation.
 * Actor: Oak exception-cover (pickup_staff ONLY). Signed mint JWT. Synthetic seed.
 * Order: role gate → refusals → arrival → reserve → commit → ALREADY_CONSUMED →
 * authorize release → physical handoff. Each step is a separate request; the
 * test asserts the dismissal does NOT advance between steps (no chaining).
 *
 * Requires a throwaway cloud-api on a temp port with a FRESH isolated DB
 * (this consumes Jordan's Enhanced release). Never :4000 / :3002.
 */
import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { SYNTHETIC_IDS } from '../src/lib/actors';
import {
  ApiClientError,
  authorizeHandoff,
  commitConsumption,
  commitReservation,
  confirmGuardianArrival,
  confirmPhysicalHandoff,
  getApiBaseUrl,
  getMe,
  listDismissals,
  listVisitStudentGuardians,
  listVisits,
  reserveVisitRelease,
  type ActorAuth,
} from '../src/lib/api';
import { formatGuardianArrivalError } from '../src/lib/guardianArrival';
import {
  EMPTY_GUARDIAN_PICKUP,
  GUARDIAN_PICKUP_NOT_FOUND,
  NOTHING_RECORDED,
  applyCommitResult,
  applyReserveResult,
  formatGuardianPickupRefusal,
  partyDisplayFields,
  pickCommit,
  pickReservation,
} from '../src/lib/guardianPickup';
import { newIdempotencyKey } from '../src/lib/idempotency';
import { mintDemoToken } from '../src/lib/mintDemoToken';
import type { DismissalDto } from '../src/lib/types';
import { resolveLiveApiBase } from './liveTestGuard';
import { assertApiReachable } from '../src/lib/apiTargetGuard';

const BASE = resolveLiveApiBase(process.env.NEXT_PUBLIC_API_BASE_URL);
assert.equal(getApiBaseUrl(), BASE);

const schoolId = SYNTHETIC_IDS.schoolOak;
/** services/cloud-api/src/db/ids.ts userOakExceptionCover — pickup_staff only. */
const USER_OAK_PICKUP_ONLY = '33333333-3333-4333-8333-3333333333a6';
const SESSION = SYNTHETIC_IDS.sessionOakEnhanced;
const VISIT = SYNTHETIC_IDS.visitOakEnhanced;
const STUDENT = SYNTHETIC_IDS.studentJordan;
const EDGE_EPOCH = 1;
const SCHOOL_PINE = SYNTHETIC_IDS.schoolPine;
/** ids.ts userPineRcc (Pine school). */
const USER_PINE_RCC = '33333333-3333-4333-8333-333333333303';
/** ids.ts delegationJordanActive (Oak Enhanced delegation). */
const DELEGATION_JORDAN = 'cccc3333-3333-4333-8333-333333333301';

async function auth(actorId: string, school: string = schoolId): Promise<ActorAuth> {
  return { actorId, schoolId: school, accessToken: await mintDemoToken(actorId) };
}

let staff: ActorAuth;
const log: Array<Record<string, unknown>> = [];

async function jordan(): Promise<DismissalDto> {
  const { dismissals } = await listDismissals(staff, SESSION);
  const d = dismissals.find((x) => x.studentId === STUDENT && x.visitId === VISIT);
  assert.ok(d, 'Jordan Enhanced dismissal on visit');
  return d;
}

async function refusal(p: Promise<unknown>, status: number, code: string | null, step: string): Promise<string> {
  try {
    await p;
  } catch (e) {
    assert.ok(e instanceof ApiClientError, String(e));
    assert.equal(e.status, status, `${step}: ${e.status} ${e.code} ${e.message}`);
    if (code) assert.equal(e.code, code, `${step}: ${e.code} ${e.message}`);
    const ui = formatGuardianPickupRefusal(e.status, e.code);
    log.push({ step, status: e.status, code: e.code, ui });
    return ui;
  }
  assert.fail(`${step}: expected ${status} ${code}, got success`);
}

before(async () => {
  await assertApiReachable(BASE);
  staff = await auth(USER_OAK_PICKUP_ONLY);
});

describe('P2-093 live Enhanced guardian pickup (pickup_staff only, no delegation)', () => {
  let reservationId = '';
  let releaseCommitId = '';
  let reserveKey = '';
  let commitKey = '';
  let progress = { ...EMPTY_GUARDIAN_PICKUP, partyRecorded: 'guardian' as const };

  it('actor is pickup_staff ONLY; Enhanced visit + ready Jordan dismissal present', async () => {
    const me = await getMe(staff);
    const roles = me.memberships.find((m) => m.schoolId === schoolId)?.roles ?? [];
    assert.deepEqual([...roles].sort(), ['pickup_staff']);
    const { visits } = await listVisits(staff, SESSION);
    assert.ok(visits.some((v) => v.visitId === VISIT));
    const d = await jordan();
    assert.equal(d.state, 'ready_for_pickup');
    log.push({ step: 'precondition', roles, dismissalState: d.state, version: d.version });
  });

  it('role gate: enhanced_verifier and classroom_staff cannot reserve (403 ROLE_DENIED)', async () => {
    for (const id of [SYNTHETIC_IDS.userOakVerifier, SYNTHETIC_IDS.userOakTeacher]) {
      const a = await auth(id);
      await refusal(
        reserveVisitRelease(a, VISIT, STUDENT, { sessionId: SESSION, edgeEpoch: EDGE_EPOCH }, newIdempotencyKey('it-role')),
        403,
        'ROLE_DENIED',
        `reserve as ${id === SYNTHETIC_IDS.userOakVerifier ? 'enhanced_verifier' : 'classroom_staff'}`,
      );
    }
  });

  it('409 VISIT_MISMATCH: reserve before any party is recorded — nothing recorded', async () => {
    const g = await listVisitStudentGuardians(staff, VISIT, STUDENT);
    assert.equal(g.partyRecorded, 'none');
    const ui = await refusal(
      reserveVisitRelease(staff, VISIT, STUDENT, { sessionId: SESSION, edgeEpoch: EDGE_EPOCH }, newIdempotencyKey('it-reserve')),
      409,
      'VISIT_MISMATCH',
      'reserve (no party)',
    );
    assert.ok(ui.endsWith(NOTHING_RECORDED));
    assert.equal((await listVisitStudentGuardians(staff, VISIT, STUDENT)).partyRecorded, 'none');
  });

  it('409 PICKUP_RESTRICTED: restricted guardian arrival — nothing recorded', async () => {
    try {
      await confirmGuardianArrival(
        staff,
        VISIT,
        { studentId: STUDENT, guardianUserId: SYNTHETIC_IDS.userOakGuardianCasey },
        newIdempotencyKey('it-arrival'),
      );
      assert.fail('expected PICKUP_RESTRICTED');
    } catch (e) {
      assert.ok(e instanceof ApiClientError);
      assert.equal(e.status, 409);
      assert.equal(e.code, 'PICKUP_RESTRICTED');
      const ui = formatGuardianArrivalError(e.code, e.message);
      assert.match(ui, /Nothing was recorded\./);
      assert.doesNotMatch(ui, /synthetic-restricted/);
      log.push({ step: 'arrival (restricted guardian)', status: e.status, code: e.code, ui, panelUi: formatGuardianPickupRefusal(e.status, e.code) });
    }
    assert.equal((await listVisitStudentGuardians(staff, VISIT, STUDENT)).partyRecorded, 'none');
  });

  it('step 1 arrival (eligible guardian) — records party only; dismissal unchanged', async () => {
    const before = await jordan();
    const res = await confirmGuardianArrival(
      staff,
      VISIT,
      { studentId: STUDENT, guardianUserId: SYNTHETIC_IDS.userOakGuardianAvery },
      newIdempotencyKey('it-arrival'),
    );
    assert.ok(res);
    assert.equal((await listVisitStudentGuardians(staff, VISIT, STUDENT)).partyRecorded, 'guardian');
    const after = await jordan();
    assert.equal(after.state, 'ready_for_pickup');
    assert.equal(after.version, before.version);
    log.push({ step: 'arrival', ok: true, partyRecorded: 'guardian', dismissalState: after.state });
  });

  it('403 AUTHORIZATION_INVALID: authorize release before commit — nothing recorded', async () => {
    const d = await jordan();
    const ui = await refusal(
      authorizeHandoff(staff, d.dismissalId, { expectedVersion: d.version, visitId: VISIT }, newIdempotencyKey('it-auth')),
      403,
      'AUTHORIZATION_INVALID',
      'authorize (before commit)',
    );
    assert.ok(ui.endsWith(NOTHING_RECORDED));
    const after = await jordan();
    assert.equal(after.state, 'ready_for_pickup');
    assert.equal(after.version, d.version);
  });

  it('409 NOT_ASSOCIATED: authorize Jordan against a visit that does not carry Jordan — nothing recorded', async () => {
    // Fixture (RCC, isolated DB): a second queued visit in the Enhanced session carrying Bob, not Jordan.
    const rcc = await auth(SYNTHETIC_IDS.userOakRcc);
    const res = await fetch(`${BASE}/v1/visits`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${rcc.accessToken}`,
        'x-school-id': schoolId,
        'content-type': 'application/json',
        'idempotency-key': newIdempotencyKey('it-fixture-visit'),
      },
      body: JSON.stringify({
        sessionId: SESSION,
        laneId: 'lane-p2093',
        vehicleId: SYNTHETIC_IDS.vehicleOak,
        studentIds: [SYNTHETIC_IDS.studentBob],
        queueImmediately: true,
      }),
    });
    assert.equal(res.status, 201, await res.clone().text());
    const otherVisit = (await res.json()).visitId as string;
    const d = await jordan();
    const ui = await refusal(
      authorizeHandoff(staff, d.dismissalId, { expectedVersion: d.version, visitId: otherVisit }, newIdempotencyKey('it-auth')),
      409,
      'NOT_ASSOCIATED',
      'authorize (visit without Jordan)',
    );
    assert.ok(ui.endsWith(NOTHING_RECORDED));
    const after = await jordan();
    assert.equal(after.state, 'ready_for_pickup');
    assert.equal(after.version, d.version);
  });

  it('404 cross-school: Pine actor on Oak visit / dismissal → not found or unavailable, no detail', async () => {
    const pine = await auth(USER_PINE_RCC, SCHOOL_PINE);
    const ui1 = await refusal(
      reserveVisitRelease(pine, VISIT, STUDENT, { sessionId: SESSION, edgeEpoch: EDGE_EPOCH }, newIdempotencyKey('it-xs')),
      404,
      null,
      'reserve as Pine on Oak visit',
    );
    assert.equal(ui1, `${GUARDIAN_PICKUP_NOT_FOUND} ${NOTHING_RECORDED}`);
    const d = await jordan();
    const ui2 = await refusal(
      authorizeHandoff(pine, d.dismissalId, { expectedVersion: d.version, visitId: VISIT }, newIdempotencyKey('it-xs')),
      404,
      null,
      'authorize as Pine on Oak dismissal',
    );
    assert.equal(ui2, `${GUARDIAN_PICKUP_NOT_FOUND} ${NOTHING_RECORDED}`);
    assert.equal((await jordan()).version, d.version);
  });

  it('step 2 reserve — partyType guardian only; not consumed; dismissal unchanged', async () => {
    const before = await jordan();
    reserveKey = newIdempotencyKey('it-reserve');
    const res = await reserveVisitRelease(staff, VISIT, STUDENT, { sessionId: SESSION, edgeEpoch: EDGE_EPOCH }, reserveKey);
    assert.equal(res.partyType, 'guardian');
    assert.equal(res.delegationId, null);
    assert.equal(res.releaseCommitId, null);
    assert.equal(res.replay, false);
    const raw = res as unknown as Record<string, unknown>;
    assert.equal('guardianUserId' in raw, false, 'no guardian id in reserve response');
    assert.doesNotMatch(JSON.stringify(raw), new RegExp(SYNTHETIC_IDS.userOakGuardianAvery));
    const kept = pickReservation(res);
    assert.deepEqual(partyDisplayFields(kept), { partyType: 'guardian' });
    reservationId = kept.reservationId;
    progress = applyReserveResult(progress, res).progress as typeof progress;
    const after = await jordan();
    assert.equal(after.state, 'ready_for_pickup');
    assert.equal(after.version, before.version);
    log.push({ step: 'reserve', ok: true, responseKeys: Object.keys(raw).sort(), shown: partyDisplayFields(kept) });
  });

  it('reserve replay with the same Idempotency-Key returns replay:true, same reservation', async () => {
    const res = await reserveVisitRelease(staff, VISIT, STUDENT, { sessionId: SESSION, edgeEpoch: EDGE_EPOCH }, reserveKey);
    assert.equal(res.replay, true);
    assert.equal(res.reservationId, reservationId);
    const applied = applyReserveResult(progress, res);
    assert.equal(applied.replay, true);
    assert.equal(applied.progress, progress, 'replay does not double-advance');
    log.push({ step: 'reserve replay (same key)', replay: res.replay, progressUnchanged: true });
  });

  it('409 DELEGATION_MISMATCH: guardian reservation sent to the delegation commit route — nothing recorded', async () => {
    const ui = await refusal(
      commitConsumption(staff, DELEGATION_JORDAN, { reservationId }, newIdempotencyKey('it-delegation-commit')),
      409,
      'DELEGATION_MISMATCH',
      'delegation commit with guardian reservation',
    );
    assert.ok(ui.endsWith(NOTHING_RECORDED));
  });

  it('step 3 commit — partyType guardian; release NOT authorized by commit', async () => {
    const before = await jordan();
    commitKey = newIdempotencyKey('it-commit');
    const res = await commitReservation(staff, reservationId, commitKey);
    assert.equal(res.partyType, 'guardian');
    assert.equal(res.delegationId, null);
    assert.equal(res.delegationState, null);
    assert.equal(res.replay, false);
    assert.doesNotMatch(JSON.stringify(res), new RegExp(SYNTHETIC_IDS.userOakGuardianAvery));
    const kept = pickCommit(res);
    releaseCommitId = kept.releaseCommitId;
    progress = applyCommitResult(progress, res).progress as typeof progress;
    const after = await jordan();
    assert.equal(after.state, 'ready_for_pickup');
    assert.equal(after.version, before.version);
    log.push({ step: 'commit', ok: true, responseKeys: Object.keys(res).sort(), shown: partyDisplayFields(kept) });
  });

  it('commit replay with the same Idempotency-Key returns replay:true, same commit, no double-advance', async () => {
    const res = await commitReservation(staff, reservationId, commitKey);
    assert.equal(res.replay, true);
    assert.equal(res.releaseCommitId, releaseCommitId);
    const applied = applyCommitResult(progress, res);
    assert.equal(applied.replay, true);
    assert.equal(applied.progress, progress);
    assert.equal((await jordan()).state, 'ready_for_pickup');
    log.push({ step: 'commit replay (same key)', replay: res.replay, progressUnchanged: true });
  });

  it('409 ALREADY_CONSUMED: second commit (new key) and second reserve (new key) — nothing recorded', async () => {
    const ui = await refusal(
      commitReservation(staff, reservationId, newIdempotencyKey('it-commit')),
      409,
      'ALREADY_CONSUMED',
      'commit again (new key)',
    );
    assert.ok(ui.endsWith(NOTHING_RECORDED));
    await refusal(
      reserveVisitRelease(staff, VISIT, STUDENT, { sessionId: SESSION, edgeEpoch: EDGE_EPOCH }, newIdempotencyKey('it-reserve')),
      409,
      'ALREADY_CONSUMED',
      'reserve again (new key)',
    );
    assert.equal((await jordan()).state, 'ready_for_pickup');
  });

  it('step 4 authorize release — release_authorized bound to our commit; NOT handed over', async () => {
    const d = await jordan();
    const res = await authorizeHandoff(staff, d.dismissalId, { expectedVersion: d.version, visitId: VISIT }, newIdempotencyKey('it-auth'));
    assert.equal(res.state, 'release_authorized');
    assert.equal(res.releaseCommitId, releaseCommitId);
    assert.doesNotMatch(JSON.stringify(res), new RegExp(SYNTHETIC_IDS.userOakGuardianAvery));
    assert.equal((await jordan()).state, 'release_authorized');
    log.push({ step: 'authorize', ok: true, state: res.state, releaseCommitMatches: res.releaseCommitId === releaseCommitId });
  });

  it('step 5 physical handoff — handed_over', async () => {
    const d = await jordan();
    const res = await confirmPhysicalHandoff(
      staff,
      d.dismissalId,
      { expectedVersion: d.version, releaseCommitId },
      newIdempotencyKey('it-physical'),
    );
    assert.equal(res.state, 'handed_over');
    assert.doesNotMatch(JSON.stringify(res), new RegExp(SYNTHETIC_IDS.userOakGuardianAvery));
    assert.equal((await jordan()).state, 'handed_over');
    log.push({ step: 'physical', ok: true, state: res.state });
  });

  it('prints the step/refusal log', () => {
    console.log(`P2093_LIVE_LOG ${JSON.stringify(log)}`);
  });
});
