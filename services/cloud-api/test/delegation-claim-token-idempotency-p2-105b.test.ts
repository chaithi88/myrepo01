/**
 * TASK-P2-105b (Security NF-15): createDelegation's plaintext claimToken must not be stored in
 * idempotency_record.response_body, and a same-key replay must not return it.
 * (1) raw stored row has no claimToken key and does not contain the token value (or its secret part) as a substring
 * (2) same-key replay keeps today's semantics (stored status 201, same delegation, no new row) without claimToken,
 *     before and after the claim is used
 * (3) the first 201 still returns claimToken and it works (GET /v1/claims/:token 200; hash in delegation_claim)
 * (4) same key + different body → 409 IDEMPOTENCY_KEY_REUSE; the stored request_hash and body are unchanged
 * Drivers: sqljs + PGlite; RG_TEST_TCP_PG=1 adds throwaway TCP pg (fail-loud). Synthetic only.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { DbClient } from '../src/db/client.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { sha256 } from '../src/util/hash.js';
import { authHeaders } from './helpers/authHeaders.js';
import { TEST_DRIVERS, openTestDb } from './helpers/testDrivers.js';
import { SEED_SCHOOL_DATE } from '../src/db/seed.js';

/** Days after the seeded school-local date. UTC date-only math so DST cannot skip or duplicate a day. */
function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

const ROUTE = 'POST /v1/delegations';
const GUARDIAN = IDS.userOakGuardianAvery;
const rawText = (v: unknown) => (v == null ? '' : typeof v === 'string' ? v : JSON.stringify(v));
const parsed = (v: unknown) => (v == null ? null : typeof v === 'string' ? JSON.parse(v) : v) as Record<string, unknown> | null;
let ipSeq = 0;
const ip = () => `10.105.${Math.floor(++ipSeq / 250)}.${(ipSeq % 250) + 1}`;

for (const driver of TEST_DRIVERS) {
  describe(`P2-105b delegation claimToken not stored or replayed via idempotency (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;

    before(async () => {
      db = await openTestDb(driver);
      app = await buildApp(db);
      await app.ready();
    });
    after(async () => {
      await app.close();
      await db.close();
    });

    const body = (name: string) => ({
      studentId: IDS.studentJordan,
      schoolDate: schoolDateOffset(1),
      windowStart: `${schoolDateOffset(1)}T21:00:00.000Z`,
      windowEnd: '2099-12-01T21:40:00.000Z' /* KEEP: far-future window end, not a session schoolDate */,
      delegateName: name,
      delegateContact: '+15555551050',
      consentAcknowledged: true,
    });
    const create = (key: string, payload: object) =>
      app.inject({ method: 'POST', url: '/v1/delegations', headers: authHeaders(GUARDIAN, IDS.schoolOak, key), payload });
    const stored = (key: string) =>
      db.get<{ request_hash: string; response_status: number; response_body: unknown }>(
        `SELECT request_hash, response_status, response_body FROM idempotency_record WHERE actor_id = ? AND route = ? AND key = ?`,
        [GUARDIAN, ROUTE, key],
      );
    const delegationCount = async (name: string) =>
      Number((await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM delegation WHERE delegate_name = ?`, [name]))!.n);
    const resolve = (token: string) => app.inject({ method: 'GET', url: `/v1/claims/${encodeURIComponent(token)}`, remoteAddress: ip() });

    it('(3)+(1) first 201 returns a working claimToken; the stored idempotency row has no claimToken and no token substring', async () => {
      const key = randomUUID();
      const res = await create(key, body(`P2105b first ${key.slice(0, 8)}`));
      assert.equal(res.statusCode, 201, res.body);
      const token = res.json().claimToken as string;
      assert.match(token, /^claim_[A-Za-z0-9_-]+$/, 'first 201 must still return claimToken');
      const claimRow = await db.get<{ token_hash: string }>(`SELECT token_hash FROM delegation_claim WHERE delegation_id = ?`, [res.json().delegationId]);
      assert.equal(claimRow?.token_hash, sha256(token), 'hash stored on delegation_claim');
      const row = await stored(key);
      assert.ok(row, 'idempotency record written');
      assert.equal(Number(row!.response_status), 201);
      const b = parsed(row!.response_body);
      assert.equal(b?.delegationId, res.json().delegationId, 'stored body is the delegation');
      assert.equal(Object.prototype.hasOwnProperty.call(b, 'claimToken'), false, `stored body has claimToken: ${rawText(row!.response_body).slice(0, 300)}`);
      assert.equal(rawText(row!.response_body).includes(token), false, 'raw stored response_body contains the plaintext token');
      assert.equal(rawText(row!.response_body).includes(token.slice(6)), false, 'raw stored response_body contains the token secret part');
      const r = await resolve(token);
      assert.equal(r.statusCode, 200, `token from first 201 must still resolve: ${r.body}`);
    });

    it('(2) same-key replay returns the same delegation (201, no new row) without claimToken, before and after the claim is used', async () => {
      const key = randomUUID();
      const name = `P2105b replay ${key.slice(0, 8)}`;
      const first = await create(key, body(name));
      assert.equal(first.statusCode, 201, first.body);
      const token = first.json().claimToken as string;
      const r1 = await create(key, body(name));
      assert.equal(r1.statusCode, 201, `replay keeps stored status: ${r1.body}`);
      assert.equal(r1.json().delegationId, first.json().delegationId);
      assert.equal(r1.json().version, first.json().version);
      assert.equal('claimToken' in r1.json(), false, `replay before use returned claimToken: ${r1.body.slice(0, 300)}`);
      assert.equal(r1.body.includes(token), false);
      assert.equal(await delegationCount(name), 1, 'replay created no new delegation');
      const used = await app.inject({ method: 'POST', url: `/v1/claims/${encodeURIComponent(token)}/approve-access`, remoteAddress: ip() });
      assert.equal(used.statusCode, 200, used.body);
      const r2 = await create(key, body(name));
      assert.equal(r2.statusCode, 201, r2.body);
      assert.equal(r2.json().delegationId, first.json().delegationId);
      assert.equal('claimToken' in r2.json(), false, `replay after use returned claimToken: ${r2.body.slice(0, 300)}`);
      assert.equal(r2.body.includes(token), false);
      assert.equal(await delegationCount(name), 1);
    });

    it('(4) same key with a different body → 409 IDEMPOTENCY_KEY_REUSE; stored request_hash and body unchanged', async () => {
      const key = randomUUID();
      const name = `P2105b reuse ${key.slice(0, 8)}`;
      const b1 = body(name);
      const first = await create(key, b1);
      assert.equal(first.statusCode, 201, first.body);
      const before = await stored(key);
      assert.equal(before?.request_hash, sha256(JSON.stringify(b1)), 'request hash is over the request body');
      const reuse = await create(key, { ...b1, delegateName: `${name} different` });
      assert.equal(reuse.statusCode, 409, reuse.body);
      assert.equal(reuse.json().code, 'IDEMPOTENCY_KEY_REUSE');
      assert.equal('claimToken' in reuse.json(), false);
      const afterRow = await stored(key);
      assert.equal(afterRow?.request_hash, before?.request_hash);
      assert.deepEqual(parsed(afterRow?.response_body), parsed(before?.response_body));
      assert.equal(await delegationCount(name), 1, 'key reuse created nothing');
      assert.equal(await delegationCount(`${name} different`), 0);
      const replay = await create(key, b1);
      assert.equal(replay.statusCode, 201, 'original body still replays');
      assert.equal(replay.json().delegationId, first.json().delegationId);
    });
  });
}
