/**
 * TASK-P2-104 (a): guardian invitation expiry on every driver (follow-up of the P2-103 DTO audit).
 * guardianService acceptInvitation (POST /v1/invitations/accept) and decideInvitation
 * (POST /v1/invitations/:id/approve | /deny) both run the SEC-013 lazy expire (SQL `expires_at <= ?`)
 * and then an in-code check `String(invite.expires_at) <= new Date().toISOString()`.
 * On pg / PGlite `expires_at` is a TIMESTAMPTZ read back as a JS Date, so String(Date) is
 * "Sun Oct 25 2026 …" and the text comparison with "2026-…Z" is always false.
 *
 * Cases per path (accept, approve, deny), invitation rows inserted with a DB-set expires_at:
 *   expired       expires_at 1 h in the past before the request (lazy-expire path) → 409 INVITATION_EXPIRED
 *   backstop      the invitation expires between the lazy expire and the check (a test-only DbClient
 *                 proxy sets expires_at 1 h in the past right after the lazy-expire UPDATE) → 409 INVITATION_EXPIRED
 *   boundary =    clock frozen (mock.timers Date) at T, expires_at = T after the lazy expire → expired (`<=`)
 *   boundary +1ms expires_at = T + 1 ms after the lazy expire → not expired → 200
 *   control       expires_at 1 h in the future → 200
 * A refusal writes nothing for the request: accepted_at / decided_* stay NULL, no relationship, no
 * idempotency record, no non-expiry audit row. (The SEC-013 lazy expire still moves an open row that is
 * already past expires_at to state 'expired', version + 1, and P2-123j AU-1 writes one
 * guardian_invitation.expired audit row when that CAS changes exactly one row.)
 * Drivers: sqljs + PGlite; RG_TEST_TCP_PG=1 adds throwaway TCP pg. Synthetic only.
 */
