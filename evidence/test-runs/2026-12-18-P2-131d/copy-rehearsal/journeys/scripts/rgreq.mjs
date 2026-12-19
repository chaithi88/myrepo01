#!/usr/bin/env node
// P2-109 cutover API helper. Mints the local signed-synthetic bearer IN-PROCESS (never printed),
// sends X-School-Id (+ Idempotency-Key when given), redacts claimToken/opaqueToken everywhere it prints
// or saves, and keeps the plaintext secrets only in $SEC (0700 dir, 0600 files, outside git).
// usage: node rgreq.mjs <label> <actorUserId|public> <METHOD> <path> [jsonBody|-] [idempotencyKey|-] [expectStatus]
//   path may contain {claimToken}; body may contain {opaqueToken}; both are read from $SEC.
import fs from 'node:fs';
import path from 'node:path';
const W = process.env.W || '/workspace/rideguard-wt-devops-p2109';
const API = process.env.API || 'http://127.0.0.1:4000';
const SCHOOL = process.env.SCHOOL || '22222222-2222-4222-8222-222222222201';
const SEC = process.env.SEC || '/workspace/rideguard-rehearsal/p2109-secrets';
const PROBES = process.env.PROBES || path.join(W, 'evidence/test-runs/2026-10-30-p2-109-cutover-prep/cutover-run/probes');
const [label, actor, method, rawPath, rawBody = '-', idem = '-', expect = ''] = process.argv.slice(2);
if (!label || !actor || !method || !rawPath) { console.error('usage: rgreq.mjs <label> <actor|public> <METHOD> <path> [body|-] [idemKey|-] [expect]'); process.exit(2); }
const SEEDED_EXPIRED = 'cccc3333-3333-4333-8333-333333333301';
if (rawPath.includes(SEEDED_EXPIRED) || (method === 'GET' && rawPath.startsWith('/v1/delegations'))) {
  console.error('[rgreq] REFUSED: GET /v1/delegations* / the seeded delegation would lazily expire cccc3333-…01'); process.exit(3);
}
if (/^\/v1\/claims\/(?!\{claimToken\})/.test(rawPath)) { console.error('[rgreq] REFUSED: claim paths must use {claimToken}'); process.exit(3); }
fs.mkdirSync(SEC, { recursive: true, mode: 0o700 }); fs.chmodSync(SEC, 0o700);
fs.mkdirSync(PROBES, { recursive: true });
const readSecret = (n) => { const f = path.join(SEC, n); if (!fs.existsSync(f)) { console.error(`[rgreq] missing secret ${f}`); process.exit(4); } return fs.readFileSync(f, 'utf8').trim(); };
const writeSecret = (n, v) => { const f = path.join(SEC, n); fs.writeFileSync(f, v + '\n', { mode: 0o600 }); fs.chmodSync(f, 0o600); };
let p = rawPath; if (p.includes('{claimToken}')) p = p.replace('{claimToken}', encodeURIComponent(readSecret('claimToken')));
let bodyStr = rawBody === '-' ? undefined : rawBody;
if (bodyStr && bodyStr.includes('{opaqueToken}')) bodyStr = bodyStr.replace('{opaqueToken}', readSecret('opaqueToken'));
if (bodyStr) JSON.parse(bodyStr);
const headers = { 'X-School-Id': SCHOOL, Accept: 'application/json' };
if (bodyStr !== undefined) headers['Content-Type'] = 'application/json';
if (idem !== '-') headers['Idempotency-Key'] = idem;
if (actor !== 'public') {
  const { mintSyntheticToken } = await import(path.join(W, 'packages/api-client/dist/index.js'));
  headers.Authorization = `Bearer ${mintSyntheticToken(actor)}`;
}
const SECRET_KEYS = new Set(['claimToken', 'opaqueToken', 'previousOpaque', 'token', 'acceptToken']);
const redact = (v) => Array.isArray(v) ? v.map(redact) : v && typeof v === 'object'
  ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, SECRET_KEYS.has(k) && typeof x === 'string' ? `<redacted len=${x.length}>` : redact(x)])) : v;
const res = await fetch(API + p, { method, headers, body: bodyStr });
const text = await res.text(); let json; try { json = JSON.parse(text); } catch { json = { nonJson: text.slice(0, 500) }; }
if (json && typeof json.claimToken === 'string') writeSecret('claimToken', json.claimToken);
const opaque = json?.presentation?.opaqueToken ?? json?.opaqueToken;
if (typeof opaque === 'string' && rawPath.startsWith('/v1/claims/')) writeSecret('opaqueToken', opaque);
const rec = { label, at: new Date().toISOString(), api: API, method, path: rawPath, actor,
  headersSent: Object.keys(headers), requestBody: bodyStr ? redact(JSON.parse(bodyStr)) : null, status: res.status, body: redact(json) };
fs.writeFileSync(path.join(PROBES, `${label}.json`), JSON.stringify(rec, null, 2) + '\n');
console.log(JSON.stringify({ label, method, path: rawPath, status: res.status, body: rec.body }));
const ok = expect ? String(res.status) === expect : res.status >= 200 && res.status < 300;
if (!ok) { console.error(`[rgreq] STOP: ${label} status ${res.status} (expected ${expect || '2xx'})`); process.exit(1); }
