/**
 * TASK-P2-050d — retain responsible-staff parity and hold/retain audit atomicity.
 *  1) Retain uses hold's exact responsible-staff check: inactive, other-school, unknown or
 *     non-staff responsibleStaffId → 422 RESPONSIBLE_STAFF_INVALID (was 403 CROSS_SCHOOL_DENIED for
 *     inactive / other-school). Who may call retain is unchanged.
 *  2) The hold_dismissal / retain_dismissal audit row is written inside the state-change
 *     transaction (with the dismissal update and the P2-050b detail write). Forced failures:
 *     (a) audit insert fails → state, version, stored detail, audit, outbox unchanged;
 *     (b) a failure after the audit write in the same transaction → audit row absent.
 * Forced failures use a DB trigger on each driver (same technique as P2-042d/P2-042f/P2-048b).
 * Synthetic, test-local identities only. Oak seed and userOakRcc untouched.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import {seedSyntheticFixture, SEED_SCHOOL_DATE} from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { authHeaders } from './helpers/authHeaders.js';

/** Days after the seeded school-local date. UTC date-only math so DST cannot skip or duplicate a day. */
function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

const ADMIN = '33333333-3333-4333-8333-3333335050d1'; // school_admin (session create)
const PICKUP = '33333333-3333-4333-8333-3333335050d2'; // pickup_staff: hold/retain actor (not userOakRcc)
const STAFF = '33333333-3333-4333-8333-3333335050d3'; // classroom_staff: valid responsible staff
const GUARDIAN = '33333333-3333-4333-8333-3333335050d4'; // guardian-only active member at Oak
const INACTIVE = '33333333-3333-4333-8333-3333335050d5'; // classroom_staff at Oak, membership deactivated
const PINE_STAFF = '33333333-3333-4333-8333-3333335050d6'; // classroom_staff at Pine only
const UNKNOWN = '33333333-3333-4333-8333-3333335050d7'; // no app_user, no membership