import { describe, it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { DbClient } from '../src/db/client.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { sha256 } from '../src/util/hash.js';
import { authHeaders } from './helpers/authHeaders.js';
import { TEST_DRIVERS, openTestDb } from './helpers/testDrivers.js';

type Path = 'accept' | 'approve' | 'deny';
type Case = 'expired' | 'backstop' | 'boundary-equal' | 'boundary-plus-1ms' | 'control';
const HOUR = 3_600_000;
const OPEN = 'pending_school_approval';

for (const driver of TEST_DRIVERS) {
  describe(`P2-104 invitation expiry (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    /** Armed per request: runs once, right after the lazy-expire UPDATE statement. */
    let afterLazyExpire: (() => Promise<void>) | null = null;

    before(async () => {
      db = await openTestDb(driver);
      const hooked = new Proxy(db, {
        get(target, prop, receiver) {
          const isExpireSelect = (sql: string) =>
            /FROM\s+guardian_invitation/i.test(sql) && /expires_at\s*<=/.test(sql);
          if (prop === 'all') {
            return async (sql: string, params?: unknown[]) => {
              const r = await (target.all as (s: string, p?: unknown[]) => Promise<unknown>).call(target, sql, params);
              // P2-123j: expireOpenInvitations is per-row CAS; the SELECT always runs
              // even when no row is overdue, so backstop/boundary hooks still fire.
              if (afterLazyExpire && isExpireSelect(sql)) {
                const hook = afterLazyExpire;
                afterLazyExpire = null;
                await hook();
              }
              return r;
            };
          }
          if (prop === 'run') {
            return async (sql: string, params?: unknown[]) => {
              const r = await (target.run as (s: string, p?: unknown[]) => Promise<unknown>).call(target, sql, params);
              if (afterLazyExpire && /SET state = 'expired'/.test(sql)) {
                const hook = afterLazyExpire;
                afterLazyExpire = null;
                await hook();
              }
              return r;
            };
          }
          const v = Reflect.get(target, prop, receiver);
          return typeof v === 'function' ? v.bind(target) : v;
        },
      });
      app = await buildApp(hooked as DbClient);
      await app.ready();
    });
    after(async () => {
      mock.timers.reset();
      await app.close();
      await db.close();
    });

    const permsCol = () => (db.driver === 'sqljs' ? 'permissions_json' : 'permissions');
    const permVal = (p: string[]) => (db.driver === 'sqljs' ? JSON.stringify(p) : p);
    const count = async (sql: string, params: unknown[] = []) =>
      Number((await db.get<{ c: number }>(sql, params as never[]))?.c ?? 0);

    /** Fresh guardian (open-invite uniqueness is per guardian/student) + an open invitation row. */
    async function invite(expiresAt: string, accepted = false) {
      const guardian = randomUUID();
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-104 guardian', ?)`, [guardian, `${guardian.slice(-12)}@synthetic.invalid`]);
      await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, guardian, JSON.stringify(['guardian'])]);
      const id = randomUUID();
      const token = `inv_${randomBytes(24).toString('base64url')}`;
      await db.run(
        `INSERT INTO guardian_invitation
          (id, tenant_id, school_id, family_id, guardian_user_id, student_id, issued_by_user_id, state, ${permsCol()}, note, accept_token_hash, expires_at)
         VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, 'P2-104 synthetic', ?, ?)`,
        [id, IDS.tenant, IDS.schoolOak, guardian, IDS.studentAlice, IDS.userOakAdmin, OPEN, permVal(['view_today']), sha256(token), expiresAt],
      );
      // P2-123a: approve expiry probes need an accepted fixture; acceptance/version races have their own suite.
      if (accepted) await db.run(`UPDATE guardian_invitation SET accepted_at = ? WHERE id = ?`, ['2026-01-01T00:00:00.000Z', id]);
      return { id, token, guardian };
    }
    async function row(id: string) {
      const r = await db.get<Record<string, unknown>>(
        `SELECT state, version, accepted_at, decided_at, decided_by_user_id FROM guardian_invitation WHERE id = ?`, [id]);
      return {
        state: String(r?.state), version: Number(r?.version),
        acceptedAt: r?.accepted_at == null ? null : 'set', decidedAt: r?.decided_at == null ? null : 'set',
        decidedBy: r?.decided_by_user_id == null ? null : String(r.decided_by_user_id),
      };
    }
    async function writes(guardian: string, invitationId: string) {
      return {
        rel: await count(`SELECT COUNT(*) AS c FROM guardian_student_relationship WHERE guardian_user_id = ?`, [guardian]),
        idem: await count(`SELECT COUNT(*) AS c FROM idempotency_record`),
        auditOther: await count(`SELECT COUNT(*) AS c FROM audit_event WHERE action <> 'guardian_invitation.expired'`),
        inviteExpired: await count(`SELECT COUNT(*) AS c FROM audit_event WHERE action = 'guardian_invitation.expired' AND entity_id = ?`, [invitationId]),
      };
    }
    function call(path: Path, inv: { id: string; token: string; guardian: string }) {
      if (path === 'accept') {
        return app.inject({ method: 'POST', url: '/v1/invitations/accept', headers: authHeaders(inv.guardian, IDS.schoolOak, randomUUID()), payload: { token: inv.token } });
      }
      return app.inject({ method: 'POST', url: `/v1/invitations/${inv.id}/${path}`, headers: authHeaders(IDS.userOakAdmin, IDS.schoolOak, randomUUID()), payload: { expectedVersion: 1 } });
    }
    const successState: Record<Path, string> = { accept: OPEN, approve: 'active', deny: 'denied' };

    for (const path of ['accept', 'approve', 'deny'] as Path[]) {
      it(`${path}: control (expires in 1 h) succeeds`, async () => {
        const inv = await invite(new Date(Date.now() + HOUR).toISOString(), path === 'approve');
        const r = await call(path, inv);
        assert.equal(r.statusCode, 200, r.body);
        assert.equal((await row(inv.id)).state, successState[path]);
      });

      it(`${path}: expired 1 h ago → 409 INVITATION_EXPIRED; only the existing lazy expire writes`, async () => {
        const inv = await invite(new Date(Date.now() - HOUR).toISOString(), path === 'approve');
        const w0 = await writes(inv.guardian, inv.id);
        const r = await call(path, inv);
        assert.equal(r.statusCode, 409, r.body);
        assert.equal(r.json().code, 'INVITATION_EXPIRED', r.body);
        assert.deepEqual(await row(inv.id), { state: 'expired', version: 2, acceptedAt: path === 'approve' ? 'set' : null, decidedAt: null, decidedBy: null }, 'SEC-013 lazy expire only');
        const w1 = await writes(inv.guardian, inv.id);
        assert.equal(w1.rel, w0.rel, 'refusal wrote a relationship');
        assert.equal(w1.idem, w0.idem, 'refusal wrote an idempotency row');
        assert.equal(w1.auditOther, w0.auditOther, 'refusal wrote a non-expiry audit row');
        // P2-123j / P2-120f AU-1: the lazy expire now writes one guardian_invitation.expired row.
        assert.equal(w1.inviteExpired, w0.inviteExpired + 1, 'lazy expire should write exactly one expiry audit row');
      });

      it(`${path}: backstop — expires after the lazy expire, before the check → 409 INVITATION_EXPIRED, nothing written`, async () => {
        const inv = await invite(new Date(Date.now() + HOUR).toISOString(), path === 'approve');
        const row0 = await row(inv.id);
        const w0 = await writes(inv.guardian, inv.id);
        afterLazyExpire = async () => {
          await db.run(`UPDATE guardian_invitation SET expires_at = ? WHERE id = ?`, [new Date(Date.now() - HOUR).toISOString(), inv.id]);
        };
        const r = await call(path, inv);
        assert.equal(afterLazyExpire, null, 'hook ran');
        assert.equal(r.statusCode, 409, `EXPIRED TOKEN NOT REFUSED (${path}): ${r.statusCode} ${r.body}`);
        assert.equal(r.json().code, 'INVITATION_EXPIRED', r.body);
        assert.deepEqual(await row(inv.id), row0, 'refusal changed the invitation row');
        assert.deepEqual(await writes(inv.guardian, inv.id), w0, 'refusal wrote a relationship / idempotency / audit row');
      });

      for (const [name, delta] of [['boundary-equal', 0], ['boundary-plus-1ms', 1]] as Array<[Case, number]>) {
        it(`${path}: ${name} (clock frozen at T, expires_at = T + ${delta} ms) → ${delta === 0 ? '409 INVITATION_EXPIRED' : '200'}`, async () => {
          const T = Date.now() + 10 * HOUR;
          const inv = await invite(new Date(T + HOUR).toISOString(), path === 'approve');
          const row0 = await row(inv.id);
          const w0 = await writes(inv.guardian, inv.id);
          afterLazyExpire = async () => {
            await db.run(`UPDATE guardian_invitation SET expires_at = ? WHERE id = ?`, [new Date(T + delta).toISOString(), inv.id]);
          };
          mock.timers.enable({ apis: ['Date'], now: T });
          let r;
          try {
            r = await call(path, inv);
          } finally {
            mock.timers.reset();
          }
          assert.equal(afterLazyExpire, null, 'hook ran');
          if (delta === 0) {
            assert.equal(r.statusCode, 409, `EXPIRED TOKEN NOT REFUSED at boundary (${path}): ${r.statusCode} ${r.body}`);
            assert.equal(r.json().code, 'INVITATION_EXPIRED', r.body);
            assert.deepEqual(await row(inv.id), row0);
            assert.deepEqual(await writes(inv.guardian, inv.id), w0);
          } else {
            assert.equal(r.statusCode, 200, r.body);
            assert.equal((await row(inv.id)).state, successState[path]);
          }
        });
      }
    }
  });
}
