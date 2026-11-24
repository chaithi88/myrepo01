/**
 * TASK-P2-050b — hold/retain detail on the dismissal read surfaces, to the P2-050c DismissalRow
 * contract on main (c5a7522). Teacher (P2-050) found GET /v1/dismissals, the session snapshot and
 * the SSE snapshot served no hold/retain detail (reason/safeDisposition lived only in audit text).
 *  - Migration 0015 (additive) persists disposition, reason, safeDisposition and retain staff on
 *    student_dismissal; held staff reuses held_responsible_staff_id (0013).
 *  - Hold and retain write them in the same transaction as the state change; toDto serves them on
 *    held/retained rows only. Old rows (no stored detail) serve the fields absent; no backfill.
 *  - Defect fix: retain applies hold's staff-role rule (422 RESPONSIBLE_STAFF_INVALID).
 *  - Reason validation unchanged (no new free-text surface; E1).
 * Synthetic, test-local identities only. Oak seed and userOakRcc untouched.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import initSqlJs from 'sql.js';
import type { FastifyInstance } from 'fastify';
import { openCloudDb, SqliteDb, type DbClient } from '../src/db/client.js';
import {seedSyntheticFixture, SEED_SCHOOL_DATE} from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { applySqliteAdditiveColumns } from '../src/db/sqlite-additive-columns.js';
import { authHeaders } from './helpers/authHeaders.js';

/** Days after the seeded school-local date. UTC date-only math so DST cannot skip or duplicate a day. */
function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-require-imports
const Ajv2020 = require('ajv/dist/2020') as new (opts: Record<string, unknown>) => {
  errorsText: (errors?: unknown[] | null) => string;
  addSchema: (s: unknown) => void;
  getSchema: (ref: string) => (((data: unknown) => boolean) & { errors?: unknown[] | null }) | undefined;
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const addFormats = require('ajv-formats') as (ajv: unknown) => void;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const yaml = require('js-yaml') as { load: (text: string) => any };

const here = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(here, '../../..');
const MIGRATION_PATH = path.join(REPO_ROOT, 'database/migrations/0015_p2_050b_dismissal_hold_detail.sql');
const MIGRATION_SQL = fs.readFileSync(MIGRATION_PATH, 'utf8');
const NEW_COLUMNS = ['hold_disposition', 'hold_reason', 'retain_safe_disposition', 'retain_responsible_staff_id'];
const DETAIL_KEYS = ['disposition', 'reason', 'safeDisposition', 'responsibleStaffId'];

// ---- DismissalRow / DismissalListResponse / SessionSnapshot from the committed OpenAPI (P2-050c)
const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
function toJsonSchema(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(toJsonSchema);
  if (!node || typeof node !== 'object') return node;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    if (k === 'nullable') continue;
    out[k] = toJsonSchema(v);
  }
  return (node as Record<string, unknown>).nullable === true ? { anyOf: [out, { type: 'null' }] } : out;
}
const openapi = yaml.load(fs.readFileSync(path.join(REPO_ROOT, 'packages/contracts/openapi/openapi.yaml'), 'utf8'));
ajv.addSchema({ $id: 'rideguard-openapi-p2050b', components: { schemas: toJsonSchema(openapi.components.schemas) } });
function assertSchema(name: string, data: unknown, label: string) {
  const v = ajv.getSchema(`rideguard-openapi-p2050b#/components/schemas/${name}`);
  assert.ok(v, `OpenAPI schema ${name} missing (P2-050c contract not on this base?)`);
  assert.ok(v(data), `${label} does not validate as ${name}: ${ajv.errorsText(v.errors)}`);
}

function parseSse(body: string): Array<{ event: string; data: Record<string, unknown> }> {
  const events: Array<{ event: string; data: Record<string, unknown> }> = [];
  for (const block of body.split('\n\n').map((b) => b.trim()).filter(Boolean)) {
    let event = 'message';
    const dataLines: string[] = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
    }
    if (dataLines.length) events.push({ event, data: JSON.parse(dataLines.join('\n')) });
  }
  return events;
}

