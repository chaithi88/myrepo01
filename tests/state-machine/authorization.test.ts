import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { transitionAuthorization } from '../../packages/domain/src/states/authorization.ts';
import { baseCtx } from './helpers.ts';

describe('Authorization / delegation state machine', () => {
  it('consumes active grant once (INV-02)', () => {
    const first = transitionAuthorization('active', 'consume', baseCtx());
    assert.equal(first.ok, true);
    if (first.ok) assert.equal(first.to, 'consumed');

    const second = transitionAuthorization('consumed', 'consume', baseCtx({ currentVersion: 2, expectedVersion: 2 }));
    assert.equal(second.ok, false);
    if (!second.ok) assert.equal(second.code, 'ALREADY_CONSUMED');
  });

  it('cannot consume revoked grant', () => {
    const r = transitionAuthorization('revoked', 'consume', baseCtx());
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.code, 'GRANT_REVOKED');
  });
});
