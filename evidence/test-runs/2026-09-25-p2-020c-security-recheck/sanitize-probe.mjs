import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';

// Load TS via tsx loader
import { spawnSync } from 'node:child_process';
const r = spawnSync(
  process.execPath,
  ['--import', 'tsx', '-e', `
import assert from 'node:assert/strict';
import { sanitizeErrorMessage } from './apps/parent-web/src/api/errors.ts';
const cases = [
  ['fail Bearer eyJhbGciOiJIUzI1NiJ9.abc.sig more', /Bearer \\[redacted\\]/, /eyJhbGci/],
  ['Authorization: tokensecret', /Authorization: \\[redacted\\]/, /tokensecret/],
  ['idempotency-key=abc-def-999', /idempotency-key=\\[redacted\\]/, /abc-def-999/],
  ['path /d/synth-claim-jordan bad', /\\[claim-redacted\\]/, /synth-claim-jordan/],
  ['qr synth-qr-opaque-jordan-2026-09-17 x', /\\[qr-redacted\\]/, /synth-qr-opaque-jordan/],
  ['invite inv_synth_abc123 end', /\\[invite-redacted\\]/, /inv_synth_abc123/],
  ['demo-claim-xyz99', /\\[claim-redacted\\]/, /demo-claim-xyz99/],
  ['hex deadbeefdeadbeefdeadbeefdeadbeef', /\\[hex-redacted\\]/, /deadbeefdeadbeefdeadbeefdeadbeef/],
];
let pass = 0;
for (const [raw, must, mustNot] of cases) {
  const out = sanitizeErrorMessage(raw);
  assert.match(out, must, raw);
  assert.doesNotMatch(out, mustNot, raw);
  pass++;
  console.log('PASS', pass, JSON.stringify(out));
}
console.log('SANITIZE_PROBE_OK', pass);
`],
  { cwd: process.cwd(), encoding: 'utf8' },
);
process.stdout.write(r.stdout || '');
process.stderr.write(r.stderr || '');
process.exit(r.status ?? 1);
