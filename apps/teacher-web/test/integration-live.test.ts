/**
 * Live integration against running cloud-api (skips if /health unreachable).
 * Exercises Standard path: ack → ready → handoff → confirm-physical-handoff
 * plus hold and retain against real W1-012 routes.
 */
import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_GUARDIAN_PICKUP,
  GUARDIAN_PICKUP_DELEGATE_NOTE,
  GUARDIAN_PICKUP_STEPS,
  guardianPanelView,
  guardianStepDone,
  recoverGuardianStep,
} from '../src/lib/guardianPickup';
import { SYNTHETIC_IDS } from '../src/lib/actors';
import {
  acknowledgeStaging,
  authorizeHandoff,
  commitConsumption,
  confirmGuardianArrival,
  confirmPhysicalHandoff,
  getApiBaseUrl,
  getHealth,
  getMe,
  holdDismissal,
  listSessions,
  listVisits,
  listDismissals,
  listVisitStudentGuardians,
  markReady,
  recordDriverVerification,
  reserveRelease,
  retainDismissal,
  validateQrPresentation,
  ApiClientError,
} from '../src/lib/api';
import {
  GUARDIAN_ARRIVAL_SEE_OFFICE,
  arrivalClearsHolds,
  arrivalEnablesHandoff,
  arrivalGrantsNoAuthority,
  formatGuardianArrivalError,
  guardianMayConfirm,
  guardianShowsSeeOffice,
} from '../src/lib/guardianArrival';
import { newIdempotencyKey } from '../src/lib/idempotency';
import { formatEnhancedDenial } from '../src/lib/enhanced-verification';
import { buildDriverVerificationRequest, knownAuthorizationRevision } from '../src/lib/driverVerification';
import { pickEnhancedVisitId, visitsForSchool } from '../src/lib/pickupSchoolScope';
import { devDemoQrToken } from '../src/lib/demoHelpers';
import { SEED_QR_OPAQUE_TOKEN_JORDAN } from './fixtures/seedQr';
import type { VisitDto } from '../src/lib/types';
import { mintDemoToken } from '../src/lib/mintDemoToken';
import type { ActorAuth } from '../src/lib/api';
import { readyCardFlow, runStandardReadyCardHandoff, type HandoffDeps } from '../src/lib/readyCardHandoff';
import { resolveLiveApiBase } from './liveTestGuard';
import { assertApiReachable } from '../src/lib/apiTargetGuard';
import { nextUnusedSchoolDate } from './liveSchoolDate';

// P2-085u: no :4000 fallback. Fails loudly (throws at load) when unset/empty or demo port.
const BASE = resolveLiveApiBase(process.env.NEXT_PUBLIC_API_BASE_URL);
assert.equal(getApiBaseUrl(), BASE, 'api client must use the guarded base, not DEFAULT_API_BASE');
const schoolId = SYNTHETIC_IDS.schoolOak;

const tokenCache = new Map<string, string>();

async function tokenFor(actorId: string): Promise<string> {
  let t = tokenCache.get(actorId);
  if (!t) {
    t = await mintDemoToken(actorId);
    tokenCache.set(actorId, t);
  }
  return t;
}

async function actorAuth(actorId: string): Promise<ActorAuth> {
  return { actorId, schoolId, accessToken: await tokenFor(actorId) };
}

let teacher: ActorAuth;
let pickup: ActorAuth;
let apiUp = false;

