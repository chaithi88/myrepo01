/**
 * TASK-P2-105b cleanup: stripDelegationClaimTokens on sqljs, PGlite (+ TCP pg with RG_TEST_TCP_PG=1).
 * Legacy rows are written exactly as before the fix (completeIdempotent with the full 201 body).
 * Checks: dry run counts and writes nothing; apply removes only claimToken on POST /v1/delegations rows;
 * other routes (incl. an invitation row with an acceptToken and another route with a claimToken-named field),
 * other fields (claimExpiresAt stays) and token-free rows are unchanged; a re-run matches and changes 0 rows;
 * a same-key replay still works (201, same delegation, no token); the claim still resolves (hash separate).
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { DbClient } from '../src/db/client.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { completeIdempotent } from '../src/services/idempotency.js';
import { stripDelegationClaimTokens } from '../src/db/cleanup/stripDelegationClaimTokens.js';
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
const parsed = (v: unknown) => (v == null ? null : typeof v === 'string' ? JSON.parse(v) : v) as Record<string, unknown> | null;

for (const driver of TEST_DRIVERS) {
  describe(`P2-105b cleanup strips legacy claimToken from idempotency rows (${driver})`, { concurrency: 1 }, () => {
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

    it('dry run counts, apply strips only claimToken, re-run changes 0, replay and claim still work', async () => {
      const reqBody = {
        studentId: IDS.studentJordan, schoolDate: schoolDateOffset(1), windowStart: `${schoolDateOffset(1)}T21:00:00.000Z`, windowEnd: '2099-12-01T21:40:00.000Z' /* KEEP: far-future window end, not a session schoolDate */,
        delegateName: `P2105b legacy ${randomUUID().slice(0, 8)}`, delegateContact: '+15555551051', consentAcknowledged: true,
      };
      const created = await app.inject({ method: 'POST', url: '/v1/delegations', headers: authHeaders(GUARDIAN, IDS.schoolOak, randomUUID()), payload: reqBody });
      assert.equal(created.statusCode, 201, created.body);
      const full = created.json() as Record<string, unknown>;
      const token = full.claimToken as string;
      assert.ok(token);
      assert.ok(full.claimExpiresAt);
      // Legacy row, exactly as pre-fix register.ts stored it (full 201 body incl. claimToken).
      const legacyKey = randomUUID();
      await completeIdempotent(db, { actorId: GUARDIAN, route: ROUTE, target: IDS.schoolOak, key: legacyKey, requestBody: reqBody, status: 201, body: full });
      // Controls: another route with a claimToken-named field (must stay), an invitation row with acceptToken (P2-105's
      // job, must stay), and a token-free delegation row.
      await completeIdempotent(db, { actorId: GUARDIAN, route: 'POST /v1/delegations/x/revoke', target: IDS.schoolOak, key: randomUUID(), requestBody: { x: 1 }, status: 200, body: { delegationId: 'd-synthetic', claimToken: 'not-a-create-row' } });
      await completeIdempotent(db, { actorId: IDS.userOakAdmin, route: 'POST /v1/invitations', target: IDS.schoolOak, key: randomUUID(), requestBody: { y: 1 }, status: 201, body: { invitationId: 'i-synthetic', acceptToken: 'inv_synthetic_control', claimToken: 'not-a-delegation-row' } });
      await completeIdempotent(db, { actorId: GUARDIAN, route: ROUTE, target: IDS.schoolOak, key: randomUUID(), requestBody: { z: 1 }, status: 201, body: { delegationId: 'd-synthetic-2', claimExpiresAt: null } });

      const legacyReplay = await app.inject({ method: 'POST', url: '/v1/delegations', headers: authHeaders(GUARDIAN, IDS.schoolOak, legacyKey), payload: reqBody });
      assert.equal(legacyReplay.json().claimToken, token, 'precondition: legacy row replays the token');

      const before = await all();
      const dry = await stripDelegationClaimTokens(db, { dryRun: true });
      assert.deepEqual(dry, { driver: db.driver, dryRun: true, matched: 1, updated: 0 });
      assert.deepEqual(await all(), before, 'dry run writes nothing');

      const applied = await stripDelegationClaimTokens(db, { dryRun: false });
      assert.deepEqual(applied, { driver: db.driver, dryRun: false, matched: 1, updated: 1 });
      const afterRows = await all();
      assert.equal(afterRows.length, before.length, 'no rows deleted or added');
      for (let i = 0; i < before.length; i++) {
        const b = before[i]!;
        const a = afterRows[i]!;
        assert.deepEqual({ ...a, response_body: null }, { ...b, response_body: null }, 'only response_body may change');
        if (b.key === legacyKey) {
          const { claimToken: _t, ...rest } = b.response_body!;
          assert.deepEqual(a.response_body, rest, 'only claimToken removed from the legacy row');
          assert.equal(a.response_body!.claimExpiresAt, full.claimExpiresAt, 'claimExpiresAt kept');
          assert.equal(JSON.stringify(a.response_body).includes(token), false);
        } else {
          assert.deepEqual(a.response_body, b.response_body, `row ${b.route} ${b.key} unchanged`);
        }
      }

      const rerun = await stripDelegationClaimTokens(db, { dryRun: false });
      assert.deepEqual(rerun, { driver: db.driver, dryRun: false, matched: 0, updated: 0 }, 're-run changes 0 rows');
      assert.deepEqual(await all(), afterRows);

      const replay = await app.inject({ method: 'POST', url: '/v1/delegations', headers: authHeaders(GUARDIAN, IDS.schoolOak, legacyKey), payload: reqBody });
      assert.equal(replay.statusCode, 201, replay.body);
      assert.equal(replay.json().delegationId, full.delegationId);
      assert.equal('claimToken' in replay.json(), false, replay.body);
      const reuse = await app.inject({ method: 'POST', url: '/v1/delegations', headers: authHeaders(GUARDIAN, IDS.schoolOak, legacyKey), payload: { ...reqBody, delegateName: `${reqBody.delegateName} other` } });
      assert.equal(reuse.statusCode, 409);
      assert.equal(reuse.json().code, 'IDEMPOTENCY_KEY_REUSE');

      const res = await app.inject({ method: 'GET', url: `/v1/claims/${encodeURIComponent(token)}`, remoteAddress: '10.105.99.1' });
      assert.equal(res.statusCode, 200, `claim still resolves after cleanup: ${res.body}`);
    });
  });
}
