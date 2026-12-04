import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  requiresDriverVerification,
  transitionStudentDismissal,
} from '../../packages/domain/src/states/studentDismissal.ts';
import { baseCtx } from './helpers.ts';

describe('StudentDismissal state machine', () => {
  it('P2-123d: electronic release can return to class; physical handoff stays terminal',()=>{
    const returned=transitionStudentDismissal('release_authorized','return_to_classroom',baseCtx());
    assert.equal(returned.ok,true);if(returned.ok)assert.equal(returned.to,'expected');
    const physical=transitionStudentDismissal('handed_over','return_to_classroom',baseCtx());
    assert.equal(physical.ok,false);if(!physical.ok)assert.equal(physical.code,'INVALID_TRANSITION');
  });

  it('Standard path: expected → staging → ready → authorize → handoff (INV-05, INV-06)', () => {
    let state = 'expected' as const;
    const steps = [
      'request_staging',
      'acknowledge_staging',
      'mark_ready',
      'authorize_release',
      'confirm_handoff',
    ] as const;
    let version = 1;
    let current: Parameters<typeof transitionStudentDismissal>[0] = state;
    for (const cmd of steps) {
      const r = transitionStudentDismissal(
        current,
        cmd,
        baseCtx({
          mode: 'STANDARD',
          currentVersion: version,
          expectedVersion: version,
          associatedWithVisit: true,
        }),
      );
      assert.equal(r.ok, true, `failed at ${cmd}: ${JSON.stringify(r)}`);
      if (r.ok) {
        current = r.to;
        version = r.version;
      }
    }
    assert.equal(current, 'handed_over');
    assert.equal(requiresDriverVerification('STANDARD'), false);
  });

  it('Enhanced blocks authorize_release without driver verification (INV-04)', () => {
    const r = transitionStudentDismissal(
      'ready_for_pickup',
      'authorize_release',
      baseCtx({
        mode: 'ENHANCED_SECURITY',
        driverVerified: false,
        authorizationValid: true,
        associatedWithVisit: true,
      }),
    );
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.code, 'DRIVER_VERIFICATION_REQUIRED');
  });

  it('Enhanced blocks authorize_release without per-student authorization (INV-04)', () => {
    const r = transitionStudentDismissal(
      'ready_for_pickup',
      'authorize_release',
      baseCtx({
        mode: 'ENHANCED_SECURITY',
        driverVerified: true,
        authorizationValid: false,
        associatedWithVisit: true,
      }),
    );
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.code, 'AUTHORIZATION_INVALID');
  });

  it('Enhanced allows authorize when verification and authorization are valid', () => {
    const r = transitionStudentDismissal(
      'ready_for_pickup',
      'authorize_release',
      baseCtx({
        mode: 'ENHANCED_SECURITY',
        driverVerified: true,
        authorizationValid: true,
        associatedWithVisit: true,
      }),
    );
    assert.equal(r.ok, true);
    if (r.ok) assert.equal(r.to, 'release_authorized');
  });

  it('cannot confirm handoff from ready_for_pickup (INV-06 staging ≠ handoff)', () => {
    const r = transitionStudentDismissal(
      'ready_for_pickup',
      'confirm_handoff',
      baseCtx({ mode: 'STANDARD', associatedWithVisit: true }),
    );
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.code, 'NOT_AUTHORIZED');
  });

  it('rejects version conflict', () => {
    const r = transitionStudentDismissal(
      'expected',
      'request_staging',
      baseCtx({ expectedVersion: 2, currentVersion: 1 }),
    );
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.code, 'VERSION_CONFLICT');
  });

  it('blocks release when student has a hold', () => {
    const r = transitionStudentDismissal(
      'ready_for_pickup',
      'authorize_release',
      baseCtx({ mode: 'STANDARD', hasReleaseHold: true, associatedWithVisit: true }),
    );
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.code, 'RELEASE_HOLD');
  });

  it('hold moves student to held from staging_requested', () => {
    const r = transitionStudentDismissal(
      'staging_requested',
      'hold',
      baseCtx({ mode: 'STANDARD' }),
    );
    assert.equal(r.ok, true);
    if (r.ok) assert.equal(r.to, 'held');
  });

  it('retain (dismiss_other) from ready_for_pickup → dismissed_other_method', () => {
    const r = transitionStudentDismissal(
      'ready_for_pickup',
      'dismiss_other',
      baseCtx({ mode: 'STANDARD' }),
    );
    assert.equal(r.ok, true);
    if (r.ok) assert.equal(r.to, 'dismissed_other_method');
  });

  it('revert_disposition from absent -> expected', () => {
    const r = transitionStudentDismissal('absent', 'revert_disposition', baseCtx({}));
    assert.equal(r.ok, true);
    if (r.ok) assert.equal(r.to, 'expected');
  });

  for (const method of ['bus', 'walker'] as const) {
    it(`revert_disposition from dismissed_other_method with ${method} -> expected`, () => {
      const r = transitionStudentDismissal(
        'dismissed_other_method',
        'revert_disposition',
        baseCtx({ otherMethod: method }),
      );
      assert.equal(r.ok, true);
      if (r.ok) assert.equal(r.to, 'expected');
    });
  }

  it('revert_disposition from dismissed_other_method without otherMethod is INVALID_TRANSITION', () => {
    const r = transitionStudentDismissal(
      'dismissed_other_method',
      'revert_disposition',
      baseCtx({ otherMethod: null }),
    );
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.code, 'INVALID_TRANSITION');
  });

  for (const from of [
    'expected',
    'staging_requested',
    'staging_acknowledged',
    'ready_for_pickup',
    'release_authorized',
    'handed_over',
    'held',
  ] as const) {
    it(`revert_disposition from ${from} is INVALID_TRANSITION`, () => {
      const r = transitionStudentDismissal(from, 'revert_disposition', baseCtx({}));
      assert.equal(r.ok, false);
      if (!r.ok) assert.equal(r.code, 'INVALID_TRANSITION');
    });
  }

});
