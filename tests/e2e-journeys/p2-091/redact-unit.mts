import { redactText, redactValue } from './lib/redact.ts';
import assert from 'node:assert/strict';
const T = 'claim_' + 'Q'.repeat(32);
const cases: [string, string][] = [
  [`/v1/claims/${T}`, '/v1/claims/<redacted>'], [`/v1/claims/${T}/presentations`, '/v1/claims/<redacted>/presentations'],
  ['/v1/claims/<redacted>', '/v1/claims/<redacted>'], [`/d/${T}`, '/d/<redacted>'], ['/d/synth-claim-jordan', '/d/<redacted>'],
  ['/v1/delegations/abc', '/v1/delegations/abc'], ['/v1/claims?x=1', '/v1/claims?x=1'],
];
for (const [a, b] of cases) assert.equal(redactText(a), b, a.slice(0, 20));
const v: any = redactValue({ delegationId: 'd1', claimToken: T, nested: { acceptToken: 'inv_short1' }, claimExpiresAt: '2026-10-30T20:00:00.000Z', state: 'active' });
assert.equal(v.claimToken, '<redacted>'); assert.equal(v.nested.acceptToken, '<redacted>'); assert.equal(v.delegationId, 'd1'); assert.equal(v.state, 'active'); assert.equal(v.claimExpiresAt, '2026-10-30T20:00:00.000Z');
console.log(`redact unit checks: ${cases.length + 5} assertions passed; claimExpiresAt kept: ${v.claimExpiresAt}`);
