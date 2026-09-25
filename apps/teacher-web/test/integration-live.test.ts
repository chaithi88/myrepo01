/**
 * Live integration against running cloud-api (skips if /health unreachable).
 * Exercises Standard path: ack → ready → handoff → confirm-physical-handoff
 * plus hold and retain against real W1-012 routes.
 */
import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { SYNTHETIC_IDS } from '../src/lib/actors';
import {
  acknowledgeStaging,
  authorizeHandoff,
  commitConsumption,
  confirmPhysicalHandoff,
  getApiBaseUrl,
  getHealth,
  getMe,
  holdDismissal,
  listDismissals,
  markReady,
  recordDriverVerification,
  reserveRelease,
  retainDismissal,
  validateQrPresentation,
  ApiClientError,
} from '../src/lib/api';
import { newIdempotencyKey } from '../src/lib/idempotency';
import { mintDemoToken } from '../src/lib/mintDemoToken';
import type { ActorAuth } from '../src/lib/api';

const BASE = getApiBaseUrl();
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

before(async () => {
  teacher = await actorAuth(SYNTHETIC_IDS.userOakTeacher);
  pickup = await actorAuth(SYNTHETIC_IDS.userOakRcc);
  try {
    const h = await getHealth();
    apiUp = Boolean(h.ok);
  } catch {
    apiUp = false;
  }
});

describe('teacher-web live Standard path (requires cloud-api)', () => {
  it('skips cleanly when API is down', async () => {
    if (!apiUp) {
      console.log(`SKIP live integration — ${BASE}/health unreachable`);
      return;
    }
    assert.ok(apiUp);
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
      schoolDate: '2026-09-17',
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
      studentIds: [SYNTHETIC_IDS.studentBob],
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
      { expectedVersion: locked.version, studentIds: [SYNTHETIC_IDS.studentBob] },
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
        schoolDate: '2026-09-17',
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
  const opaqueToken = SYNTHETIC_IDS.qrOpaqueTokenJordan;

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
        schoolDate: '2026-09-17',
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
          authorizationRevision: 1,
          edgeEpoch: 1,
          // omit visitId so MODE_NOT_ENHANCED is evaluated (visit is Enhanced-session-scoped)
        },
        newIdempotencyKey('enh-denial-reserve'),
      );
    } catch (e) {
      denied = true;
      assert.ok(e instanceof ApiClientError);
      assert.equal((e as ApiClientError).code, 'MODE_NOT_ENHANCED');
    }
    assert.equal(denied, true, 'expected MODE_NOT_ENHANCED when reserving on Standard session');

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

    const reserved = await reserveRelease(
      pickup,
      delegationId,
      {
        studentId: SYNTHETIC_IDS.studentJordan,
        sessionId: enhancedSessionId,
        authorizationRevision: v1.authorizationRevision ?? 1,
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
      try {
        await recordDriverVerification(
          verifier,
          jordanReady.visitId,
          {
            driverPersonId: 'delegate-pat-synthetic',
            approvedMethod: 'staff_visual_id_check',
            authorizationRevision: v1.authorizationRevision ?? 1,
          },
          newIdempotencyKey('enh-driver-ver'),
        );
      } catch (e) {
        console.log('driver verification note', e instanceof ApiClientError ? e.code : e);
      }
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
});
