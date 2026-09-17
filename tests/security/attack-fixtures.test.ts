/**
 * W1-020 / RG-003 attack fixtures:
 * replay, scope confusion, role escalation, stale authorization.
 * Also exercises @rideguard/domain authorization fail-closed paths.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { transitionAuthorization } from '../../packages/domain/src/states/authorization.ts';
import { transitionStudentDismissal } from '../../packages/domain/src/states/studentDismissal.ts';
import { transitionSignalCommand } from '../../packages/domain/src/states/signalCommand.ts';
import type { TransitionContext } from '../../packages/domain/src/types.ts';
import {
  advanceClock,
  commitRelease,
  confirmPhysicalHandoff,
  createStore,
  putGrant,
  reserveRelease,
  revokeGrant,
  validatePresentation,
  type Grant,
} from './qr-reservation-protocol.ts';

function baseCtx(overrides: Partial<TransitionContext> = {}): TransitionContext {
  return {
    tenantId: 'tenant-synth-1',
    schoolId: 'school-oak',
    sessionId: 'session-2026-09-17',
    actorId: 'actor-staff-1',
    expectedVersion: 1,
    currentVersion: 1,
    idempotencyKey: 'idem-sec-1',
    mode: 'ENHANCED_SECURITY',
    associatedWithVisit: true,
    hasReleaseHold: false,
    driverVerified: true,
    authorizationValid: true,
    controllerEpoch: 1,
    activeControllerEpoch: 1,
    commandExpired: false,
    ...overrides,
    expectedVersion: overrides.expectedVersion ?? overrides.currentVersion ?? 1,
    currentVersion: overrides.currentVersion ?? 1,
  };
}

function seedActiveGrant(overrides: Partial<Grant> = {}): { store: ReturnType<typeof createStore>; grant: Grant } {
  const store = createStore(1_000_000, 1);
  const grant: Grant = {
    grantId: 'grant-1',
    studentId: 'student-alice',
    schoolId: 'school-oak',
    sessionId: 'session-oak-1',
    authorizationRevision: 3,
    state: 'active',
    presentationTokenHash: 'tok-hash-abc',
    presentationExpiresAtMs: 1_000_000 + 60_000,
    ...overrides,
  };
  putGrant(store, grant);
  return { store, grant };
}

describe('AB-01 QR/auth replay', () => {
  it('validation does not consume; second consume denied', () => {
    const { store, grant } = seedActiveGrant();
    const v1 = validatePresentation(store, {
      role: 'enhanced_verifier',
      tokenHash: grant.presentationTokenHash,
      schoolId: grant.schoolId,
      sessionId: grant.sessionId,
    });
    assert.equal(v1.ok, true);
    const v2 = validatePresentation(store, {
      role: 'enhanced_verifier',
      tokenHash: grant.presentationTokenHash,
      schoolId: grant.schoolId,
      sessionId: grant.sessionId,
    });
    assert.equal(v2.ok, true);
    assert.equal(store.grants.get(grant.grantId)!.state, 'active');

    const res = reserveRelease(store, {
      role: 'pickup_staff',
      grantId: grant.grantId,
      visitId: 'visit-1',
      schoolId: grant.schoolId,
      sessionId: grant.sessionId,
      authorizationRevision: 3,
      edgeEpoch: 1,
      idempotencyKey: 'idem-commit-1',
    });
    assert.equal(res.ok, true);
    if (!res.ok) return;

    const c1 = commitRelease(store, {
      role: 'pickup_staff',
      reservationId: res.value.reservationId,
      schoolId: grant.schoolId,
      idempotencyKey: 'idem-commit-1',
    });
    assert.equal(c1.ok, true);

    const c2 = commitRelease(store, {
      role: 'pickup_staff',
      reservationId: res.value.reservationId,
      schoolId: grant.schoolId,
      idempotencyKey: 'idem-commit-2',
    });
    assert.equal(c2.ok, false);
    if (!c2.ok) assert.equal(c2.code, 'ALREADY_CONSUMED');
  });

  it('idempotent replay of same idempotency key returns same releaseCommitId', () => {
    const { store, grant } = seedActiveGrant();
    const res = reserveRelease(store, {
      role: 'pickup_staff',
      grantId: grant.grantId,
      visitId: 'visit-1',
      schoolId: grant.schoolId,
      sessionId: grant.sessionId,
      authorizationRevision: 3,
      edgeEpoch: 1,
      idempotencyKey: 'idem-same',
    });
    assert.equal(res.ok, true);
    if (!res.ok) return;
    const a = commitRelease(store, {
      role: 'pickup_staff',
      reservationId: res.value.reservationId,
      schoolId: grant.schoolId,
      idempotencyKey: 'idem-same',
    });
    const b = commitRelease(store, {
      role: 'pickup_staff',
      reservationId: res.value.reservationId,
      schoolId: grant.schoolId,
      idempotencyKey: 'idem-same',
    });
    assert.equal(a.ok, true);
    assert.equal(b.ok, true);
    if (a.ok && b.ok) assert.equal(a.value.releaseCommitId, b.value.releaseCommitId);
  });

  it('domain INV-02 rejects duplicate consume', () => {
    const first = transitionAuthorization('active', 'consume', baseCtx());
    assert.equal(first.ok, true);
    const second = transitionAuthorization(
      'consumed',
      'consume',
      baseCtx({ currentVersion: 2, expectedVersion: 2 }),
    );
    assert.equal(second.ok, false);
    if (!second.ok) assert.equal(second.code, 'ALREADY_CONSUMED');
  });
});

describe('AB-02 scope confusion (cross-school)', () => {
  it('validate rejects wrong school', () => {
    const { store, grant } = seedActiveGrant();
    const r = validatePresentation(store, {
      role: 'enhanced_verifier',
      tokenHash: grant.presentationTokenHash,
      schoolId: 'school-pine',
      sessionId: grant.sessionId,
    });
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.code, 'WRONG_SCOPE');
  });

  it('reserve rejects wrong session school boundary', () => {
    const { store, grant } = seedActiveGrant();
    const r = reserveRelease(store, {
      role: 'pickup_staff',
      grantId: grant.grantId,
      visitId: 'visit-1',
      schoolId: 'school-pine',
      sessionId: grant.sessionId,
      authorizationRevision: 3,
      edgeEpoch: 1,
      idempotencyKey: 'idem-xschool',
    });
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.code, 'WRONG_SCOPE');
  });

  it('physical handoff rejects commit from other school id', () => {
    const { store, grant } = seedActiveGrant();
    const res = reserveRelease(store, {
      role: 'pickup_staff',
      grantId: grant.grantId,
      visitId: 'visit-1',
      schoolId: grant.schoolId,
      sessionId: grant.sessionId,
      authorizationRevision: 3,
      edgeEpoch: 1,
      idempotencyKey: 'idem-hand',
    });
    assert.equal(res.ok, true);
    if (!res.ok) return;
    const c = commitRelease(store, {
      role: 'pickup_staff',
      reservationId: res.value.reservationId,
      schoolId: grant.schoolId,
      idempotencyKey: 'idem-hand',
    });
    assert.equal(c.ok, true);
    if (!c.ok) return;
    const h = confirmPhysicalHandoff(store, {
      role: 'pickup_staff',
      releaseCommitId: c.value.releaseCommitId,
      schoolId: 'school-pine',
    });
    assert.equal(h.ok, false);
    if (!h.ok) assert.equal(h.code, 'WRONG_SCOPE');
  });
});

describe('AB-03 role escalation', () => {
  it('classroom_staff cannot validate QR', () => {
    const { store, grant } = seedActiveGrant();
    const r = validatePresentation(store, {
      role: 'classroom_staff',
      tokenHash: grant.presentationTokenHash,
      schoolId: grant.schoolId,
      sessionId: grant.sessionId,
    });
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.code, 'ROLE_DENIED');
  });

  it('guardian cannot commit release', () => {
    const { store, grant } = seedActiveGrant();
    const r = reserveRelease(store, {
      role: 'guardian',
      grantId: grant.grantId,
      visitId: 'visit-1',
      schoolId: grant.schoolId,
      sessionId: grant.sessionId,
      authorizationRevision: 3,
      edgeEpoch: 1,
      idempotencyKey: 'idem-guard',
    });
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.code, 'ROLE_DENIED');
  });

  it('device_adapter cannot confirm physical handoff', () => {
    const { store } = seedActiveGrant();
    // plant a fake commit id mapping by committing properly first as pickup
    const { store: s2, grant } = seedActiveGrant({ grantId: 'grant-2', presentationTokenHash: 'tok-2' });
    const res = reserveRelease(s2, {
      role: 'pickup_staff',
      grantId: grant.grantId,
      visitId: 'visit-1',
      schoolId: grant.schoolId,
      sessionId: grant.sessionId,
      authorizationRevision: 3,
      edgeEpoch: 1,
      idempotencyKey: 'idem-dev',
    });
    assert.equal(res.ok, true);
    if (!res.ok) return;
    const c = commitRelease(s2, {
      role: 'pickup_staff',
      reservationId: res.value.reservationId,
      schoolId: grant.schoolId,
      idempotencyKey: 'idem-dev',
    });
    assert.equal(c.ok, true);
    if (!c.ok) return;
    const h = confirmPhysicalHandoff(s2, {
      role: 'device_adapter',
      releaseCommitId: c.value.releaseCommitId,
      schoolId: grant.schoolId,
    });
    assert.equal(h.ok, false);
    if (!h.ok) assert.equal(h.code, 'ROLE_DENIED');
    void store;
  });

  it('rcc_operator is not allowed to validate QR in this matrix', () => {
    const { store, grant } = seedActiveGrant();
    const r = validatePresentation(store, {
      role: 'rcc_operator',
      tokenHash: grant.presentationTokenHash,
      schoolId: grant.schoolId,
      sessionId: grant.sessionId,
    });
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.code, 'ROLE_DENIED');
  });
});

describe('AB-04 stale authorization', () => {
  it('revoked grant cannot be committed', () => {
    const { store, grant } = seedActiveGrant();
    const res = reserveRelease(store, {
      role: 'pickup_staff',
      grantId: grant.grantId,
      visitId: 'visit-1',
      schoolId: grant.schoolId,
      sessionId: grant.sessionId,
      authorizationRevision: 3,
      edgeEpoch: 1,
      idempotencyKey: 'idem-rev',
    });
    assert.equal(res.ok, true);
    if (!res.ok) return;
    const rev = revokeGrant(store, grant.grantId);
    assert.equal(rev.ok, true);
    const c = commitRelease(store, {
      role: 'pickup_staff',
      reservationId: res.value.reservationId,
      schoolId: grant.schoolId,
      idempotencyKey: 'idem-rev',
    });
    assert.equal(c.ok, false);
    if (!c.ok) assert.equal(c.code, 'GRANT_REVOKED');
  });

  it('expired presentation denied', () => {
    const { store, grant } = seedActiveGrant();
    advanceClock(store, 120_000);
    const r = validatePresentation(store, {
      role: 'enhanced_verifier',
      tokenHash: grant.presentationTokenHash,
      schoolId: grant.schoolId,
      sessionId: grant.sessionId,
    });
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.code, 'QR_EXPIRED');
  });

  it('stale authorization revision denied at reserve', () => {
    const { store, grant } = seedActiveGrant();
    const r = reserveRelease(store, {
      role: 'pickup_staff',
      grantId: grant.grantId,
      visitId: 'visit-1',
      schoolId: grant.schoolId,
      sessionId: grant.sessionId,
      authorizationRevision: 2, // stale vs grant rev 3
      edgeEpoch: 1,
      idempotencyKey: 'idem-stale-rev',
    });
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.code, 'STALE_AUTHORIZATION');
  });

  it('stale edge epoch denied', () => {
    const { store, grant } = seedActiveGrant();
    const r = reserveRelease(store, {
      role: 'pickup_staff',
      grantId: grant.grantId,
      visitId: 'visit-1',
      schoolId: grant.schoolId,
      sessionId: grant.sessionId,
      authorizationRevision: 3,
      edgeEpoch: 0,
      idempotencyKey: 'idem-epoch',
    });
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.code, 'STALE_EPOCH');
  });

  it('domain rejects consume on revoked + Enhanced release without authz', () => {
    const revoked = transitionAuthorization('revoked', 'consume', baseCtx());
    assert.equal(revoked.ok, false);
    if (!revoked.ok) assert.equal(revoked.code, 'GRANT_REVOKED');

    const denied = transitionStudentDismissal('ready_for_pickup', 'authorize_release', baseCtx({
      authorizationValid: false,
      driverVerified: true,
    }));
    assert.equal(denied.ok, false);
    if (!denied.ok) assert.equal(denied.code, 'AUTHORIZATION_INVALID');
  });

  it('domain signal stale epoch / expired command fail closed', () => {
    const stale = transitionSignalCommand('proposed', 'dispatch', baseCtx({
      controllerEpoch: 1,
      activeControllerEpoch: 2,
    }));
    assert.equal(stale.ok, false);
    if (!stale.ok) assert.equal(stale.code, 'STALE_EPOCH');

    const exp = transitionSignalCommand('proposed', 'dispatch', baseCtx({ commandExpired: true }));
    assert.equal(exp.ok, false);
    if (!exp.ok) assert.equal(exp.code, 'COMMAND_EXPIRED');
  });
});

describe('INV-06 electronic auth ≠ physical handoff', () => {
  it('commit alone does not record physical handoff', () => {
    const { store, grant } = seedActiveGrant();
    const res = reserveRelease(store, {
      role: 'pickup_staff',
      grantId: grant.grantId,
      visitId: 'visit-1',
      schoolId: grant.schoolId,
      sessionId: grant.sessionId,
      authorizationRevision: 3,
      edgeEpoch: 1,
      idempotencyKey: 'idem-phys',
    });
    assert.equal(res.ok, true);
    if (!res.ok) return;
    const c = commitRelease(store, {
      role: 'pickup_staff',
      reservationId: res.value.reservationId,
      schoolId: grant.schoolId,
      idempotencyKey: 'idem-phys',
    });
    assert.equal(c.ok, true);
    if (!c.ok) return;
    assert.equal(store.physicalHandoffs.has(c.value.releaseCommitId), false);
    const h = confirmPhysicalHandoff(store, {
      role: 'pickup_staff',
      releaseCommitId: c.value.releaseCommitId,
      schoolId: grant.schoolId,
    });
    assert.equal(h.ok, true);
    assert.equal(store.physicalHandoffs.has(c.value.releaseCommitId), true);
  });
});
