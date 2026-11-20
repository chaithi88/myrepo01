import { describe, it, mock, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  ApiClientError,
  commitConsumption,
  recordDriverVerification,
  reserveRelease,
  validateQrPresentation,
} from '../src/lib/api';
import { SYNTHETIC_IDS } from '../src/lib/actors';
import { SEED_QR_OPAQUE_TOKEN_JORDAN } from './fixtures/seedQr';
import {
  authzConsequenceLabel,
  buildEnhancedChips,
  canReserveAndCommit,
  canUseEnhancedVerifierControls,
  canWriteDriverVerification,
  formatEnhancedDenial,
  mapValidateReasonToConsequence,
} from '../src/lib/enhanced-verification';

describe('enhanced verification helpers', () => {
  it('builds chips for validate → commit → physical without optimistic done', () => {
    const idle = buildEnhancedChips({
      qrValidated: false,
      driverVerified: false,
      releaseCommitPending: false,
      releaseCommitDone: false,
      physicalCompleted: false,
    });
    assert.equal(idle.find((c) => c.id === 'qr_validated')?.status, 'idle');

    const afterValidate = buildEnhancedChips({
      qrValidated: true,
      driverVerified: false,
      releaseCommitPending: false,
      releaseCommitDone: false,
      physicalCompleted: false,
    });
    assert.equal(afterValidate.find((c) => c.id === 'qr_validated')?.status, 'done');
    assert.equal(afterValidate.find((c) => c.id === 'release_commit_pending')?.status, 'idle');

    const pending = buildEnhancedChips({
      qrValidated: true,
      driverVerified: true,
      releaseCommitPending: true,
      releaseCommitDone: false,
      physicalCompleted: false,
    });
    assert.equal(pending.find((c) => c.id === 'driver_verified')?.status, 'done');
    assert.equal(pending.find((c) => c.id === 'release_commit_pending')?.status, 'pending');
    assert.equal(pending.find((c) => c.id === 'physical_completed')?.status, 'idle');
  });

  it('maps roles: verifier UI vs pickup reserve/commit vs verifier driver write', () => {
    assert.equal(canUseEnhancedVerifierControls(['enhanced_verifier']), true);
    assert.equal(canUseEnhancedVerifierControls(['pickup_staff']), true);
    assert.equal(canUseEnhancedVerifierControls(['classroom_staff']), false);
    assert.equal(canReserveAndCommit(['enhanced_verifier']), false);
    assert.equal(canReserveAndCommit(['pickup_staff']), true);
    assert.equal(canWriteDriverVerification(['enhanced_verifier']), true);
    assert.equal(canWriteDriverVerification(['pickup_staff']), false);
  });

  it('formats denials and classroom consequence labels', () => {
    assert.match(formatEnhancedDenial('MODE_NOT_ENHANCED', 'nope'), /Mode not Enhanced/);
    assert.match(formatEnhancedDenial('RESERVATION_EXPIRED', 'late'), /Reservation expired/);
    assert.match(formatEnhancedDenial('STALE_AUTHORIZATION', 'stale'), /Stale/);
    assert.equal(authzConsequenceLabel('pending'), 'Verification pending');
    assert.equal(mapValidateReasonToConsequence('GRANT_REVOKED', false, false), 'revoked');
    assert.equal(mapValidateReasonToConsequence(null, true, false), 'verified');
    assert.equal(mapValidateReasonToConsequence(null, false, true), 'consumed');
  });
});

