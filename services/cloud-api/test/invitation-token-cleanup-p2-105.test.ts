/**
 * TASK-P2-105 cleanup: stripInvitationAcceptTokens on sqljs, PGlite (+ TCP pg with RG_TEST_TCP_PG=1).
 * Legacy rows are written exactly as before the fix (completeIdempotent with the full 201 body).
 * Checks: dry run counts and writes nothing; apply removes only acceptToken on POST /v1/invitations rows;
 * other routes, other fields and token-free rows are unchanged; a re-run matches and changes 0 rows; a
 * same-key replay still works (201, same invitation, no token); the token still accepts (hash separate).
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { DbClient } from '../src/db/client.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { completeIdempotent } from '../src/services/idempotency.js';
import { stripInvitationAcceptTokens } from '../src/db/cleanup/stripInvitationAcceptTokens.js';
import { authHeaders } from './helpers/authHeaders.js';
import { TEST_DRIVERS, openTestDb } from './helpers/testDrivers.js';

const ROUTE = 'POST /v1/invitations';
const parsed = (v: unknown) => (v == null ? null : typeof v === 'string' ? JSON.parse(v) : v) as Record<string, unknown> | null;

for (const driver of TEST_DRIVERS) {
  describe(`P2-105 cleanup strips legacy acceptToken from idempotency rows (${driver})`, { concurrency: 1 }, () => {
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

    const all = async () =>
      (await db.all<{ actor_id: string; route: string; target: string; key: string; request_hash: string; response_status: number; response_body: unknown }>(
        `SELECT actor_id, route, target, key, request_hash, response_status, response_body FROM idempotency_record ORDER BY route, key`,
      )).map((r) => ({ ...r, response_status: Number(r.response_status), response_body: parsed(r.response_body) }));

    it('dry run counts, apply strips only acceptToken, re-run changes 0, replay and accept still work', async () => {
      const g = randomUUID();
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-105 guardian', ?)`, [g, `${g.slice(-12)}@synthetic.invalid`]);
      await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, g, JSON.stringify(['guardian'])]);
      const reqBody = { guardianUserId: g, studentId: IDS.studentAlice, permissions: ['view_today'], note: 'P2-105 legacy' };
      const created = await app.inject({ method: 'POST', url: '/v1/invitations', headers: authHeaders(IDS.userOakAdmin, IDS.schoolOak, randomUUID()), payload: reqBody });
      assert.equal(created.statusCode, 201, created.body);
      const full = created.json() as Record<string, unknown>;
      const token = full.acceptToken as string;
      assert.ok(token);
      // Legacy row, exactly as pre-fix register.ts stored it (full 201 body incl. acceptToken).
      const legacyKey = randomUUID();
      await completeIdempotent(db, { actorId: IDS.userOakAdmin, route: ROUTE, target: IDS.schoolOak, key: legacyKey, requestBody: reqBody, status: 201, body: full });
      // Controls: another route whose body has an acceptToken-named field (must stay), and a token-free invitation row.
      await completeIdempotent(db, { actorId: IDS.userOakAdmin, route: 'POST /v1/delegations', target: IDS.schoolOak, key: randomUUID(), requestBody: { x: 1 }, status: 201, body: { delegationId: 'd-synthetic', acceptToken: 'not-an-invitation-row' } });
      await completeIdempotent(db, { actorId: IDS.userOakAdmin, route: ROUTE, target: IDS.schoolOak, key: randomUUID(), requestBody: { y: 1 }, status: 201, body: { invitationId: 'i-synthetic', note: null } });

      const legacyReplay = await app.inject({ method: 'POST', url: '/v1/invitations', headers: authHeaders(IDS.userOakAdmin, IDS.schoolOak, legacyKey), payload: reqBody });
      assert.equal(legacyReplay.json().acceptToken, token, 'precondition: legacy row replays the token');

      const before = await all();
      const dry = await stripInvitationAcceptTokens(db, { dryRun: true });
      assert.deepEqual(dry, { driver: db.driver, dryRun: true, matched: 1, updated: 0 });
      assert.deepEqual(await all(), before, 'dry run writes nothing');

      const applied = await stripInvitationAcceptTokens(db, { dryRun: false });
      assert.deepEqual(applied, { driver: db.driver, dryRun: false, matched: 1, updated: 1 });
      const afterRows = await all();
      assert.equal(afterRows.length, before.length, 'no rows deleted or added');
      for (let i = 0; i < before.length; i++) {
        const b = before[i]!;
        const a = afterRows[i]!;
        assert.deepEqual({ ...a, response_body: null }, { ...b, response_body: null }, 'only response_body may change');
        if (b.key === legacyKey) {
          const { acceptToken: _t, ...rest } = b.response_body!;
          assert.deepEqual(a.response_body, rest, 'only acceptToken removed from the legacy row');
          assert.equal(JSON.stringify(a.response_body).includes(token), false);
        } else {
          assert.deepEqual(a.response_body, b.response_body, `row ${b.route} ${b.key} unchanged`);
        }
      }

      const rerun = await stripInvitationAcceptTokens(db, { dryRun: false });
      assert.deepEqual(rerun, { driver: db.driver, dryRun: false, matched: 0, updated: 0 }, 're-run changes 0 rows');
      assert.deepEqual(await all(), afterRows);

      const replay = await app.inject({ method: 'POST', url: '/v1/invitations', headers: authHeaders(IDS.userOakAdmin, IDS.schoolOak, legacyKey), payload: reqBody });
      assert.equal(replay.statusCode, 201, replay.body);
      assert.equal(replay.json().invitationId, full.invitationId);
      assert.equal('acceptToken' in replay.json(), false, replay.body);
      const reuse = await app.inject({ method: 'POST', url: '/v1/invitations', headers: authHeaders(IDS.userOakAdmin, IDS.schoolOak, legacyKey), payload: { ...reqBody, note: 'other' } });
      assert.equal(reuse.statusCode, 409);
      assert.equal(reuse.json().code, 'IDEMPOTENCY_KEY_REUSE');

      const acc = await app.inject({ method: 'POST', url: '/v1/invitations/accept', headers: authHeaders(g, IDS.schoolOak, randomUUID()), payload: { token } });
      assert.equal(acc.statusCode, 200, `token still accepts after cleanup: ${acc.body}`);
    });
  });
}