const ADMIN = '33333333-3333-4333-8333-3333335050b1'; // school_admin (session create + broad reads)
const PICKUP = '33333333-3333-4333-8333-3333335050b2'; // pickup_staff: hold/retain actor (not userOakRcc)
const STAFF = '33333333-3333-4333-8333-3333335050b3'; // classroom_staff: responsible staff
const STAFF2 = '33333333-3333-4333-8333-3333335050b4'; // pickup_staff: responsible staff on retain
const GUARDIAN = '33333333-3333-4333-8333-3333335050b5'; // guardian-only active member at Oak
const INACTIVE = '33333333-3333-4333-8333-3333335050b6'; // classroom_staff, membership deactivated
const PINE_STAFF = '33333333-3333-4333-8333-3333335050b7'; // classroom_staff at Pine only

for (const driver of ['sqljs', 'pglite'] as const) {
  describe(`P2-050b dismissal hold/retain detail (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    let dateSeq = 0;

    const inject = (method: 'GET' | 'POST', url: string, actorId: string, body?: unknown, idem: string | null = randomUUID()) =>
      app.inject({
        method,
        url,
        headers: authHeaders(actorId, IDS.schoolOak, idem ?? undefined),
        payload: body as object | undefined,
      });

    async function insertUser(id: string, roles: string[], school: string = IDS.schoolOak, deactivated = false) {
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`, [
        id,
        `P2-050b ${roles.join('+')}`,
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
    async function insertDismissal(
      sessionId: string,
      studentId: string,
      state: string,
      extra: { heldStaff?: string | null } = {},
    ): Promise<string> {
      const id = randomUUID();
      await db.run(
        `INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version, held_responsible_staff_id)
         VALUES (?, ?, ?, ?, ?, NULL, ?, 1, ?)`,
        [id, IDS.tenant, IDS.schoolOak, sessionId, studentId, state, extra.heldStaff ?? null],
      );
      return id;
    }
    async function stored(id: string) {
      const r = await db.get<Record<string, unknown>>(
        `SELECT state, version, held_responsible_staff_id, hold_disposition, hold_reason, retain_safe_disposition, retain_responsible_staff_id
         FROM student_dismissal WHERE id = ?`,
        [id],
      );
      assert.ok(r);
      return {
        state: String(r.state),
        version: Number(r.version),
        heldStaff: r.held_responsible_staff_id == null ? null : String(r.held_responsible_staff_id),
        disposition: r.hold_disposition ?? null,
        reason: r.hold_reason ?? null,
        safeDisposition: r.retain_safe_disposition ?? null,
        retainStaff: r.retain_responsible_staff_id == null ? null : String(r.retain_responsible_staff_id),
      };
    }
    async function globalCounts() {
      return {
        audit: await count(`SELECT COUNT(*) AS c FROM audit_event`),
        outbox: await count(`SELECT COUNT(*) AS c FROM outbox_event`),
        idem: await count(`SELECT COUNT(*) AS c FROM idempotency_record`),
        signals: await count(`SELECT COUNT(*) AS c FROM signal_command`),
      };
    }

    /** The same row from all three read surfaces, each validated against the contract. */
    async function readAllSurfaces(sessionId: string, dismissalId: string) {
      const list = await inject('GET', `/v1/dismissals?sessionId=${sessionId}`, ADMIN, undefined, null);
      assert.equal(list.statusCode, 200, list.body);
      assertSchema('DismissalListResponse', list.json(), 'GET /v1/dismissals');
      const snap = await inject('GET', `/v1/sessions/${sessionId}/snapshot`, ADMIN, undefined, null);
      assert.equal(snap.statusCode, 200, snap.body);
      assertSchema('SessionSnapshot', snap.json(), 'GET snapshot');
      const sse = await inject('GET', `/v1/sessions/${sessionId}/events?maxDurationMs=100`, ADMIN, undefined, null);
      assert.equal(sse.statusCode, 200, sse.body);
      const sseSnap = parseSse(sse.body).find((e) => e.event === 'snapshot');
      assert.ok(sseSnap, 'SSE snapshot event');
      assertSchema('SessionSnapshot', sseSnap.data, 'SSE snapshot');
      const pick = (rows: Array<Record<string, unknown>>) => {
        const row = rows.find((r) => r.dismissalId === dismissalId);
        assert.ok(row, `row ${dismissalId} present`);
        assertSchema('DismissalRow', row, 'row');
        return row;
      };
      const out = {
        list: pick(list.json().dismissals),
        snapshot: pick(snap.json().dismissals),
        sse: pick(sseSnap.data.dismissals as Array<Record<string, unknown>>),
      };
      // The three surfaces carry identical rows.
      assert.deepEqual(out.snapshot, out.list);
      assert.deepEqual(out.sse, out.list);
      return out.list;
    }
    function detailOf(row: Record<string, unknown>) {
      return Object.fromEntries(DETAIL_KEYS.filter((k) => k in row).map((k) => [k, row[k]]));
    }

    before(async () => {
      db =
        driver === 'sqljs'
          ? await openCloudDb({ driver: 'sqljs', filePath: null, seed: seedSyntheticFixture })
          : await openCloudDb({ driver: 'pglite', pgliteMemory: true, seed: seedSyntheticFixture });
      await insertUser(ADMIN, ['school_admin']);
      await insertUser(PICKUP, ['pickup_staff']);
      await insertUser(STAFF, ['classroom_staff']);
      await insertUser(STAFF2, ['pickup_staff']);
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

    it('hold persists disposition/reason/responsibleStaffId in the state change and serves them on list, snapshot and SSE', async () => {
      const sid = await newSession();
      const dis = await insertDismissal(sid, IDS.studentAlice, 'ready_for_pickup');
      const res = await inject('POST', `/v1/dismissals/${dis}/hold`, PICKUP, {
        expectedVersion: 1,
        reason: 'waiting for office call',
        responsibleStaffId: STAFF,
      });
      assert.equal(res.statusCode, 200, res.body);
      assertSchema('DismissalRow', res.json(), 'hold response');
      assert.deepEqual(detailOf(res.json()), { disposition: 'held', reason: 'waiting for office call', responsibleStaffId: STAFF });

      assert.deepEqual(await stored(dis), {
        state: 'held',
        version: 2,
        heldStaff: STAFF,
        disposition: 'held',
        reason: 'waiting for office call',
        safeDisposition: null,
        retainStaff: null,
      });
      const row = await readAllSurfaces(sid, dis);
      assert.equal(row.state, 'held');
      assert.deepEqual(detailOf(row), { disposition: 'held', reason: 'waiting for office call', responsibleStaffId: STAFF });
      assert.equal('safeDisposition' in row, false, 'held rows carry no safeDisposition');
    });

    it('hold without reason or staff serves disposition held with null reason and responsibleStaffId', async () => {
      const sid = await newSession();
      const dis = await insertDismissal(sid, IDS.studentBob, 'staging_requested');
      const res = await inject('POST', `/v1/dismissals/${dis}/hold`, PICKUP, { expectedVersion: 1 });
      assert.equal(res.statusCode, 200, res.body);
      const row = await readAllSurfaces(sid, dis);
      assert.deepEqual(detailOf(row), { disposition: 'held', reason: null, responsibleStaffId: null });
    });

    it('retain persists reason/safeDisposition/responsibleStaffId in the state change and serves them on all three surfaces', async () => {
      const sid = await newSession();
      const dis = await insertDismissal(sid, IDS.studentAlice, 'ready_for_pickup');
      const res = await inject('POST', `/v1/dismissals/${dis}/retain`, PICKUP, {
        expectedVersion: 1,
        reason: 'sibling stay',
        responsibleStaffId: STAFF2,
        safeDisposition: 'office_supervised',
      });
      assert.equal(res.statusCode, 200, res.body);
      assertSchema('DismissalRow', res.json(), 'retain response');
      const expected = { disposition: 'retained', reason: 'sibling stay', safeDisposition: 'office_supervised', responsibleStaffId: STAFF2 };
      assert.deepEqual(detailOf(res.json()), expected);
      assert.deepEqual(await stored(dis), {
        state: 'dismissed_other_method',
        version: 2,
        heldStaff: null,
        disposition: 'retained',
        reason: 'sibling stay',
        safeDisposition: 'office_supervised',
        retainStaff: STAFF2,
      });
      const row = await readAllSurfaces(sid, dis);
      assert.equal(row.state, 'dismissed_other_method');
      assert.deepEqual(detailOf(row), expected);
    });

    it('hold then retain serves the retain detail; held staff column is kept', async () => {
      const sid = await newSession();
      const dis = await insertDismissal(sid, IDS.studentCarol, 'ready_for_pickup');
      const hold = await inject('POST', `/v1/dismissals/${dis}/hold`, PICKUP, { expectedVersion: 1, reason: 'lane blocked', responsibleStaffId: STAFF });
      assert.equal(hold.statusCode, 200, hold.body);
      const retain = await inject('POST', `/v1/dismissals/${dis}/retain`, PICKUP, {
        expectedVersion: 2,
        reason: 'after-care',
        responsibleStaffId: STAFF2,
        safeDisposition: 'after_care_room',
      });
      assert.equal(retain.statusCode, 200, retain.body);
      const row = await readAllSurfaces(sid, dis);
      assert.deepEqual(detailOf(row), { disposition: 'retained', reason: 'after-care', safeDisposition: 'after_care_room', responsibleStaffId: STAFF2 });
      assert.equal((await stored(dis)).heldStaff, STAFF);
    });

    it('old held/retained rows without stored detail serve the fields absent and are not backfilled from audit text', async () => {
      const sid = await newSession();
      // 0013-era held row: named staff stored, reason only in audit text.
      const held = await insertDismissal(sid, IDS.studentAlice, 'held', { heldStaff: STAFF });
      const retained = await insertDismissal(sid, IDS.studentBob, 'dismissed_other_method');
      for (const [id, action, reason] of [
        [held, 'hold_dismissal', 'old hold reason'],
        [retained, 'retain_dismissal', `old retain | disposition=office_supervised | staff=${STAFF}`],
      ] as const) {
        await db.run(
          `INSERT INTO audit_event (id, tenant_id, school_id, actor_id, action, entity_type, entity_id, reason, state_version, outcome)
           VALUES (?, ?, ?, ?, ?, 'student_dismissal', ?, ?, 1, 'success')`,
          [randomUUID(), IDS.tenant, IDS.schoolOak, PICKUP, action, id, reason],
        );
      }
      for (const id of [held, retained]) {
        const row = await readAllSurfaces(sid, id);
        assert.deepEqual(detailOf(row), {}, `${id} must carry none of the detail fields`);
        const s = await stored(id);
        assert.equal(s.disposition, null);
        assert.equal(s.reason, null);
        assert.equal(s.safeDisposition, null);
        assert.equal(s.retainStaff, null);
      }
      assert.equal((await stored(held)).heldStaff, STAFF, 'existing 0013 column untouched');
    });

    it('non-held rows carry none of the four fields', async () => {
      const sid = await newSession();
      const states = ['expected', 'ready_for_pickup', 'handed_over'];
      const students = [IDS.studentAlice, IDS.studentBob, IDS.studentCarol];
      for (let i = 0; i < states.length; i++) {
        const id = await insertDismissal(sid, students[i]!, states[i]!);
        // Even a stale stored disposition is not served when the state does not match.
        await db.run(`UPDATE student_dismissal SET hold_disposition = 'held', hold_reason = 'stale' WHERE id = ?`, [id]);
        const row = await readAllSurfaces(sid, id);
        assert.deepEqual(detailOf(row), {}, states[i]);
      }
    });

    it('retain with an active non-staff member → 422 RESPONSIBLE_STAFF_INVALID and writes nothing', async () => {
      const sid = await newSession();
      const dis = await insertDismissal(sid, IDS.studentAlice, 'ready_for_pickup');
      const g0 = await globalCounts();
      const s0 = await stored(dis);
      const res = await inject('POST', `/v1/dismissals/${dis}/retain`, PICKUP, {
        expectedVersion: 1,
        reason: 'sibling stay',
        responsibleStaffId: GUARDIAN,
        safeDisposition: 'office_supervised',
      });
      assert.equal(res.statusCode, 422, res.body);
      assert.equal(res.json().code, 'RESPONSIBLE_STAFF_INVALID');
      assert.deepEqual(await stored(dis), s0);
      assert.deepEqual(await globalCounts(), g0);
      // Same rule as hold.
      const hold = await inject('POST', `/v1/dismissals/${dis}/hold`, PICKUP, { expectedVersion: 1, responsibleStaffId: GUARDIAN });
      assert.equal(hold.statusCode, 422, hold.body);
      assert.equal(hold.json().code, 'RESPONSIBLE_STAFF_INVALID');
      assert.deepEqual(await stored(dis), s0);
      assert.deepEqual(await globalCounts(), g0);
    });

    // P2-050d: inactive / other-school responsible staff is now 422 RESPONSIBLE_STAFF_INVALID (as hold).
    it('retain with an inactive or other-school member → 422 RESPONSIBLE_STAFF_INVALID and writes nothing', async () => {
      const sid = await newSession();
      const dis = await insertDismissal(sid, IDS.studentAlice, 'ready_for_pickup');
      const g0 = await globalCounts();
      const s0 = await stored(dis);
      for (const staff of [INACTIVE, PINE_STAFF]) {
        const res = await inject('POST', `/v1/dismissals/${dis}/retain`, PICKUP, {
          expectedVersion: 1,
          reason: 'sibling stay',
          responsibleStaffId: staff,
          safeDisposition: 'office_supervised',
        });
        assert.equal(res.statusCode, 422, res.body);
        assert.equal(res.json().code, 'RESPONSIBLE_STAFF_INVALID');
      }
      assert.deepEqual(await stored(dis), s0);
      assert.deepEqual(await globalCounts(), g0);
    });

    it('reason validation unchanged: retain still requires reason/safeDisposition/staff; hold reason stays optional', async () => {
      const sid = await newSession();
      const dis = await insertDismissal(sid, IDS.studentAlice, 'ready_for_pickup');
      const base = { expectedVersion: 1, reason: 'sibling stay', responsibleStaffId: STAFF, safeDisposition: 'office_supervised' };
      const cases: Array<[Record<string, unknown>, number, string]> = [
        [{ ...base, reason: '   ' }, 400, 'REASON_REQUIRED'],
        [{ ...base, reason: undefined }, 400, 'REASON_REQUIRED'],
        [{ ...base, safeDisposition: '' }, 400, 'SAFE_DISPOSITION_REQUIRED'],
        [{ ...base, responsibleStaffId: '' }, 400, 'RESPONSIBLE_STAFF_REQUIRED'],
      ];
      const s0 = await stored(dis);
      for (const [body, status, code] of cases) {
        const res = await inject('POST', `/v1/dismissals/${dis}/retain`, PICKUP, body);
        assert.equal(res.statusCode, status, res.body);
        assert.equal(res.json().code, code);
      }
      assert.deepEqual(await stored(dis), s0);
      // Hold: reason optional, any string accepted exactly as before, stored verbatim.
      const hold = await inject('POST', `/v1/dismissals/${dis}/hold`, PICKUP, { expectedVersion: 1, reason: '' });
      assert.equal(hold.statusCode, 200, hold.body);
      assert.equal((await stored(dis)).reason, '');
      assert.equal(hold.json().reason, '');
    });

    it('a rejected hold (stale version) writes no detail', async () => {
      const sid = await newSession();
      const dis = await insertDismissal(sid, IDS.studentAlice, 'ready_for_pickup');
      const s0 = await stored(dis);
      const res = await inject('POST', `/v1/dismissals/${dis}/hold`, PICKUP, { expectedVersion: 7, reason: 'x', responsibleStaffId: STAFF });
      assert.equal(res.statusCode, 409, res.body);
      assert.deepEqual(await stored(dis), s0);
    });
  });
}

describe('P2-050b migration 0015 is additive', { concurrency: 1 }, () => {
  it('has only nullable ADD COLUMN IF NOT EXISTS on student_dismissal; no drops, rewrites or NOT NULL', () => {
    const code = MIGRATION_SQL.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
    assert.equal(/\bDROP\b|\bTRUNCATE\b|\bDELETE\s+FROM\b|\bUPDATE\s+\w+\s+SET\b|\bRENAME\b|ALTER\s+COLUMN|\bINSERT\b/i.test(code), false);
    const adds = [...code.matchAll(/ALTER TABLE\s+(\w+)\s+ADD COLUMN IF NOT EXISTS\s+(\w+)\s+([^;]+);/gi)];
    assert.deepEqual(adds.map((m) => m[2]), NEW_COLUMNS);
    for (const m of adds) {
      assert.equal(m[1], 'student_dismissal');
      assert.equal(/NOT NULL|DEFAULT/i.test(m[3]!), false, `nullable, no default: ${m[0]}`);
    }
    const statements = code.split(';').map((s) => s.trim()).filter(Boolean);
    assert.equal(statements.length, adds.length, 'only ADD COLUMN statements');
  });

  it('PGlite: applies twice onto a pre-0015 database; rows unchanged, new columns NULL', async () => {
    const db = await openCloudDb({ driver: 'pglite', pgliteMemory: true, seed: seedSyntheticFixture });
    try {
      const sessions = await db.all<{ id: string }>(`SELECT id FROM dismissal_session LIMIT 1`);
      assert.ok(sessions[0]);
      await db.run(
        `INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, state, version, held_responsible_staff_id)
         VALUES (?, ?, ?, ?, ?, 'held', 3, ?)`,
        [randomUUID(), IDS.tenant, IDS.schoolOak, sessions[0].id, IDS.studentCarol, IDS.userOakTeacher],
      );
      await db.exec(NEW_COLUMNS.map((c) => `ALTER TABLE student_dismissal DROP COLUMN IF EXISTS ${c};`).join('\n'));
      const colCount = async () =>
        Number(
          (await db.get<{ c: number }>(
            `SELECT COUNT(*) AS c FROM information_schema.columns WHERE table_name = 'student_dismissal' AND column_name IN ('${NEW_COLUMNS.join("','")}')`,
          ))?.c,
        );
      assert.equal(await colCount(), 0);
      const before = await db.all(`SELECT id, state, version, held_responsible_staff_id FROM student_dismissal ORDER BY id`);
      assert.ok(before.length >= 1);
      await db.exec(MIGRATION_SQL);
      await db.exec(MIGRATION_SQL);
      assert.equal(await colCount(), NEW_COLUMNS.length);
      assert.deepEqual(await db.all(`SELECT id, state, version, held_responsible_staff_id FROM student_dismissal ORDER BY id`), before);
      const nonNull = await db.get<{ c: number }>(
        `SELECT COUNT(*) AS c FROM student_dismissal WHERE ${NEW_COLUMNS.map((c) => `${c} IS NOT NULL`).join(' OR ')}`,
      );
      assert.equal(Number(nonNull?.c), 0);
      const types = await db.all<{ column_name: string; data_type: string; is_nullable: string }>(
        `SELECT column_name, data_type, is_nullable FROM information_schema.columns
         WHERE table_name = 'student_dismissal' AND column_name IN ('${NEW_COLUMNS.join("','")}') ORDER BY column_name`,
      );
      for (const t of types) assert.equal(t.is_nullable, 'YES', t.column_name);
      assert.equal(types.find((t) => t.column_name === 'retain_responsible_staff_id')?.data_type, 'uuid');
    } finally {
      await db.close();
    }
  });

  it('sql.js: a pre-0015 SQLite file gains the columns via the additive-columns path, twice, rows unchanged', async () => {
    const SQL = await initSqlJs({ locateFile: (f: string) => path.join(REPO_ROOT, 'node_modules/sql.js/dist', f) });
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rg-p2050b-'));
    try {
      const file = path.join(tmp, 'pre-0015.sqlite');
      // Full current schema minus the 0015 columns = a file written before this migration.
      const schema = fs.readFileSync(path.join(REPO_ROOT, 'database/sqlite/schema.sqlite.sql'), 'utf8');
      const pre = schema
        .split('\n')
        .filter((l) => !NEW_COLUMNS.some((c) => new RegExp(`^\\s+${c}\\s`).test(l)))
        .join('\n');
      assert.notEqual(pre, schema);
      const old = new SQL.Database();
      old.exec(pre);
      const cols = (d: InstanceType<typeof SQL.Database>) =>
        (d.exec(`PRAGMA table_info(student_dismissal)`)[0]?.values ?? []).map((r) => String(r[1]));
      for (const c of NEW_COLUMNS) assert.equal(cols(old).includes(c), false, c);
      old.run('PRAGMA foreign_keys = OFF'); // synthetic orphan row; parent tables not needed here
      old.run(
        `INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, state, version, held_responsible_staff_id)
         VALUES ('d-old', 't', 's', 'sess', 'stu', 'held', 4, 'staff-1')`,
      );
      const before = old.exec(`SELECT id, state, version, held_responsible_staff_id FROM student_dismissal`)[0]!.values;
      fs.writeFileSync(file, Buffer.from(old.export()));
      old.close();

      for (let pass = 0; pass < 2; pass++) {
        const db = await SqliteDb.open({ filePath: file });
        await db.close();
      }
      const up = new SQL.Database(fs.readFileSync(file));
      try {
        const after = cols(up);
        for (const c of NEW_COLUMNS) assert.equal(after.filter((x) => x === c).length, 1, c);
        assert.deepEqual(up.exec(`SELECT id, state, version, held_responsible_staff_id FROM student_dismissal`)[0]!.values, before);
        assert.deepEqual(up.exec(`SELECT ${NEW_COLUMNS.join(', ')} FROM student_dismissal`)[0]!.values, [[null, null, null, null]]);
        assert.deepEqual(applySqliteAdditiveColumns(up), []);
      } finally {
        up.close();
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
