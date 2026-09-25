/**
 * Ensure shared mint matches cloud-api (Node crypto) under same secret/aud/now.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createHmac } from 'node:crypto';
import {
  INSECURE_DEFAULT_SYNTHETIC_HMAC_SECRET,
  mintSyntheticToken,
} from '../src/mintSyntheticToken.ts';

function nodeMint(sub: string, nowSec: number, ttlSec: number, aud: string, secret: string): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({ sub, aud, iat: nowSec, exp: nowSec + ttlSec, syn: true }),
  ).toString('base64url');
  const signingInput = `${header}.${payload}`;
  const sig = createHmac('sha256', secret).update(signingInput, 'utf8').digest('base64url');
  return `${signingInput}.${sig}`;
}

describe('mintSyntheticToken compat with cloud-api algorithm', () => {
  it('matches Node createHmac HS256 compact JWT', () => {
    const sub = '33333333-3333-4333-8333-333333333306';
    const nowSec = 1_700_000_000;
    const ttlSec = 3600;
    const aud = 'rideguard-local';
    const secret = INSECURE_DEFAULT_SYNTHETIC_HMAC_SECRET;
    const shared = mintSyntheticToken(sub, { nowSec, ttlSec, aud, secret });
    const node = nodeMint(sub, nowSec, ttlSec, aud, secret);
    assert.equal(shared, node);
    assert.equal(shared.split('.').length, 3);
  });
});
