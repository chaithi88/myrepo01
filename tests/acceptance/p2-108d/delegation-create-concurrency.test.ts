/**
 * P2-108d item 7 (QA-owned black box). Same-key CONCURRENT createDelegation over real HTTP against the QA cloud-api
 * (127.0.0.1:${P2091_API_PORT:-4185}, AUTH_MODE=signed-synthetic, services/cloud-api/src/index.ts) on a FRESH throwaway
 * TCP Postgres DB migrated by infra/tcp-postgres/migrate.mjs. Fail loud: /health persistence=pg, no fallback.
 *
 * Oracle (stated behaviour, TASK-P2-110 brief / OpenAPI Delegation.claimToken / NF-15), not the implementation:
 *  - N simultaneous POST /v1/delegations with the SAME Idempotency-Key and SAME body -> exactly ONE delegation row and
 *    ONE claim (one claimable token); exactly one response carries claimToken; every other response is either a
 *    tokenless replay (2xx, same delegationId, no claimToken) or 409 IDEMPOTENCY_KEY_REUSE; zero 5xx / transport errors.
 *    The single issued token works (resolve 200 eligible, approve-access 200, mint presentation 200).
 *  - Same key, DIFFERENT bodies, concurrently -> exactly one 201 (with claimToken), the others 409
 *    IDEMPOTENCY_KEY_REUSE, zero 5xx, exactly one delegation row across the variant bodies.
 * P2108D_API_ROOT (negative control only) starts the API from another checkout (e.g. pre-P2-110 d8a7a17).
 * Per-round outcomes are written to $P2108D_OUT/item7-rounds.jsonl (tokens never written).
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { openCloudDb } from '../../../services/cloud-api/src/db/client.js';
import { seedSyntheticFixture } from '../../../services/cloud-api/src/db/seed.js';
import { IDS } from '../../../services/cloud-api/src/db/ids.js';
import { startApi, API_BASE, type ApiHandle } from '../../e2e-journeys/p2-091/lib/stack.ts';
import { http, setBodiesFile, setCtx, type Res } from '../../e2e-journeys/p2-091/lib/http.ts';
import { delegationWindow } from '../../e2e-journeys/p2-091/lib/common.ts';
import { createMigratedDb, dropDb } from '../p2-108/make-migrated-db.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const OUT = process.env.P2108D_OUT ?? path.join(repoRoot, 'evidence/test-runs/2026-10-30-p2-108d/item7-concurrency');
const DB_NAME = `rg_qa_p2108_d_cc_${randomUUID().replace(/-/g, '').slice(0, 10)}`;
const ROUNDS = Number(process.env.P2108D_ROUNDS ?? 24);
const OAK = IDS.schoolOak;
const AVERY = IDS.userOakGuardianAvery;
const STUDENTS = [IDS.studentJordan];

let api: ApiHandle | undefined;
let obs: pg.Client;
const ROUNDS_FILE = () => path.join(OUT, 'item7-rounds.jsonl');
const tally: Record<string, Record<string, number>> = {};

const code = (r: Res) => (r.body && typeof r.body === 'object' ? r.body.code : undefined);
const show = (r: Res) => `${r.status} ${String(r.text).slice(0, 200).replace(/claim_[A-Za-z0-9_-]+/g, 'claim_<redacted>')}`;
const hasToken = (r: Res) => !!(r.body && typeof r.body === 'object' && 'claimToken' in r.body && r.body.claimToken);
function classify(r: Res): string {
  if (r.status === 0) return 'transport-error';
  if (r.status >= 500) return `5xx:${r.status}:${code(r) ?? ''}`;
  if (r.status === 201 && hasToken(r)) return 'winner-201-token';
  if (r.status >= 200 && r.status < 300) return hasToken(r) ? `2xx-with-token:${r.status}` : `replay-tokenless-${r.status}`;
  if (r.status === 409 && code(r) === 'IDEMPOTENCY_KEY_REUSE') return '409-IDEMPOTENCY_KEY_REUSE';
  return `other:${r.status}:${code(r) ?? ''}`;
}
async function counts(names: string[]) {
  const d = await obs.query(`SELECT id FROM delegation WHERE delegate_name = ANY($1)`, [names]);
  const c = await obs.query(`SELECT count(*)::int n FROM delegation_claim c JOIN delegation d ON d.id=c.delegation_id WHERE d.delegate_name = ANY($1)`, [names]);
  return { delegationIds: d.rows.map((x) => x.id as string), claims: c.rows[0].n as number };
}
function record(variant: string, round: number, o: Record<string, unknown>) {
  fs.appendFileSync(ROUNDS_FILE(), JSON.stringify({ variant, round, ...o, at: new Date().toISOString() }) + '\n');
  const t = (tally[variant] ??= {});
  for (const c of o.outcomes as string[]) t[c] = (t[c] ?? 0) + 1;
  t[o.pass ? 'rounds-pass' : 'rounds-fail'] = (t[o.pass ? 'rounds-pass' : 'rounds-fail'] ?? 0) + 1;
}

/**
 * The public claim routes are rate limited per client IP (P2-012 defaults kept: 90/min/IP). 96 rounds x 3 claim calls
 * from one IP exceed that, so a 429 RATE_LIMITED is honoured like a real client: wait out the 60 s window and retry
 * (max 2). Waits are counted per round; the product limit is NOT raised or disabled.
 */
