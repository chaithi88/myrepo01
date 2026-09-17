import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ApiClientError,
  DEFAULT_API_BASE,
  HOLD_API_AVAILABLE,
  getApiBaseUrl,
} from '../src/lib/api';
import { rolesToWorkspaces, SYNTHETIC_IDS, SYNTHETIC_ACTORS } from '../src/lib/actors';
import { studentDisplay } from '../src/lib/synthetic-roster';
import { newIdempotencyKey } from '../src/lib/idempotency';

describe('teacher-web api client helpers', () => {
  it('defaults API base to cloud-api port 4000', () => {
    assert.equal(DEFAULT_API_BASE, 'http://127.0.0.1:4000');
    assert.ok(getApiBaseUrl().includes('4000') || getApiBaseUrl().startsWith('http'));
  });

  it('documents hold API gap', () => {
    assert.equal(HOLD_API_AVAILABLE, false);
  });

  it('maps synthetic actors and workspaces', () => {
    assert.equal(SYNTHETIC_IDS.userOakTeacher, '33333333-3333-4333-8333-333333333302');
    assert.equal(SYNTHETIC_IDS.schoolOak, '22222222-2222-4222-8222-222222222201');
    assert.ok(SYNTHETIC_ACTORS.length >= 2);
    assert.deepEqual(rolesToWorkspaces(['classroom_staff']), ['classroom']);
    assert.deepEqual(rolesToWorkspaces(['pickup_staff']), ['pickup']);
    assert.deepEqual(rolesToWorkspaces(['classroom_staff', 'pickup_staff']), [
      'classroom',
      'pickup',
    ]);
  });

  it('resolves synthetic student display names', () => {
    const alice = studentDisplay(SYNTHETIC_IDS.studentAlice);
    assert.equal(alice.displayName, 'Alice Synthetic');
    assert.equal(alice.synthetic, true);
  });

  it('builds unique idempotency keys', () => {
    const a = newIdempotencyKey('ack');
    const b = newIdempotencyKey('ack');
    assert.ok(a.startsWith('ack-'));
    assert.notEqual(a, b);
  });

  it('ApiClientError carries code', () => {
    const err = new ApiClientError(403, { code: 'CROSS_SCHOOL_DENIED', message: 'nope' });
    assert.equal(err.status, 403);
    assert.equal(err.code, 'CROSS_SCHOOL_DENIED');
  });
});
