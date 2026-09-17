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
  confirmPhysicalHandoff,
  getApiBaseUrl,
  getHealth,
  getMe,
  holdDismissal,
  listDismissals,
  markReady,
  retainDismissal,
} from '../src/lib/api';
import { newIdempotencyKey } from '../src/lib/idempotency';

const BASE = getApiBaseUrl();
const schoolId = SYNTHETIC_IDS.schoolOak;
const teacher = { actorId: SYNTHETIC_IDS.userOakTeacher, schoolId };
const pickup = { actorId: SYNTHETIC_IDS.userOakRcc, schoolId };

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
      authorization: `Bearer ${actorId}`,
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

    dismissal = await holdDismissal(
      teacher,
      dismissal.dismissalId,
      { expectedVersion: dismissal.version, reason: 'W1-018 live hold' },
      newIdempotencyKey('it-hold'),
    );
    assert.equal(dismissal.state, 'held');
    assert.notEqual(dismissal.state, 'handed_over');

    dismissal = await retainDismissal(
      teacher,
      dismissal.dismissalId,
      {
        expectedVersion: dismissal.version,
        reason: 'W1-018 live retain — supervised leftover',
        responsibleStaffId: SYNTHETIC_IDS.userOakTeacher,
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