async function claimCall(method: 'GET' | 'POST', p: string, body: unknown, label: string): Promise<Res & { waits: number }> {
  let waits = 0;
  for (;;) {
    const r = await http(method, p, { body, label });
    if (r.status !== 429 || code(r) !== 'RATE_LIMITED' || waits >= 2) return Object.assign(r, { waits });
    waits++; rateLimitWaitsTotal++;
    await new Promise((res) => setTimeout(res, 61_000));
  }
}
let rateLimitWaitsTotal = 0;

before(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(ROUNDS_FILE(), '');
  setBodiesFile(path.join(OUT, 'http-bodies.jsonl'));
  const { url, migrateOutput } = await createMigratedDb(DB_NAME);
  fs.writeFileSync(path.join(OUT, 'migrate.txt'), migrateOutput.replace(/(postgres(?:ql)?:\/\/[^:/@]+:)[^@]*@/gi, '$1***@'));
  const seedDb = await openCloudDb({ driver: 'pg', databaseUrl: url, seed: seedSyntheticFixture } as never);
  assert.equal(seedDb.driver, 'pg', 'seed store must be pg (no fallback)');
  await seedDb.close();
  api = await startApi({ repoRoot: process.env.P2108D_API_ROOT ?? repoRoot, databaseUrl: url, logFile: path.join(OUT, 'api.txt') });
  obs = new pg.Client({ connectionString: url });
  await obs.connect();
  const who = (await obs.query(`SELECT current_database() d, inet_server_port() p, version() v`)).rows[0];
  fs.writeFileSync(path.join(OUT, 'stack.json'), JSON.stringify({ apiBase: API_BASE, health: api.health, db: who.d, port: who.p, version: who.v, rounds: ROUNDS, apiRoot: process.env.P2108D_API_ROOT ?? repoRoot, at: new Date().toISOString() }, null, 2) + '\n');
  assert.equal(api.health.persistence, 'pg');
  assert.equal(who.d, DB_NAME);
});

after(async () => {
  fs.writeFileSync(path.join(OUT, 'item7-tally.json'), JSON.stringify({ ...tally, rateLimitWaitsTotal }, null, 2) + '\n');
  await obs?.end().catch(() => {});
  await api?.stop();
  if (process.env.P2108D_KEEP_DB !== '1') await dropDb(DB_NAME);
});