describe('enhanced API client methods', () => {
  afterEach(() => {
    mock.restoreAll();
  });

  it('validateQrPresentation POSTs opaqueToken + visitId with idempotency (no consume)', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    mock.method(globalThis, 'fetch', async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response(
        JSON.stringify({
          valid: true,
          reasonCode: null,
          message: 'ok',
          delegationId: SYNTHETIC_IDS.delegationJordanActive,
          studentId: SYNTHETIC_IDS.studentJordan,
          state: 'active',
          authorizationRevision: 1,
          consumed: false,
          visitId: SYNTHETIC_IDS.visitOakEnhanced,
          sessionId: SYNTHETIC_IDS.sessionOakEnhanced,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const auth = { actorId: SYNTHETIC_IDS.userOakRcc, schoolId: SYNTHETIC_IDS.schoolOak, accessToken: 'eyJ.test.enh' };
    const res = await validateQrPresentation(
      auth,
      { opaqueToken: SEED_QR_OPAQUE_TOKEN_JORDAN, visitId: SYNTHETIC_IDS.visitOakEnhanced },
      'val-key-1',
    );
    assert.equal(res.valid, true);
    assert.equal(res.consumed, false);
    assert.ok(calls[0].url.includes('/v1/qr-presentations/validate'));
    const headers = calls[0].init?.headers as Record<string, string>;
    assert.equal(headers['idempotency-key'], 'val-key-1');
    assert.equal(JSON.parse(String(calls[0].init?.body)).opaqueToken, SEED_QR_OPAQUE_TOKEN_JORDAN);
  });

  it('reserveRelease and commitConsumption POST expected bodies', async () => {
    const calls: Array<{ url: string; body: unknown }> = [];
    mock.method(globalThis, 'fetch', async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      calls.push({ url: u, body });
      if (u.includes('reserve-release')) {
        return new Response(
          JSON.stringify({
            reservationId: 'res-1',
            delegationId: SYNTHETIC_IDS.delegationJordanActive,
            studentId: SYNTHETIC_IDS.studentJordan,
            visitId: SYNTHETIC_IDS.visitOakEnhanced,
            sessionId: SYNTHETIC_IDS.sessionOakEnhanced,
            authorizationRevision: 1,
            edgeEpoch: 1,
            expiresAt: '2099-01-01T00:00:00.000Z',
            releaseCommitId: null,
            replay: false,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          releaseCommitId: 'commit-1',
          reservationId: 'res-1',
          delegationId: SYNTHETIC_IDS.delegationJordanActive,
          studentId: SYNTHETIC_IDS.studentJordan,
          authorizationRevision: 1,
          delegationState: 'consumed',
          replay: false,
          staffAlertRecommended: false,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const auth = { actorId: SYNTHETIC_IDS.userOakRcc, schoolId: SYNTHETIC_IDS.schoolOak, accessToken: 'eyJ.test.enh' };
    const reserved = await reserveRelease(
      auth,
      SYNTHETIC_IDS.delegationJordanActive,
      {
        studentId: SYNTHETIC_IDS.studentJordan,
        sessionId: SYNTHETIC_IDS.sessionOakEnhanced,
        authorizationRevision: 1,
        edgeEpoch: 1,
        visitId: SYNTHETIC_IDS.visitOakEnhanced,
      },
      'res-key',
    );
    assert.equal(reserved.reservationId, 'res-1');
    assert.ok(calls[0].url.includes('/reserve-release'));

    const committed = await commitConsumption(
      auth,
      SYNTHETIC_IDS.delegationJordanActive,
      { reservationId: 'res-1' },
      'commit-key',
    );
    assert.equal(committed.releaseCommitId, 'commit-1');
    assert.equal(committed.delegationState, 'consumed');
    assert.ok(calls[1].url.includes('/commit-consumption'));
  });

  it('recordDriverVerification POSTs driver evidence fields', async () => {
    mock.method(globalThis, 'fetch', async (url: string | URL | Request, init?: RequestInit) => {
      assert.ok(String(url).includes('/driver-verifications'));
      const body = JSON.parse(String(init?.body));
      assert.equal(body.driverPersonId, SYNTHETIC_IDS.delegationJordanActive);
      assert.equal(body.approvedMethod, 'staff_visual_id_check');
      return new Response(
        JSON.stringify({
          verificationId: 'ver-1',
          visitId: SYNTHETIC_IDS.visitOakEnhanced,
          driverPersonId: SYNTHETIC_IDS.delegationJordanActive,
          approvedMethod: 'staff_visual_id_check',
          authorizationRevision: 1,
          evidenceReference: null,
          sessionMode: 'ENHANCED_SECURITY',
          inferredFromObservation: false,
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } },
      );
    });
    const auth = { actorId: SYNTHETIC_IDS.userOakVerifier, schoolId: SYNTHETIC_IDS.schoolOak, accessToken: 'eyJ.test.ver' };
    const res = await recordDriverVerification(
      auth,
      SYNTHETIC_IDS.visitOakEnhanced,
      {
        driverPersonId: SYNTHETIC_IDS.delegationJordanActive,
        approvedMethod: 'staff_visual_id_check',
        authorizationRevision: 1,
      },
      'ver-key',
    );
    assert.equal(res.verificationId, 'ver-1');
    assert.equal(res.inferredFromObservation, false);
  });

  it('ApiClientError surfaces Enhanced denial codes', () => {
    const err = new ApiClientError(409, {
      code: 'RESERVATION_EXPIRED',
      message: 'Reservation expired',
    });
    assert.equal(err.code, 'RESERVATION_EXPIRED');
    assert.equal(err.isConflict, true);
  });
});
