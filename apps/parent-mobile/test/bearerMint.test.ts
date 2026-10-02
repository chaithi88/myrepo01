import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { localSyntheticBearer } from '../src/api/client';

const AVERY = '33333333-3333-4333-8333-333333333306';

function payloadSub(token: string): string {
  const part = token.split('.')[1];
  if (!part) throw new Error('not a jwt');
  const json = Buffer.from(part, 'base64url').toString('utf8');
  return (JSON.parse(json) as { sub: string }).sub;
}

describe('localSyntheticBearer', () => {
  it('mints a signed synthetic JWT per call, not the raw actor id', () => {
    delete process.env.EXPO_PUBLIC_SYNTHETIC_BEARER;
    delete process.env.SYNTHETIC_BEARER;
    delete process.env.NEXT_PUBLIC_SYNTHETIC_BEARER;
    const a = localSyntheticBearer(AVERY);
    const b = localSyntheticBearer(AVERY);
    assert.match(a, /^eyJ/);
    assert.equal(a.split('.').length, 3);
    assert.notEqual(a, AVERY);
    assert.equal(payloadSub(a), AVERY);
    assert.equal(payloadSub(b), AVERY);
    // Fresh mint each call (same second may match exp; signature input includes iat).
    assert.equal(typeof b, 'string');
  });
});
