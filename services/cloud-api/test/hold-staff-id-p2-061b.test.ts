/**
 * TASK-P2-061b — hold with a non-string responsibleStaffId (number, object, array, boolean) →
 * 422 RESPONSIBLE_STAFF_INVALID (matching retain since P2-061), nothing written. Synthetic only.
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

const ADMIN = '33333333-3333-4333-8333-333333506b01';
const PICKUP = '33333333-3333-4333-8333-333333506b02';
const STAFF = '33333333-3333-4333-8333-333333506b03';

for (const driver of ['sqljs', 'pglite'] as const) {
  describe(`P2-061b hold responsibleStaffId types (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    let sid = '';
    const inject = (url: string, actor: string, body: unknown) =>
      app.inject({ method: 'POST', url, headers: authHeaders(actor, IDS.schoolOak, randomUUID()), payload: body as object });
    const count = async (sql: string) => Number((await db.get<{ c: number }>(sql))?.c ?? 0);
    async function insertUser(id: string, roles: string[]) {
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`, [id, 'P2-061b', `${id.slice(-8)}@synthetic.invalid`]);
      await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [
        randomUUID(), IDS.tenant, IDS.schoolOak, id, JSON.stringify(roles),
      ]);
    }
    async function newDismissal(): Promise<string> {
      const id = randomUUID();
      await db.run(`DELETE FROM student_dismissal WHERE session_id = ? AND student_id = ?`, [sid, IDS.studentAlice]);
      await db.run(
        `INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version) VALUES (?, ?, ?, ?, ?, NULL, 'ready_for_pickup', 1)`,
        [id, IDS.tenant, IDS.schoolOak, sid, IDS.studentAlice],
      );
      return id;
    }
    before(async () => {
      db = driver === 'sqljs'
        ? await openCloudDb({ driver: 'sqljs', filePath: null, seed: seedSyntheticFixture })
        : await openCloudDb({ driver: 'pglite', pgliteMemory: true, seed: seedSyntheticFixture });
      await insertUser(ADMIN, ['school_admin']);
      await insertUser(PICKUP, ['pickup_staff']);
      await insertUser(STAFF, ['classroom_staff']);
      app = await buildApp(db);
      await app.ready();
      const c = await inject('/v1/sessions', ADMIN, { schoolId: IDS.schoolOak, schoolDate: schoolDateOffset(1), mode: 'STANDARD', policyRevision: 1 });
      assert.equal(c.statusCode, 201, c.body);
      sid = c.json().sessionId;
      assert.equal((await inject(`/v1/sessions/${sid}/start`, ADMIN, { expectedVersion: 1 })).statusCode, 200);
    });
    after(async () => {
      await app.close();
      await db.close();
    });

    for (const [label, value] of [['number', 12345], ['object', { id: STAFF }], ['array', [STAFF]], ['boolean', true]] as const) {
      it(`hold responsibleStaffId ${label} → 422 RESPONSIBLE_STAFF_INVALID, nothing written`, async () => {
        const dis = await newDismissal();
        const audits = await count(`SELECT COUNT(*) AS c FROM audit_event`);
        const idem = await count(`SELECT COUNT(*) AS c FROM idempotency_record`);
        const outbox = await count(`SELECT COUNT(*) AS c FROM outbox_event`);
        const r = await inject(`/v1/dismissals/${dis}/hold`, PICKUP, { expectedVersion: 1, reason: 'Synthetic', responsibleStaffId: value });
        assert.equal(r.statusCode, 422, r.body);
        assert.equal(r.json().code, 'RESPONSIBLE_STAFF_INVALID');
        assert.equal(await count(`SELECT COUNT(*) AS c FROM audit_event`), audits);
        assert.equal(await count(`SELECT COUNT(*) AS c FROM idempotency_record`), idem);
        assert.equal(await count(`SELECT COUNT(*) AS c FROM outbox_event`), outbox);
        const row = await db.get<{ state: string; version: number; held_responsible_staff_id: string | null }>(
          `SELECT state, version, held_responsible_staff_id FROM student_dismissal WHERE id = ?`, [dis]);
        assert.equal(String(row?.state), 'ready_for_pickup');
        assert.equal(Number(row?.version), 1);
        assert.equal(row?.held_responsible_staff_id ?? null, null);
      });
    }

    it('control: hold with a valid string staff id → 200', async () => {
      const dis = await newDismissal();
      const r = await inject(`/v1/dismissals/${dis}/hold`, PICKUP, { expectedVersion: 1, reason: 'Synthetic', responsibleStaffId: STAFF });
      assert.equal(r.statusCode, 200, r.body);
    });
  });
}