async function sameBodyRound(n: number, round: number) {
  const variant = `same-body-x${n}`;
  setCtx('P2108D-CC', `${variant}-r${round}`);
  const K = randomUUID();
  const name = `P2-108d CC ${variant} r${round} ${K.slice(0, 8)}`;
  const body = { studentId: STUDENTS[round % STUDENTS.length], delegateName: name, delegateContact: `p2108d-cc-${round}@example.invalid`, ...delegationWindow(), consentAcknowledged: true };
  const rs = await Promise.all(Array.from({ length: n }, () => http('POST', '/v1/delegations', { actor: AVERY, school: OAK, idem: K, body, label: `createDelegation concurrent ${variant}` })));
  const outcomes = rs.map(classify);
  const winners = rs.filter((r) => r.status === 201 && hasToken(r));
  const db = await counts([name]);
  const problems: string[] = [];
  if (winners.length !== 1) problems.push(`winners=${winners.length}`);
  if (db.delegationIds.length !== 1) problems.push(`delegationRows=${db.delegationIds.length}`);
  if (db.claims !== 1) problems.push(`claimRows=${db.claims}`);
  for (const [i, r] of rs.entries()) {
    if (winners[0] === r) continue;
    const ok = (r.status >= 200 && r.status < 300 && !hasToken(r)) || (r.status === 409 && code(r) === 'IDEMPOTENCY_KEY_REUSE');
    if (!ok) problems.push(`non-winner[${i}] ${show(r)}`);
    if (r.status >= 200 && r.status < 300 && winners[0] && r.body?.delegationId !== winners[0].body.delegationId) problems.push(`replay delegationId differs`);
  }
  let claim: Record<string, number | string> = {};
  if (winners.length === 1) {
    const t = winners[0].body.claimToken as string;
    const g = await claimCall('GET', `/v1/claims/${t}`, undefined, 'resolveClaim (winner token)');
    const ap = await claimCall('POST', `/v1/claims/${t}/approve-access`, {}, 'approveClaimAccess (winner token)');
    const m = await claimCall('POST', `/v1/claims/${t}/presentations`, {}, 'mintClaimPresentation (winner token)');
    claim = { resolve: g.status, outcome: String(g.body?.outcome), approve: ap.status, mint: m.status, rateLimitWaits: g.waits + ap.waits + m.waits };
    if (g.status !== 200 || g.body?.outcome !== 'eligible' || ap.status !== 200 || m.status !== 200) problems.push(`claim ${JSON.stringify(claim)}`);
  }
  const pass = problems.length === 0;
  record(variant, round, { statuses: rs.map((r) => r.status), outcomes, delegationRows: db.delegationIds.length, claimRows: db.claims, claim, pass, problems });
  return { pass, problems, outcomes };
}

async function mismatchRound(n: number, round: number) {
  const variant = `mismatch-body-x${n}`;
  setCtx('P2108D-CC', `${variant}-r${round}`);
  const K = randomUUID();
  const w = delegationWindow();
  const names = Array.from({ length: n }, (_, i) => `P2-108d CC ${variant} r${round} b${i} ${K.slice(0, 8)}`);
  const rs = await Promise.all(names.map((name, i) => http('POST', '/v1/delegations', { actor: AVERY, school: OAK, idem: K, body: { studentId: IDS.studentJordan, delegateName: name, delegateContact: `p2108d-mm-${round}-${i}@example.invalid`, ...w, consentAcknowledged: true }, label: `createDelegation concurrent ${variant}` })));
  const outcomes = rs.map(classify);
  const db = await counts(names);
  const problems: string[] = [];
  const c201 = rs.filter((r) => r.status === 201).length;
  const c409 = rs.filter((r) => r.status === 409 && code(r) === 'IDEMPOTENCY_KEY_REUSE').length;
  if (c201 !== 1) problems.push(`201 count=${c201}`);
  if (c409 !== n - 1) problems.push(`409 IDEMPOTENCY_KEY_REUSE count=${c409}`);
  if (rs.some((r) => r.status === 0 || r.status >= 500)) problems.push('5xx/transport');
  if (db.delegationIds.length !== 1) problems.push(`delegationRows=${db.delegationIds.length}`);
  if (db.claims !== 1) problems.push(`claimRows=${db.claims}`);
  const pass = problems.length === 0;
  record(variant, round, { statuses: rs.map((r) => r.status), outcomes, delegationRows: db.delegationIds.length, claimRows: db.claims, pass, problems });
  return { pass, problems, outcomes };
}

describe('P2-108d item 7: same-key concurrent createDelegation (real HTTP, TCP pg)', { concurrency: 1 }, () => {
  for (const [label, fn, n] of [
    ['CC-2 same key + same body, 2 simultaneous', sameBodyRound, 2],
    ['CC-3 same key + same body, 3 simultaneous', sameBodyRound, 3],
    ['CC-M2 same key + DIFFERENT bodies, 2 simultaneous', mismatchRound, 2],
    ['CC-M3 same key + DIFFERENT bodies, 3 simultaneous', mismatchRound, 3],
  ] as const) {
    it(`${label}: ${ROUNDS} rounds, every round passes, zero 5xx`, async () => {
      const failed: string[] = [];
      for (let r = 1; r <= ROUNDS; r++) { const o = await fn(n, r); if (!o.pass) failed.push(`r${r}: ${o.problems.join('; ')}`); }
      assert.deepEqual(failed, [], `${failed.length}/${ROUNDS} rounds failed`);
    });
  }
});
