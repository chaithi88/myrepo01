import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeErrorMessage } from '../../../apps/parent-web/src/api/errors.ts';

describe('SEC-015 independent sanitize probe', () => {
  const cases: Array<[string, RegExp, RegExp]> = [
    ['fail Bearer eyJhbGciOiJIUzI1NiJ9.abc.sig more', /Bearer \[redacted\]/, /eyJhbGci/],
    ['Authorization: tokensecret', /Authorization: \[redacted\]/, /tokensecret/],
    ['idempotency-key=abc-def-999', /idempotency-key=\[redacted\]/, /abc-def-999/],
    ['path /d/synth-claim-jordan bad', /\[claim-redacted\]/, /synth-claim-jordan/],
    ['qr synth-qr-opaque-jordan-2026-09-17 x', /\[qr-redacted\]/, /synth-qr-opaque-jordan/],
    ['invite inv_synth_abc123 end', /\[invite-redacted\]/, /inv_synth_abc123/],
    ['demo-claim-xyz99', /\[claim-redacted\]/, /demo-claim-xyz99/],
    ['hex deadbeefdeadbeefdeadbeefdeadbeef', /\[hex-redacted\]/, /deadbeefdeadbeefdeadbeefdeadbeef/],
  ];
  for (const [raw, must, mustNot] of cases) {
    it(`redacts: ${raw.slice(0, 40)}`, () => {
      const out = sanitizeErrorMessage(raw);
      assert.match(out, must);
      assert.doesNotMatch(out, mustNot);
    });
  }
});