for (const driver of ['sqljs', 'pglite'] as const) {
  describe(`P2-050d retain staff check + hold/retain audit in the transaction (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    let dateSeq = 0;

    const inject = (method: 'GET' | 'POST', url: string, actorId: string, body?: unknown) =>
      app.inject({
        method,
        url,
        headers: authHeaders(actorId, IDS.schoolOak, randomUUID()),
        payload: body as object | undefined,
      });

    async function insertUser(id: string, roles: string[], school: string = IDS.schoolOak, deactivated = false) {
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`, [
        id,
        `P2-050d ${roles.join('+')}`,
        `${id.slice(-8)}@synthetic.invalid`,
      ]);
      await db.run(
        `INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version, deactivated_at) VALUES (?, ?, ?, ?, ?, 1, ?)`,
        [randomUUID(), IDS.tenant, school, id, JSON.stringify(roles), deactivated ? new Date().toISOString() : null],
      );
    }
    async function count(sql: string, params: string[] = []): Promise<number> {
      return Number((await db.get<{ c: number }>(sql, params))?.c ?? 0);
    }
    async function newSession(): Promise<string> {
      dateSeq += 1;
      const create = await inject('POST', '/v1/sessions', ADMIN, {
        schoolId: IDS.schoolOak,
        schoolDate: schoolDateOffset(dateSeq),
        mode: 'STANDARD',
        policyRevision: 1,
      });
      assert.equal(create.statusCode, 201, create.body);
      const sessionId = create.json().sessionId as string;
      const start = await inject('POST', `/v1/sessions/${sessionId}/start`, ADMIN, { expectedVersion: 1 });
      assert.equal(start.statusCode, 200, start.body);
      return sessionId;
    }
    async function newDismissal(studentId: string = IDS.studentAlice): Promise<string> {
      const sid = await newSession();
      const id = randomUUID();
      await db.run(
        `INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version)
         VALUES (?, ?, ?, ?, ?, NULL, 'ready_for_pickup', 1)`,
        [id, IDS.tenant, IDS.schoolOak, sid, studentId],
      );
      return id;
    }
    async function stored(id: string) {
      const r = await db.get<Record<string, unknown>>(
        `SELECT state, version, release_commit_id, held_responsible_staff_id, hold_disposition, hold_reason,
                retain_safe_disposition, retain_responsible_staff_id
         FROM student_dismissal WHERE id = ?`,
        [id],
      );
      assert.ok(r);
      return {
        state: String(r.state),
        version: Number(r.version),
        releaseCommitId: r.release_commit_id ?? null,
        heldStaff: r.held_responsible_staff_id == null ? null : String(r.held_responsible_staff_id),
        disposition: r.hold_disposition ?? null,
        reason: r.hold_reason ?? null,
        safeDisposition: r.retain_safe_disposition ?? null,
        retainStaff: r.retain_responsible_staff_id == null ? null : String(r.retain_responsible_staff_id),
      };
    }
    async function auditFor(id: string) {
      return await db.all<{ action: string; state_version: number; reason: string | null; actor_id: string }>(
        `SELECT action, state_version, reason, actor_id FROM audit_event WHERE entity_type = 'student_dismissal' AND entity_id = ?`,
        [id],
      );
    }
    async function globalCounts() {
      return {
        audit: await count(`SELECT COUNT(*) AS c FROM audit_event`),
        outbox: await count(`SELECT COUNT(*) AS c FROM outbox_event`),
        idem: await count(`SELECT COUNT(*) AS c FROM idempotency_record`),
        signals: await count(`SELECT COUNT(*) AS c FROM signal_command`),
      };
    }
    /** Raise inside the statement when `when` holds; same expression works on both drivers. */
    async function withTrigger(table: string, timing: string, when: string, fn: () => Promise<void>) {
      const name = `p2050d_${randomUUID().replace(/-/g, '').slice(0, 10)}`;
      if (db.driver === 'sqljs') {
        await db.exec(`CREATE TRIGGER ${name} ${timing} ON ${table} WHEN ${when} BEGIN SELECT RAISE(ABORT, 'p2050d forced'); END;`);
      } else {
        await db.exec(`CREATE FUNCTION ${name}_fn() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'p2050d forced'; RETURN NEW; END $$ LANGUAGE plpgsql;`);
        await db.exec(`CREATE TRIGGER ${name} ${timing} ON ${table} FOR EACH ROW WHEN (${when}) EXECUTE FUNCTION ${name}_fn();`);
      }
      try {
        await fn();
      } finally {
        await db.exec(db.driver === 'sqljs' ? `DROP TRIGGER ${name};` : `DROP TRIGGER ${name} ON ${table}; DROP FUNCTION ${name}_fn();`);
      }
    }
    const retainBody = (responsibleStaffId: string, expectedVersion = 1) => ({
      expectedVersion,
      reason: 'sibling stay',
      responsibleStaffId,
      safeDisposition: 'office_supervised',
    });

    before(async () => {
      db =
        driver === 'sqljs'
          ? await openCloudDb({ driver: 'sqljs', filePath: null, seed: seedSyntheticFixture })
          : await openCloudDb({ driver: 'pglite', pgliteMemory: true, seed: seedSyntheticFixture });
      await insertUser(ADMIN, ['school_admin']);
      await insertUser(PICKUP, ['pickup_staff']);
      await insertUser(STAFF, ['classroom_staff']);
      await insertUser(GUARDIAN, ['guardian']);
      await insertUser(INACTIVE, ['classroom_staff'], IDS.schoolOak, true);
      await insertUser(PINE_STAFF, ['classroom_staff'], IDS.schoolPine);
      app = await buildApp(db);
      await app.ready();
    });
    after(async () => {
      await app.close();
      await db.close();
    });

    // ---- 1) responsible-staff parity -------------------------------------------------------
    it('retain: inactive, other-school, unknown and non-staff responsibleStaffId → 422 RESPONSIBLE_STAFF_INVALID, same as hold; nothing written', async () => {
      const dis = await newDismissal();
      const s0 = await stored(dis);
      const g0 = await globalCounts();
      for (const staff of [INACTIVE, PINE_STAFF, UNKNOWN, GUARDIAN]) {
        const retain = await inject('POST', `/v1/dismissals/${dis}/retain`, PICKUP, retainBody(staff));
        assert.equal(retain.statusCode, 422, `retain ${staff}: ${retain.body}`);
        assert.equal(retain.json().code, 'RESPONSIBLE_STAFF_INVALID');
        const hold = await inject('POST', `/v1/dismissals/${dis}/hold`, PICKUP, { expectedVersion: 1, responsibleStaffId: staff });
        assert.equal(hold.statusCode, 422, `hold ${staff}: ${hold.body}`);
        assert.equal(hold.json().code, 'RESPONSIBLE_STAFF_INVALID');
      }
      assert.deepEqual(await stored(dis), s0);
      assert.deepEqual(await globalCounts(), g0);
      assert.deepEqual(await auditFor(dis), []);
    });

    it('retain: the userPineRcc (other-school) case from rcc-gaps-w1-012 is 422, not 403', async () => {
      const dis = await newDismissal(IDS.studentBob);
      const res = await inject('POST', `/v1/dismissals/${dis}/retain`, PICKUP, retainBody(IDS.userPineRcc));
      assert.equal(res.statusCode, 422, res.body);
      assert.equal(res.json().code, 'RESPONSIBLE_STAFF_INVALID');
    });

    it('retain: other behavior unchanged — valid staff succeeds; required-field 400s and stale 409 unchanged; caller gate unchanged', async () => {
      const dis = await newDismissal(IDS.studentCarol);
      const cases: Array<[Record<string, unknown>, number, string]> = [
        [{ ...retainBody(STAFF), reason: ' ' }, 400, 'REASON_REQUIRED'],
        [{ ...retainBody(STAFF), responsibleStaffId: '' }, 400, 'RESPONSIBLE_STAFF_REQUIRED'],
        [{ ...retainBody(STAFF), safeDisposition: '' }, 400, 'SAFE_DISPOSITION_REQUIRED'],
        [retainBody(STAFF, 9), 409, 'VERSION_CONFLICT'],
      ];
      for (const [body, status, code] of cases) {
        const res = await inject('POST', `/v1/dismissals/${dis}/retain`, PICKUP, body);
        assert.equal(res.statusCode, status, res.body);
        assert.equal(res.json().code, code);
      }
      // A guardian caller is still refused by the role gate (not by the staff check).
      const g = await inject('POST', `/v1/dismissals/${dis}/retain`, GUARDIAN, retainBody(STAFF));
      assert.equal(g.statusCode, 403, g.body);
      assert.notEqual(g.json().code, 'RESPONSIBLE_STAFF_INVALID');
      assert.deepEqual(await auditFor(dis), []);

      const ok = await inject('POST', `/v1/dismissals/${dis}/retain`, PICKUP, retainBody(STAFF));
      assert.equal(ok.statusCode, 200, ok.body);
      assert.equal(ok.json().state, 'dismissed_other_method');
      assert.equal(ok.json().responsibleStaffId, STAFF);
      const audit = await auditFor(dis);
      assert.equal(audit.length, 1);
      assert.equal(audit[0]!.action, 'retain_dismissal');
      assert.equal(Number(audit[0]!.state_version), 2);
      assert.equal(audit[0]!.actor_id, PICKUP);
      assert.equal(audit[0]!.reason, `sibling stay | disposition=office_supervised | staff=${STAFF}`);
    });

    it('hold: success writes exactly one hold_dismissal audit row at the new version', async () => {
      const dis = await newDismissal();
      const res = await inject('POST', `/v1/dismissals/${dis}/hold`, PICKUP, { expectedVersion: 1, reason: 'lane blocked', responsibleStaffId: STAFF });
      assert.equal(res.statusCode, 200, res.body);
      const audit = await auditFor(dis);
      assert.equal(audit.length, 1);
      assert.equal(audit[0]!.action, 'hold_dismissal');
      assert.equal(Number(audit[0]!.state_version), 2);
      assert.equal(audit[0]!.reason, 'lane blocked');
    });

    // ---- 2) audit inside the state-change transaction --------------------------------------
    for (const op of ['hold', 'retain'] as const) {
      const action = op === 'hold' ? 'hold_dismissal' : 'retain_dismissal';
      const disposition = op === 'hold' ? 'held' : 'retained';
      const body = op === 'hold' ? { expectedVersion: 1, reason: 'lane blocked', responsibleStaffId: STAFF } : retainBody(STAFF);

      it(`${op}: (a) audit insert fails → 500; state, version, stored detail, audit, outbox unchanged`, async () => {
        const dis = await newDismissal();
        const s0 = await stored(dis);
        const g0 = await globalCounts();
        await withTrigger('audit_event', 'BEFORE INSERT', `NEW.action = '${action}'`, async () => {
          const res = await inject('POST', `/v1/dismissals/${dis}/${op}`, PICKUP, body);
          assert.equal(res.statusCode, 500, res.body);
        });
        assert.deepEqual(await stored(dis), s0);
        assert.deepEqual(await globalCounts(), g0);
        assert.deepEqual(await auditFor(dis), []);
        // Nothing was half-applied: the same request now succeeds from version 1.
        const retry = await inject('POST', `/v1/dismissals/${dis}/${op}`, PICKUP, body);
        assert.equal(retry.statusCode, 200, retry.body);
        assert.equal((await stored(dis)).version, 2);
        assert.equal((await auditFor(dis)).length, 1);
      });

      it(`${op}: (b) failure after the audit write in the same transaction → audit row absent, row unchanged`, async () => {
        const dis = await newDismissal();
        const s0 = await stored(dis);
        const g0 = await globalCounts();
        // The detail write (hold_disposition) runs after the audit insert inside the transaction.
        await withTrigger('student_dismissal', 'BEFORE UPDATE', `NEW.hold_disposition = '${disposition}'`, async () => {
          const res = await inject('POST', `/v1/dismissals/${dis}/${op}`, PICKUP, body);
          assert.equal(res.statusCode, 500, res.body);
        });
        assert.deepEqual(await auditFor(dis), [], 'audit row rolled back with the transaction');
        assert.deepEqual(await stored(dis), s0);
        assert.deepEqual(await globalCounts(), g0);
      });
    }
  });
}
