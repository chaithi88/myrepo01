/**
 * TASK-P2-105 (Security NF-13): createInvitation's plaintext acceptToken must not be stored in
 * idempotency_record.response_body, and a same-key replay must not return it (before or after use).
 * guardianService InvitationDto.acceptToken: "only present on create response (never stored)".
 * (1) raw stored row has no acceptToken key and does not contain the token value as a substring
 * (2) same-key replay keeps today's semantics (stored status 201, same invitation, no new row) without
 *     acceptToken, before and after the token is used
 * (3) the first 201 still returns acceptToken, and it works (accept 200; hash in guardian_invitation)
 * (4) same key + different body → 409 IDEMPOTENCY_KEY_REUSE; the stored request_hash is unchanged
 * Drivers: sqljs + PGlite; RG_TEST_TCP_PG=1 adds throwaway TCP pg. Synthetic only.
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

const ROUTE = 'POST /v1/invitations';
const rawText = (v: unknown) => (v == null ? '' : typeof v === 'string' ? v : JSON.stringify(v));
const parsed = (v: unknown) => (v == null ? null : typeof v === 'string' ? JSON.parse(v) : v) as Record<string, unknown> | null;

for (const driver of TEST_DRIVERS) {
  describe(`P2-105 invitation acceptToken not stored or replayed via idempotency (${driver})`, { concurrency: 1 }, () => {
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

    async function guardian(): Promise<string> {
      const id = randomUUID();
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-105 guardian', ?)`, [id, `${id.slice(-12)}@synthetic.invalid`]);
      await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, id, JSON.stringify(['guardian'])]);
      return id;
    }
    const create = (key: string, body: object) =>
      app.inject({ method: 'POST', url: '/v1/invitations', headers: authHeaders(IDS.userOakAdmin, IDS.schoolOak, key), payload: body });
    const stored = (key: string) =>
      db.get<{ request_hash: string; response_status: number; response_body: unknown }>(
        `SELECT request_hash, response_status, response_body FROM idempotency_record WHERE actor_id = ? AND route = ? AND key = ?`,
        [IDS.userOakAdmin, ROUTE, key],
      );
    const inviteCount = async (g: string) =>
      Number((await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM guardian_invitation WHERE guardian_user_id = ?`, [g]))!.n);

    it('(3)+(1) first 201 returns a working acceptToken; the stored idempotency row has no acceptToken and no token substring', async () => {
      const g = await guardian();
      const key = randomUUID();
      const res = await create(key, { guardianUserId: g, studentId: IDS.studentAlice, permissions: ['view_today'] });
      assert.equal(res.statusCode, 201, res.body);
      const token = res.json().acceptToken as string;
      assert.match(token, /^inv_[A-Za-z0-9_-]+$/, 'first 201 must still return acceptToken');
      const inv = await db.get<{ accept_token_hash: string }>(`SELECT accept_token_hash FROM guardian_invitation WHERE id = ?`, [res.json().invitationId]);
      assert.equal(inv?.accept_token_hash, sha256(token), 'hash stored on guardian_invitation');
      const row = await stored(key);
      assert.ok(row, 'idempotency record written');
      assert.equal(Number(row!.response_status), 201);
      const body = parsed(row!.response_body);
      assert.equal(body?.invitationId, res.json().invitationId, 'stored body is the invitation');
      assert.equal(Object.prototype.hasOwnProperty.call(body, 'acceptToken'), false, `stored body has acceptToken: ${rawText(row!.response_body).slice(0, 300)}`);
      assert.equal(rawText(row!.response_body).includes(token), false, 'raw stored response_body contains the plaintext token');
      assert.equal(rawText(row!.response_body).includes(token.slice(4)), false, 'raw stored response_body contains the token secret part');
      const acc = await app.inject({ method: 'POST', url: '/v1/invitations/accept', headers: authHeaders(g, IDS.schoolOak, randomUUID()), payload: { token } });
      assert.equal(acc.statusCode, 200, `token from first 201 must still work: ${acc.body}`);
      assert.ok(acc.json().acceptedAt);
    });

    it('(2) same-key replay returns the same invitation (201, no new row) without acceptToken, before and after the token is used', async () => {
      const g = await guardian();
      const key = randomUUID();
      const body = { guardianUserId: g, studentId: IDS.studentAlice, permissions: ['view_today'], note: 'P2-105 replay' };
      const first = await create(key, body);
      assert.equal(first.statusCode, 201, first.body);
      const token = first.json().acceptToken as string;
      const r1 = await create(key, body);
      assert.equal(r1.statusCode, 201, `replay keeps stored status: ${r1.body}`);
      assert.equal(r1.json().invitationId, first.json().invitationId);
      assert.equal(r1.json().version, first.json().version);
      assert.equal('acceptToken' in r1.json(), false, `replay before use returned acceptToken: ${r1.body}`);
      assert.equal(r1.body.includes(token), false);
      assert.equal(await inviteCount(g), 1, 'replay created no new invitation');
      const acc = await app.inject({ method: 'POST', url: '/v1/invitations/accept', headers: authHeaders(g, IDS.schoolOak, randomUUID()), payload: { token } });
      assert.equal(acc.statusCode, 200, acc.body);
      const r2 = await create(key, body);
      assert.equal(r2.statusCode, 201, r2.body);
      assert.equal(r2.json().invitationId, first.json().invitationId);
      assert.equal('acceptToken' in r2.json(), false, `replay after use returned acceptToken: ${r2.body}`);
      assert.equal(r2.body.includes(token), false);
      assert.equal(await inviteCount(g), 1);
    });

    it('(4) same key with a different body → 409 IDEMPOTENCY_KEY_REUSE; stored request_hash and body unchanged', async () => {
      const g = await guardian();
      const key = randomUUID();
      const body = { guardianUserId: g, studentId: IDS.studentAlice, permissions: ['view_today'] };
      const first = await create(key, body);
      assert.equal(first.statusCode, 201, first.body);
      const before = await stored(key);
      assert.equal(before?.request_hash, sha256(JSON.stringify(body)), 'request hash is over the request body');
      const reuse = await create(key, { ...body, note: 'different' });
      assert.equal(reuse.statusCode, 409, reuse.body);
      assert.equal(reuse.json().code, 'IDEMPOTENCY_KEY_REUSE');
      assert.equal('acceptToken' in reuse.json(), false);
      const afterRow = await stored(key);
      assert.equal(afterRow?.request_hash, before?.request_hash);
      assert.deepEqual(parsed(afterRow?.response_body), parsed(before?.response_body));
      assert.equal(await inviteCount(g), 1, 'key reuse created nothing');
      const replay = await create(key, body);
      assert.equal(replay.statusCode, 201, 'original body still replays');
      assert.equal(replay.json().invitationId, first.json().invitationId);
    });
  });
}