async function apiReq(
  method: string,
  path: string,
  actorId: string,
  idem: string,
  body?: unknown,
) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${await tokenFor(actorId)}`,
      'x-school-id': schoolId,
      'content-type': 'application/json',
      'idempotency-key': idem,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const json = text ? JSON.parse(text) : null;
  assert.equal(res.status < 300, true, `${method} ${path} ${res.status} ${text}`);
  return json;
}

/**
 * P2-127u fixture. Since P2-120a C1 a Standard authorize on a ready child needs an eligible
 * recorded pickup party on the visit (rf5Eligibility.recordedPickupEligible), else 403
 * AUTHORIZATION_INVALID. Bob has no seeded guardian, so the Standard flows use Riley, whose
 * roster guardian Avery is eligible, and record Avery's arrival first (mirrors QA J6.05).
 */
const STANDARD_STUDENT = SYNTHETIC_IDS.studentRiley;
async function recordStandardGuardianArrival(visitId: string): Promise<void> {
  const res = await confirmGuardianArrival(
    pickup,
    visitId,
    { studentId: STANDARD_STUDENT, guardianUserId: SYNTHETIC_IDS.userOakGuardianAvery },
    newIdempotencyKey('it-std-arrival'),
  );
  assert.equal(res.visitParty.guardianUserId, SYNTHETIC_IDS.userOakGuardianAvery);
  assert.equal(res.visitParty.delegationId, null);
}

before(async () => {
  teacher = await actorAuth(SYNTHETIC_IDS.userOakTeacher);
  pickup = await actorAuth(SYNTHETIC_IDS.userOakRcc);
  // P2-085v: unreachable / unhealthy API fails loudly (no SKIP).
  await assertApiReachable(BASE);
  const h = await getHealth();
  apiUp = h.ok === true;
  assert.equal(apiUp, true, `${BASE}/health not ok`);
});

describe('teacher-web live Standard path (requires cloud-api)', () => {
  it('API is reachable (P2-085v: unreachable fails, never skips)', async () => {
    assert.equal(apiUp, true);
  });

  it('GET /v1/me for teacher + pickup actors', async () => {
    if (!apiUp) return;
    const meT = await getMe(teacher);
    assert.equal(meT.actorId, SYNTHETIC_IDS.userOakTeacher);
    assert.ok(meT.memberships[0].roles.includes('classroom_staff'));
    const meP = await getMe(pickup);
    assert.ok(meP.memberships[0].roles.includes('pickup_staff'));
  });


  it('raw Bearer app_user.id is rejected (UNSIGNED_TOKEN_REJECTED)', async () => {
    if (!apiUp) return;
    const res = await fetch(`${BASE}/v1/me`, {
      headers: {
        authorization: `Bearer ${SYNTHETIC_IDS.userOakTeacher}`,
        'x-school-id': schoolId,
        accept: 'application/json',
      },
    });
    assert.equal(res.status, 401);
    const body = await res.json();
    assert.equal(body.code, 'UNSIGNED_TOKEN_REJECTED');
  });

  it('acknowledge → ready → handoff → physical for Standard session', async () => {
    if (!apiUp) return;
    const stamp = Date.now();
    const session = await apiReq('POST', '/v1/sessions', SYNTHETIC_IDS.userOakRcc, `it-sess-${stamp}`, {
      schoolId,
      schoolDate: await nextUnusedSchoolDate(pickup),
      mode: 'STANDARD',
      policyRevision: 1,
    });
    await apiReq(
      'POST',
      `/v1/sessions/${session.sessionId}/start`,
      SYNTHETIC_IDS.userOakRcc,
      `it-start-${stamp}`,
      { expectedVersion: session.version },
    );
    const visit = await apiReq('POST', '/v1/visits', SYNTHETIC_IDS.userOakRcc, `it-visit-${stamp}`, {
      sessionId: session.sessionId,
      laneId: 'lane-it',
      vehicleId: SYNTHETIC_IDS.vehicleOak,
      studentIds: [STANDARD_STUDENT],
      queueImmediately: true,
    });
    const batch = await apiReq('POST', '/v1/batches', SYNTHETIC_IDS.userOakRcc, `it-batch-${stamp}`, {
      sessionId: session.sessionId,
      laneId: 'lane-it',
      visitIds: [visit.visitId],
    });
    const locked = await apiReq(
      'POST',
      `/v1/batches/${batch.batchId}/lock`,
      SYNTHETIC_IDS.userOakRcc,
      `it-lock-${stamp}`,
      { expectedVersion: batch.version, physicalOrderConfirmed: true },
    );
    const staged = await apiReq(
      'POST',
      `/v1/batches/${batch.batchId}/stage`,
      SYNTHETIC_IDS.userOakRcc,
      `it-stage-${stamp}`,
      { expectedVersion: locked.version, studentIds: [STANDARD_STUDENT] },
    );
    let dismissal = staged.dismissals[0];
    assert.equal(dismissal.state, 'staging_requested');

    dismissal = await acknowledgeStaging(
      teacher,
      dismissal.dismissalId,
      dismissal.version,
      newIdempotencyKey('it-ack'),
    );
    assert.equal(dismissal.state, 'staging_acknowledged');

    dismissal = await markReady(
      teacher,
      dismissal.dismissalId,
      dismissal.version,
      newIdempotencyKey('it-ready'),
    );
    assert.equal(dismissal.state, 'ready_for_pickup');

    const listed = await listDismissals(pickup, session.sessionId);
    assert.ok(listed.dismissals.some((d) => d.dismissalId === dismissal.dismissalId));

    // P2-127u fixture: C1 Standard authorize needs an eligible recorded party (as QA J6.05).
    await recordStandardGuardianArrival(visit.visitId);
    dismissal = await authorizeHandoff(
      pickup,
      dismissal.dismissalId,
      { expectedVersion: dismissal.version, visitId: visit.visitId },
      newIdempotencyKey('it-hand'),
    );
    assert.equal(dismissal.state, 'release_authorized');
    assert.ok(dismissal.releaseCommitId);

    dismissal = await confirmPhysicalHandoff(
      pickup,
      dismissal.dismissalId,
      {
        expectedVersion: dismissal.version,
        releaseCommitId: dismissal.releaseCommitId!,
      },
      newIdempotencyKey('it-phys'),
    );
    assert.equal(dismissal.state, 'handed_over');
  });

  it('P2-093b: Standard ready-card one confirm still runs authorize + physical in one action (unchanged)', async () => {
    const stamp = Date.now();
    const session = await apiReq('POST', '/v1/sessions', SYNTHETIC_IDS.userOakRcc, `it93b-sess-${stamp}`, {
      schoolId,
      schoolDate: await nextUnusedSchoolDate(pickup),
      mode: 'STANDARD',
      policyRevision: 1,
    });
    await apiReq('POST', `/v1/sessions/${session.sessionId}/start`, SYNTHETIC_IDS.userOakRcc, `it93b-start-${stamp}`, {
      expectedVersion: session.version,
    });
    const visit = await apiReq('POST', '/v1/visits', SYNTHETIC_IDS.userOakRcc, `it93b-visit-${stamp}`, {
      sessionId: session.sessionId,
      laneId: 'lane-it93b',
      vehicleId: SYNTHETIC_IDS.vehicleOak,
      studentIds: [STANDARD_STUDENT],
      queueImmediately: true,
    });
    const batch = await apiReq('POST', '/v1/batches', SYNTHETIC_IDS.userOakRcc, `it93b-batch-${stamp}`, {
      sessionId: session.sessionId,
      laneId: 'lane-it93b',
      visitIds: [visit.visitId],
    });
    const locked = await apiReq('POST', `/v1/batches/${batch.batchId}/lock`, SYNTHETIC_IDS.userOakRcc, `it93b-lock-${stamp}`, {
      expectedVersion: batch.version,
      physicalOrderConfirmed: true,
    });
    const staged = await apiReq('POST', `/v1/batches/${batch.batchId}/stage`, SYNTHETIC_IDS.userOakRcc, `it93b-stage-${stamp}`, {
      expectedVersion: locked.version,
      studentIds: [STANDARD_STUDENT],
    });
    let d = staged.dismissals[0];
    d = await acknowledgeStaging(teacher, d.dismissalId, d.version, newIdempotencyKey('it93b-ack'));
    d = await markReady(teacher, d.dismissalId, d.version, newIdempotencyKey('it93b-ready'));
    assert.equal(d.state, 'ready_for_pickup');
    assert.equal(readyCardFlow('STANDARD'), 'standard-single-confirm');
    const calls: string[] = [];
    const deps: HandoffDeps = {
      authorize: (id, body, key) => (calls.push('authorize'), authorizeHandoff(pickup, id, body, key)),
      confirmPhysical: (id, body, key) => (calls.push('confirmPhysical'), confirmPhysicalHandoff(pickup, id, body, key)),
      newKey: newIdempotencyKey,
      savePending: () => undefined,
      markResolved: () => undefined,
      isNetworkError: (e) => e instanceof ApiClientError && e.status === 0,
    };
    // P2-127u fixture: C1 Standard authorize needs an eligible recorded party (as QA J6.05).
    await recordStandardGuardianArrival(visit.visitId);
    const out = await runStandardReadyCardHandoff(deps, d, visit.visitId);
    assert.deepEqual(calls, ['authorize', 'confirmPhysical']);
    assert.equal(out.state, 'handed_over');
    const listed = await listDismissals(pickup, session.sessionId);
    assert.equal(listed.dismissals.find((x) => x.dismissalId === d.dismissalId)?.state, 'handed_over');
    console.log(`P2093B_STANDARD_LIVE ${JSON.stringify({ session: session.sessionId, calls, finalState: out.state })}`);
  });

  it('hold then retain against real cloud-api (never collected)', async () => {
    if (!apiUp) return;
    const stamp = Date.now() + 1;
    const session = await apiReq(
      'POST',
      '/v1/sessions',
      SYNTHETIC_IDS.userOakRcc,
      `it-hold-sess-${stamp}`,
      {
        schoolId,
        schoolDate: await nextUnusedSchoolDate(pickup),
        mode: 'STANDARD',
        policyRevision: 1,
      },
    );
    await apiReq(
      'POST',
      `/v1/sessions/${session.sessionId}/start`,
      SYNTHETIC_IDS.userOakRcc,
      `it-hold-start-${stamp}`,
      { expectedVersion: session.version },
    );
    const visit = await apiReq(
      'POST',
      '/v1/visits',
      SYNTHETIC_IDS.userOakRcc,
      `it-hold-visit-${stamp}`,
      {
        sessionId: session.sessionId,
        laneId: 'lane-hold',
        vehicleId: SYNTHETIC_IDS.vehicleOak,
        studentIds: [SYNTHETIC_IDS.studentAlice],
        queueImmediately: true,
      },
    );
    const batch = await apiReq(
      'POST',
      '/v1/batches',
      SYNTHETIC_IDS.userOakRcc,
      `it-hold-batch-${stamp}`,
      {
        sessionId: session.sessionId,
        laneId: 'lane-hold',
        visitIds: [visit.visitId],
      },
    );
    const locked = await apiReq(
      'POST',
      `/v1/batches/${batch.batchId}/lock`,
      SYNTHETIC_IDS.userOakRcc,
      `it-hold-lock-${stamp}`,
      { expectedVersion: batch.version, physicalOrderConfirmed: true },
    );
    const staged = await apiReq(
      'POST',
      `/v1/batches/${batch.batchId}/stage`,
      SYNTHETIC_IDS.userOakRcc,
      `it-hold-stage-${stamp}`,
      { expectedVersion: locked.version, studentIds: [SYNTHETIC_IDS.studentAlice] },
    );
    let dismissal = staged.dismissals[0];
    assert.equal(dismissal.state, 'staging_requested');

    dismissal = await acknowledgeStaging(
      teacher,
      dismissal.dismissalId,
      dismissal.version,
      newIdempotencyKey('it-hold-ack'),
    );

    // Hold/retain role gate on this API: pickup_staff | rcc_operator (not classroom_staff).
    dismissal = await holdDismissal(
      pickup,
      dismissal.dismissalId,
      { expectedVersion: dismissal.version, reason: 'W1-018 live hold' },
      newIdempotencyKey('it-hold'),
    );
    assert.equal(dismissal.state, 'held');
    assert.notEqual(dismissal.state, 'handed_over');

    dismissal = await retainDismissal(
      pickup,
      dismissal.dismissalId,
      {
        expectedVersion: dismissal.version,
        reason: 'W1-018 live retain — supervised leftover',
        responsibleStaffId: SYNTHETIC_IDS.userOakRcc,
        safeDisposition: 'classroom_supervised',
      },
      newIdempotencyKey('it-retain'),
    );
    assert.equal(dismissal.state, 'dismissed_other_method');
    assert.equal(dismissal.disposition, 'retained');
    assert.equal(dismissal.safeDisposition, 'classroom_supervised');
    assert.notEqual(dismissal.state, 'handed_over');

    const listed = await listDismissals(teacher, session.sessionId);
    const found = listed.dismissals.find((d) => d.dismissalId === dismissal.dismissalId);
    assert.ok(found);
    assert.equal(found!.state, 'dismissed_other_method');
    assert.notEqual(found!.state, 'handed_over');
  });
});

describe('teacher-web live Enhanced path (requires cloud-api + P2-004 seed)', () => {
  let verifier: ActorAuth;
  const enhancedSessionId = SYNTHETIC_IDS.sessionOakEnhanced;
  const enhancedVisitId = SYNTHETIC_IDS.visitOakEnhanced;
  const delegationId = SYNTHETIC_IDS.delegationJordanActive;
  // P2-093c: token typed explicitly by the test (no product prefill).
  const opaqueToken = SEED_QR_OPAQUE_TOKEN_JORDAN;

  it('denial MODE_NOT_ENHANCED on Standard session; validate×2 active; reserve→commit; physical if ready', async () => {
    if (!apiUp) {
      console.log(`SKIP Enhanced live integration — ${BASE}/health unreachable`);
      return;
    }
    verifier = await actorAuth(SYNTHETIC_IDS.userOakVerifier);

    // --- Denial first while grant still active ---
    const stamp = Date.now();
    const standard = await apiReq(
      'POST',
      '/v1/sessions',
      SYNTHETIC_IDS.userOakRcc,
      `enh-denial-sess-${stamp}`,
      {
        schoolId,
        schoolDate: await nextUnusedSchoolDate(pickup),
        mode: 'STANDARD',
        policyRevision: 1,
      },
    );
    await apiReq(
      'POST',
      `/v1/sessions/${standard.sessionId}/start`,
      SYNTHETIC_IDS.userOakRcc,
      `enh-denial-start-${stamp}`,
      { expectedVersion: standard.version },
    );
    let denied = false;
    try {
      await reserveRelease(
        pickup,
        delegationId,
        {
          studentId: SYNTHETIC_IDS.studentJordan,
          sessionId: standard.sessionId,
          // P2-131t2: authorizationRevision omitted (P2-120f; never guessed).
          edgeEpoch: 1,
          // P2-059a: omit visitId → 422 VISIT_REQUIRED (before MODE_NOT_ENHANCED).
        },
        newIdempotencyKey('enh-denial-reserve'),
      );
    } catch (e) {
      denied = true;
      assert.ok(e instanceof ApiClientError);
      assert.equal((e as ApiClientError).code, 'VISIT_REQUIRED');
    }
    assert.equal(denied, true, 'expected VISIT_REQUIRED when reserving without visitId');

    // --- Happy path: validate ≠ consume ---
    const v1 = await validateQrPresentation(
      pickup,
      { opaqueToken, visitId: enhancedVisitId },
      newIdempotencyKey('enh-val-1'),
    );
    assert.equal(v1.valid, true, JSON.stringify(v1));
    assert.equal(v1.consumed, false);
    assert.equal(v1.delegationId, delegationId);
    assert.equal(v1.studentId, SYNTHETIC_IDS.studentJordan);

    const v2 = await validateQrPresentation(
      verifier,
      { opaqueToken, visitId: enhancedVisitId },
      newIdempotencyKey('enh-val-2'),
    );
    assert.equal(v2.valid, true, 'second validate must still succeed (validate ≠ consume)');
    assert.equal(v2.consumed, false);

    // P2-120g C4: send the revision the server reported, never a guessed `?? 1`.
    const observedRevision = knownAuthorizationRevision(v1);
    assert.equal(typeof observedRevision, 'number', `valid validate must carry a revision: ${JSON.stringify(v1)}`);
    const reserved = await reserveRelease(
      pickup,
      delegationId,
      {
        studentId: SYNTHETIC_IDS.studentJordan,
        sessionId: enhancedSessionId,
        authorizationRevision: observedRevision!,
        edgeEpoch: 1,
        visitId: enhancedVisitId,
      },
      newIdempotencyKey('enh-reserve'),
    );
    assert.ok(reserved.reservationId);
    assert.equal(reserved.releaseCommitId, null);

    const committed = await commitConsumption(
      pickup,
      delegationId,
      { reservationId: reserved.reservationId },
      newIdempotencyKey('enh-commit'),
    );
    assert.ok(committed.releaseCommitId);
    assert.equal(committed.delegationState, 'consumed');

    // Physical handoff is separate from consume. Only run if a ready dismissal exists.
    const listed = await listDismissals(pickup, enhancedSessionId);
    const jordanReady = listed.dismissals.find(
      (d) =>
        d.studentId === SYNTHETIC_IDS.studentJordan &&
        (d.state === 'ready_for_pickup' || d.state === 'release_authorized'),
    );
    if (jordanReady?.visitId) {
      // P2-127t: the driver step sends the recorded delegate grant (validate delegationId),
      // built by the same helper the panel uses. A refusal is a test failure, not a note.
      const req = buildDriverVerificationRequest(v1);
      assert.ok(req.ok, 'driver verification request must build from a valid validate result');
      assert.equal(req.body.driverPersonId, delegationId);
      // Negative: a person who is not the recorded party is refused (422), nothing recorded.
      await assert.rejects(
        recordDriverVerification(
          verifier,
          jordanReady.visitId,
          { ...req.body, driverPersonId: SYNTHETIC_IDS.userOakVerifier },
          newIdempotencyKey('enh-driver-ver-wrong'),
        ),
        (e: unknown) =>
          e instanceof ApiClientError && e.status === 422 && e.code === 'DRIVER_PERSON_MISMATCH',
      );
      const ver = await recordDriverVerification(
        verifier,
        jordanReady.visitId,
        req.body,
        newIdempotencyKey('enh-driver-ver'),
      );
      assert.ok(ver.verificationId);
      assert.equal(ver.driverPersonId, delegationId);
      let d = jordanReady;
      if (d.state === 'ready_for_pickup') {
        d = await authorizeHandoff(
          pickup,
          d.dismissalId,
          { expectedVersion: d.version, visitId: d.visitId },
          newIdempotencyKey('enh-hand'),
        );
      }
      if (d.state === 'release_authorized' && d.releaseCommitId) {
        d = await confirmPhysicalHandoff(
          pickup,
          d.dismissalId,
          { expectedVersion: d.version, releaseCommitId: d.releaseCommitId },
          newIdempotencyKey('enh-phys'),
        );
        assert.equal(d.state, 'handed_over');
      }
    } else {
      console.log(
        'NOTE: no ready Jordan dismissal on Enhanced session after consume — physical confirm skipped (consume ≠ physical; readiness=simulated).',
      );
    }
  });

  it('P2-093e: after the delegate handoff, the guardian panel view from SERVER data is the neutral delegate note', async () => {
    if (!apiUp) return;
    const listed = await listDismissals(pickup, enhancedSessionId);
    const dis =
      listed.dismissals.find((x) => x.studentId === SYNTHETIC_IDS.studentJordan && x.visitId === enhancedVisitId) ?? null;
    assert.ok(dis, 'Jordan dismissal on the Enhanced visit');
    // Same GET the panel makes on mount; only partyRecorded is used.
    const g = await listVisitStudentGuardians(pickup, enhancedVisitId, SYNTHETIC_IDS.studentJordan);
    const progress = { ...EMPTY_GUARDIAN_PICKUP, partyRecorded: g.partyRecorded };
    const ctx = { blocked: null, dismissal: dis, busy: false, nowMs: Date.now(), visitId: enhancedVisitId };
    const view = guardianPanelView(progress, ctx);
    // Pre-fix inference (state only, no party check) — shown for contrast in the evidence log.
    const stateOnlyWouldMarkDone =
      dis!.state === 'handed_over' || (dis!.state === 'release_authorized' && Boolean(dis!.releaseCommitId));
    console.log(
      `P2093E_LIVE ${JSON.stringify({
        dismissalState: dis!.state,
        hasReleaseCommitId: Boolean(dis!.releaseCommitId),
        partyRecorded: g.partyRecorded,
        viewKind: view.kind,
        doneSteps: GUARDIAN_PICKUP_STEPS.filter((s) => guardianStepDone(s, progress, dis)),
        recover: recoverGuardianStep(dis, enhancedVisitId, null, g.partyRecorded),
        stateOnlyWouldMarkDone,
      })}`,
    );
    assert.ok(['release_authorized', 'handed_over'].includes(dis!.state), `state ${dis!.state}`);
    assert.equal(stateOnlyWouldMarkDone, true, 'this is the O-5 scenario');
    assert.equal(g.partyRecorded, 'delegate');
    assert.deepEqual(view, { kind: 'delegate', note: GUARDIAN_PICKUP_DELEGATE_NOTE });
    assert.deepEqual(GUARDIAN_PICKUP_STEPS.filter((s) => guardianStepDone(s, progress, dis)), []);
    assert.equal(recoverGuardianStep(dis, enhancedVisitId, null, g.partyRecorded), null);
  });
});


describe('teacher-web live guardian arrival (P2-077 / P2-077b)', () => {
  it('lists guardians on seeded Enhanced visit (names only; Casey See office)', async () => {
    if (!apiUp) {
      console.log(`SKIP guardian-arrival live — ${BASE}/health unreachable`);
      return;
    }
    const verifier = await actorAuth(SYNTHETIC_IDS.userOakVerifier);
    const listed = await listVisitStudentGuardians(
      verifier,
      SYNTHETIC_IDS.visitOakEnhanced,
      SYNTHETIC_IDS.studentJordan,
    );
    assert.equal(listed.studentId, SYNTHETIC_IDS.studentJordan);
    assert.ok(listed.guardians.length >= 2);
    for (const g of listed.guardians) {
      assert.ok(g.displayName.length > 0);
      assert.equal('restrictionDetail' in g, false);
      assert.equal('email' in g, false);
    }
    const casey = listed.guardians.find(
      (g) => g.guardianUserId === SYNTHETIC_IDS.userOakGuardianCasey,
    );
    assert.ok(casey);
    assert.equal(casey!.restricted, true);
    assert.equal(casey!.confirmable, false);
    assert.equal(casey!.displayHint, 'See office');
    assert.equal(guardianShowsSeeOffice(casey!), true);
    assert.equal(guardianMayConfirm(casey!), false);
  });

  it('fresh visit: list → confirm Avery → arrivalConfirmed; flags stay false', async () => {
    if (!apiUp) return;
    const verifier = await actorAuth(SYNTHETIC_IDS.userOakVerifier);
    const stamp = Date.now();

    const session = await apiReq(
      'POST',
      '/v1/sessions',
      SYNTHETIC_IDS.userOakRcc,
      `ga-sess-${stamp}`,
      { schoolId, schoolDate: await nextUnusedSchoolDate(pickup), mode: 'STANDARD', policyRevision: 1 },
    );
    await apiReq(
      'POST',
      `/v1/sessions/${session.sessionId}/start`,
      SYNTHETIC_IDS.userOakRcc,
      `ga-start-${stamp}`,
      { expectedVersion: session.version },
    );
    const visit = await apiReq(
      'POST',
      '/v1/visits',
      SYNTHETIC_IDS.userOakRcc,
      `ga-visit-${stamp}`,
      {
        sessionId: session.sessionId,
        laneId: 'lane-ga',
        vehicleId: SYNTHETIC_IDS.vehicleOak,
        studentIds: [SYNTHETIC_IDS.studentJordan],
        queueImmediately: true,
      },
    );
    const batch = await apiReq(
      'POST',
      '/v1/batches',
      SYNTHETIC_IDS.userOakRcc,
      `ga-batch-${stamp}`,
      { sessionId: session.sessionId, laneId: 'lane-ga', visitIds: [visit.visitId] },
    );
    const locked = await apiReq(
      'POST',
      `/v1/batches/${batch.batchId}/lock`,
      SYNTHETIC_IDS.userOakRcc,
      `ga-lock-${stamp}`,
      { expectedVersion: batch.version, physicalOrderConfirmed: true },
    );
    await apiReq(
      'POST',
      `/v1/batches/${batch.batchId}/stage`,
      SYNTHETIC_IDS.userOakRcc,
      `ga-stage-${stamp}`,
      { expectedVersion: locked.version, studentIds: [SYNTHETIC_IDS.studentJordan] },
    );

    const listed = await listVisitStudentGuardians(
      verifier,
      visit.visitId,
      SYNTHETIC_IDS.studentJordan,
    );
    assert.equal(listed.partyRecorded, 'none');
    const avery = listed.guardians.find(
      (g) => g.guardianUserId === SYNTHETIC_IDS.userOakGuardianAvery,
    );
    assert.ok(avery);
    assert.equal(avery!.confirmable, true);
    assert.equal(guardianMayConfirm(avery!), true);

    const confirmed = await confirmGuardianArrival(verifier, visit.visitId, {
      studentId: SYNTHETIC_IDS.studentJordan,
      guardianUserId: SYNTHETIC_IDS.userOakGuardianAvery,
    });
    assert.equal(arrivalGrantsNoAuthority(confirmed), true);
    assert.equal(arrivalEnablesHandoff(confirmed), false);
    assert.equal(arrivalClearsHolds(confirmed), false);
    assert.equal(confirmed.created, true);
    assert.equal(confirmed.confirmsHandoff, false);
    assert.equal(confirmed.clearsHolds, false);
    assert.equal(confirmed.visitParty.delegationId, null);

    const after = await listVisitStudentGuardians(
      verifier,
      visit.visitId,
      SYNTHETIC_IDS.studentJordan,
    );
    assert.equal(after.partyRecorded, 'guardian');
    const averyAfter = after.guardians.find(
      (g) => g.guardianUserId === SYNTHETIC_IDS.userOakGuardianAvery,
    );
    assert.ok(averyAfter);
    assert.equal(averyAfter!.arrivalConfirmed, true);

    const again = await confirmGuardianArrival(verifier, visit.visitId, {
      studentId: SYNTHETIC_IDS.studentJordan,
      guardianUserId: SYNTHETIC_IDS.userOakGuardianAvery,
    });
    assert.equal(again.created, false);

    // Casey restricted → PICKUP_RESTRICTED / See office (party is Avery so may be CONFLICT first)
    try {
      await confirmGuardianArrival(verifier, visit.visitId, {
        studentId: SYNTHETIC_IDS.studentJordan,
        guardianUserId: SYNTHETIC_IDS.userOakGuardianCasey,
      });
      assert.fail('expected Casey confirm to fail');
    } catch (e) {
      assert.ok(e instanceof ApiClientError);
      assert.ok(
        ['PICKUP_RESTRICTED', 'VISIT_PARTY_CONFLICT'].includes(e.code),
        e.code,
      );
      if (e.code === 'PICKUP_RESTRICTED') {
        const msg = formatGuardianArrivalError(e.code, e.message);
        assert.ok(msg.startsWith(GUARDIAN_ARRIVAL_SEE_OFFICE), msg);
        assert.match(msg, /Nothing was recorded\./);
      }
    }
  });

  it('classroom_staff cannot list guardians (403 ROLE_DENIED)', async () => {
    if (!apiUp) return;
    try {
      await listVisitStudentGuardians(
        teacher,
        SYNTHETIC_IDS.visitOakEnhanced,
        SYNTHETIC_IDS.studentJordan,
      );
      assert.fail('expected ROLE_DENIED');
    } catch (e) {
      assert.ok(e instanceof ApiClientError);
      assert.equal(e.status, 403);
      assert.equal(e.code, 'ROLE_DENIED');
    }
  });
});

describe('teacher-web live pickup school scope (P2-085t, Pine actor vs Oak data)', () => {
  const PINE = SYNTHETIC_IDS.schoolPine;
  async function pineAuth(): Promise<ActorAuth> {
    return { actorId: SYNTHETIC_IDS.userPineRcc, schoolId: PINE, accessToken: await tokenFor(SYNTHETIC_IDS.userPineRcc) };
  }
  async function codeOf(p: Promise<unknown>): Promise<{ ok: boolean; status?: number; code?: string; value?: unknown }> {
    try {
      return { ok: true, value: await p };
    } catch (e) {
      if (e instanceof ApiClientError) return { ok: false, status: e.status, code: e.code };
      throw e;
    }
  }

  it('Pine /v1/me is Pine; Pine sessions/visits never include Oak; helper yields no prefill', async () => {
    if (!apiUp) return;
    const pine = await pineAuth();
    const me = await getMe(pine);
    assert.equal(me.actorId, SYNTHETIC_IDS.userPineRcc);
    assert.ok(me.memberships.some((m) => m.schoolId === PINE));
    const { sessions } = await listSessions(pine);
    assert.ok(sessions.every((s) => s.schoolId === PINE), 'Pine sessions list must be Pine-only');
    assert.ok(!sessions.some((s) => s.sessionId === SYNTHETIC_IDS.sessionOakEnhanced));
    const seen: VisitDto[] = [];
    for (const s of sessions) seen.push(...(await listVisits(pine, s.sessionId)).visits);
    assert.ok(!seen.some((v) => v.visitId === SYNTHETIC_IDS.visitOakEnhanced));
    assert.notEqual(pickEnhancedVisitId(seen, PINE), SYNTHETIC_IDS.visitOakEnhanced);
    assert.equal(devDemoQrToken(PINE), '');
    console.log(`P2-085t Pine sessions=${sessions.length} visits=${seen.length} picked='${pickEnhancedVisitId(seen, PINE)}'`);
  });

  it('Pine reading Oak Enhanced session visits is denied (no Oak rows)', async () => {
    if (!apiUp) return;
    const r = await codeOf(listVisits(await pineAuth(), SYNTHETIC_IDS.sessionOakEnhanced));
    console.log(`P2-085t Pine listVisits(Oak session) -> ${JSON.stringify({ ok: r.ok, status: r.status, code: r.code })}`);
    if (r.ok) {
      const visits = (r.value as { visits: VisitDto[] }).visits;
      assert.deepEqual(visitsForSchool(visits, PINE).filter((v) => v.visitId === SYNTHETIC_IDS.visitOakEnhanced), []);
    } else {
      assert.ok(r.status === 403 || r.status === 404, `unexpected ${r.status}`);
    }
  });

  it('Pine validating the Oak Jordan QR (X-School-Id Pine) -> valid:false WRONG_SCOPE; honest copy', async () => {
    if (!apiUp) return;
    const r = await codeOf(
      validateQrPresentation(
        await pineAuth(),
        { opaqueToken: SEED_QR_OPAQUE_TOKEN_JORDAN, visitId: SYNTHETIC_IDS.visitOakEnhanced },
        newIdempotencyKey(),
      ),
    );
    console.log(`P2-085t Pine validate(Oak QR) -> ${JSON.stringify({ ok: r.ok, status: r.status, code: r.code, value: r.value })}`);
    assert.equal(r.ok, true);
    const v = r.value as { valid: boolean; reasonCode: string; studentId: string | null; delegationId: string | null };
    assert.equal(v.valid, false);
    assert.equal(v.reasonCode, 'WRONG_SCOPE');
    assert.equal(v.studentId, null);
    assert.equal(v.delegationId, null);
    // P2-112t2: exact neutral copy, server message never shown.
    assert.match(formatEnhancedDenial(v.reasonCode, (v as { message?: string }).message), /^Not valid for this visit — not verified, nothing recorded$/);
  });

  it('Pine token claiming X-School-Id Oak -> 403 CROSS_SCHOOL_DENIED; honest copy', async () => {
    if (!apiUp) return;
    const pineAsOak: ActorAuth = { ...(await pineAuth()), schoolId: SYNTHETIC_IDS.schoolOak };
    const r = await codeOf(listVisits(pineAsOak, SYNTHETIC_IDS.sessionOakEnhanced));
    console.log(`P2-085t Pine as Oak listVisits -> ${JSON.stringify({ ok: r.ok, status: r.status, code: r.code })}`);
    assert.equal(r.ok, false);
    assert.equal(r.status, 403);
    assert.equal(r.code, 'CROSS_SCHOOL_DENIED');
    assert.match(formatEnhancedDenial(r.code!, ''), /not a member of the selected school \(X-School-Id\).*Nothing was recorded/);
  });
});
