import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  decideCommit,
  decideReserve,
  decideRevoke,
} from '../../packages/domain/src/states/releaseCommit.ts';

describe('releaseCommit protocol decisions (ADR-008)', () => {
  it('allows Enhanced reserve with matching revision/epoch', () => {
    const r = decideReserve({
      grantState: 'active',
      grantSchoolId: 'school-a',
      grantSessionSchoolOk: true,
      grantAuthorizationRevision: 2,
      requestSchoolId: 'school-a',
      requestAuthorizationRevision: 2,
      edgeEpoch: 1,
      activeEdgeEpoch: 1,
      sessionMode: 'ENHANCED_SECURITY',
    });
    assert.equal(r.ok, true);
    assert.equal(r.code, 'OK');
  });

  it('denies Standard-mode reserve', () => {
    const r = decideReserve({
      grantState: 'active',
      grantSchoolId: 'school-a',
      grantSessionSchoolOk: true,
      grantAuthorizationRevision: 1,
      requestSchoolId: 'school-a',
      requestAuthorizationRevision: 1,
      edgeEpoch: 1,
      activeEdgeEpoch: 1,
      sessionMode: 'STANDARD',
    });
    assert.equal(r.ok, false);
    assert.equal(r.code, 'MODE_NOT_ENHANCED');
  });

  it('commit idempotent replay vs revoke-before-commit', () => {
    const replay = decideCommit({
      reservationFound: true,
      reservationSchoolId: 'school-a',
      reservationExpired: false,
      reservationAlreadyCommitted: false,
      existingCommitForIdempotency: true,
      grantState: 'active',
      grantAuthorizationRevision: 1,
      reservationAuthorizationRevision: 1,
      requestSchoolId: 'school-a',
      sessionMode: 'ENHANCED_SECURITY',
    });
    assert.equal(replay.ok, true);
    assert.equal(replay.code, 'IDEMPOTENT_REPLAY');

    const revoked = decideCommit({
      reservationFound: true,
      reservationSchoolId: 'school-a',
      reservationExpired: false,
      reservationAlreadyCommitted: false,
      existingCommitForIdempotency: false,
      grantState: 'revoked',
      grantAuthorizationRevision: 1,
      reservationAuthorizationRevision: 1,
      requestSchoolId: 'school-a',
      sessionMode: 'ENHANCED_SECURITY',
    });
    assert.equal(revoked.ok, false);
    assert.equal(revoked.code, 'GRANT_REVOKED');
  });

  it('revoke after consume returns already_committed + staff alert', () => {
    const r = decideRevoke({ grantState: 'consumed' });
    assert.equal(r.ok, false);
    assert.equal(r.code, 'ALREADY_COMMITTED');
    assert.equal(r.staffAlertRecommended, true);
  });
});
