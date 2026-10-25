/**
 * TASK-P2-094b — GET /v1/me memberships[].timezone (contract P2-097 Part 5, main eb15169).
 * Drivers: RG_P2094B_DRIVERS (default sqljs,pglite; add pg with CLOUD_DB_DRIVER=pg +
 * RG_QA_PG_ADMIN_URL pointing at a disposable loopback instance — harness refuses 5432/rideguard_cloud).
 * Synthetic data only; all extra rows are created inside the per-test in-memory/throwaway DB.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import { seedSyntheticFixture } from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { normalizeSchoolTimezone } from '../src/services/meTimezone.js';
import { authHeaders } from './helpers/authHeaders.js';

type Driver = 'sqljs' | 'pglite' | 'pg';
const drivers: Driver[] = (process.env.RG_P2094B_DRIVERS ?? 'sqljs,pglite')
  .split(',').map((d) => d.trim()).filter((d): d is Driver => d === 'sqljs' || d === 'pglite' || d === 'pg');

// ---- contract (eb15169) -------------------------------------------------------------------
const here = dirname(fileURLToPath(import.meta.url));
const contractsDir = join(here, '..', '..', '..', 'packages', 'contracts');
const require = createRequire(import.meta.url);
const yaml = require('js-yaml') as { load: (s: string) => any };
const Ajv2020 = require('ajv/dist/2020') as any;
const openapi = yaml.load(readFileSync(join(contractsDir, 'openapi', 'openapi.yaml'), 'utf8'));
function toJsonSchema(node: any): any {
  if (Array.isArray(node)) return node.map(toJsonSchema);
  if (!node || typeof node !== 'object') return node;
  const out: any = {};
  for (const [k, v] of Object.entries(node)) if (k !== 'nullable') out[k] = toJsonSchema(v);
  if (node.nullable === true) {
    if (typeof out.type === 'string') out.type = [out.type, 'null'];
    if (out.minLength !== undefined || out.enum) {
      // keep minLength meaningful for strings; null short-circuits via anyOf
      const { type, ...rest } = out;
      return { anyOf: [{ type: 'null' }, { ...rest, type: Array.isArray(type) ? type.filter((t: string) => t !== 'null')[0] : type }] };
    }
  }
  return out;
}
const ajv = new Ajv2020({ allErrors: true, strict: false });
const meSchema = toJsonSchema(openapi.components.schemas.MeResponse);
const membershipItemSchema = meSchema.properties.memberships.items;
const validateMembership = ajv.compile(membershipItemSchema);
const validateMe = ajv.compile(meSchema);
const fixture = (n: string) => JSON.parse(readFileSync(join(contractsDir, 'fixtures', 'responses', n), 'utf8'));

const PRE_EXISTING_KEYS = ['classroomAssignments', 'roles', 'schoolId', 'tenantId', 'version'];

// ---- synthetic ids (test-local only) -------------------------------------------------------
const SCHOOL_EMPTY = '5c000000-0000-4000-8000-0000000094b1';
const SCHOOL_NULL = '5c000000-0000-4000-8000-0000000094b2';
const TENANT_OTHER = '7e000000-0000-4000-8000-0000000094b3';
const SCHOOL_OTHER_TENANT = '5c000000-0000-4000-8000-0000000094b4';
const USER_BOTH = '33333333-3333-4333-8333-3333330094b1';
const USER_EMPTY = '33333333-3333-4333-8333-3333330094b2';
const USER_NULL = '33333333-3333-4333-8333-3333330094b3';
const USER_SKEW = '33333333-3333-4333-8333-3333330094b4';

describe('P2-094b normalizeSchoolTimezone (pure)', () => {
  it('null/undefined/"" -> null; IANA passes through verbatim (no validation, no rewrite)', () => {
    assert.equal(normalizeSchoolTimezone(null), null);
    assert.equal(normalizeSchoolTimezone(undefined), null);
    assert.equal(normalizeSchoolTimezone(''), null);
    assert.equal(normalizeSchoolTimezone('America/Los_Angeles'), 'America/Los_Angeles');
    assert.equal(normalizeSchoolTimezone('Not/AZone'), 'Not/AZone');
  });
  it('contract fixtures load and validate with this test\'s schema conversion', () => {
    assert.equal(validateMe(fixture('me.with-timezone.response.json')), true, JSON.stringify(validateMe.errors));
    assert.equal(validateMe(fixture('me.null-timezone.response.json')), true, JSON.stringify(validateMe.errors));
    assert.equal(validateMe(fixture('me.legacy-no-timezone.response.json')), true, JSON.stringify(validateMe.errors));
    assert.equal(validateMe(fixture('me.empty-timezone.invalid.json')), false);
  });
});

for (const driver of drivers) {
  describe(`P2-094b GET /v1/me memberships[].timezone (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    let dropDb: (() => Promise<void>) | null = null;
    const sqlite = () => db.driver === 'sqljs';
    const roleVal = (r: string[]) => (sqlite() ? JSON.stringify(r) : r);
    const rolesCol = () => (sqlite() ? 'roles_json' : 'roles');
    const me = (actorId: string, schoolId: string) =>
      app.inject({ method: 'GET', url: '/v1/me', headers: authHeaders(actorId, schoolId) });
    async function addUser(id: string, name: string) {
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`, [id, name, `${id.slice(-8)}@synthetic.invalid`]);
    }
    async function addMembership(userId: string, tenantId: string, schoolId: string, roles: string[]) {
      await db.run(
        `INSERT INTO membership (id, tenant_id, school_id, user_id, ${rolesCol()}) VALUES (?, ?, ?, ?, ?)`,
        [crypto.randomUUID(), tenantId, schoolId, userId, roleVal(roles)],
      );
    }
    function checkMembership(body: any, schoolId: string, tz: string | null) {
      assert.equal(body.memberships.length, 1, 'exactly one membership (actor.schoolId) as before');
      const m = body.memberships[0];
      assert.equal(m.schoolId, schoolId);
      assert.ok(Object.prototype.hasOwnProperty.call(m, 'timezone'), 'timezone key always sent');
      assert.equal(m.timezone, tz);
      assert.notEqual(m.timezone, '', 'never an empty string');
      assert.deepEqual(Object.keys(m).sort(), [...PRE_EXISTING_KEYS, 'timezone'].sort(), 'no other membership fields added/removed');
      assert.equal(validateMembership(m), true, `contract: ${JSON.stringify(validateMembership.errors)}`);
    }

    before(async () => {
      if (driver === 'pg') {
        const harness = '../../../tests/acceptance/tcp-pg-harness.js';
        const { openTcpPgStore } = (await import(harness)) as { openTcpPgStore: () => Promise<{ db: DbClient; info: { dropDatabase: () => Promise<void> } }> };
        const o = await openTcpPgStore();
        db = o.db;
        dropDb = o.info.dropDatabase;
      } else {
        db = driver === 'sqljs'
          ? await openCloudDb({ driver: 'sqljs', filePath: null, seed: seedSyntheticFixture })
          : await openCloudDb({ driver: 'pglite', pgliteMemory: true, seed: seedSyntheticFixture });
      }
      // Test-local synthetic fixture (not the seed): Pine moves to Los Angeles, plus edge schools.
      await db.run(`UPDATE school SET timezone = 'America/Los_Angeles' WHERE id = ?`, [IDS.schoolPine]);
      await db.run(`INSERT INTO school (id, tenant_id, name, timezone, policy_revision) VALUES (?, ?, 'P2-094b Empty TZ (synthetic)', '', 1)`, [SCHOOL_EMPTY, IDS.tenant]);
      await db.run(`INSERT INTO tenant (id, name) VALUES (?, 'P2-094b Other District (synthetic)')`, [TENANT_OTHER]);
      await db.run(`INSERT INTO school (id, tenant_id, name, timezone, policy_revision) VALUES (?, ?, 'P2-094b Tokyo (synthetic)', 'Asia/Tokyo', 1)`, [SCHOOL_OTHER_TENANT, TENANT_OTHER]);
      await addUser(USER_BOTH, 'P2-094b two-school staff');
      await addMembership(USER_BOTH, IDS.tenant, IDS.schoolOak, ['pickup_staff']);
      await addMembership(USER_BOTH, IDS.tenant, IDS.schoolPine, ['rcc_operator']);
      await addUser(USER_EMPTY, 'P2-094b empty-tz staff');
      await addMembership(USER_EMPTY, IDS.tenant, SCHOOL_EMPTY, ['pickup_staff']);
      // Skewed row: membership claims tenant A but the school belongs to tenant B. The handler
      // must not read another tenant's school row (=> null, never Asia/Tokyo).
      await addUser(USER_SKEW, 'P2-094b skewed-tenant staff');
      await addMembership(USER_SKEW, IDS.tenant, SCHOOL_OTHER_TENANT, ['pickup_staff']);
      app = await buildApp(db);
      await app.ready();
    });
    after(async () => {
      await app?.close();
      await db?.close();
      if (dropDb) await dropDb();
    });

    it('Chicago school: Oak admin gets America/Chicago, other fields unchanged', async () => {
      const r = await me(IDS.userOakAdmin, IDS.schoolOak);
      assert.equal(r.statusCode, 200, r.body);
      const b = r.json();
      checkMembership(b, IDS.schoolOak, 'America/Chicago');
      assert.equal(b.actorId, IDS.userOakAdmin);
      assert.deepEqual(Object.keys(b).sort(), ['actorId', 'displayName', 'memberships'], 'top-level shape unchanged');
      assert.deepEqual(b.memberships[0].roles, ['school_admin']);
      assert.equal(b.memberships[0].tenantId, IDS.tenant);
      assert.equal(b.memberships[0].version, 1);
    });

    it('non-Chicago school: Pine RCC gets America/Los_Angeles', async () => {
      const r = await me(IDS.userPineRcc, IDS.schoolPine);
      assert.equal(r.statusCode, 200, r.body);
      checkMembership(r.json(), IDS.schoolPine, 'America/Los_Angeles');
      assert.deepEqual(r.json().memberships[0].roles, ['rcc_operator', 'pickup_staff']);
    });

    it('same user in two schools: X-School-Id picks each school\'s own zone', async () => {
      const oak = await me(USER_BOTH, IDS.schoolOak);
      const pine = await me(USER_BOTH, IDS.schoolPine);
      assert.equal(oak.statusCode, 200, oak.body);
      assert.equal(pine.statusCode, 200, pine.body);
      checkMembership(oak.json(), IDS.schoolOak, 'America/Chicago');
      checkMembership(pine.json(), IDS.schoolPine, 'America/Los_Angeles');
      assert.deepEqual(oak.json().memberships[0].roles, ['pickup_staff']);
      assert.deepEqual(pine.json().memberships[0].roles, ['rcc_operator']);
      assert.ok(!oak.body.includes('Los_Angeles'), 'Oak response must not carry Pine zone');
      assert.ok(!pine.body.includes('America/Chicago'), 'Pine response must not carry Oak zone');
    });

    it('empty school.timezone -> null (never "")', async () => {
      const r = await me(USER_EMPTY, SCHOOL_EMPTY);
      assert.equal(r.statusCode, 200, r.body);
      checkMembership(r.json(), SCHOOL_EMPTY, null);
    });

    it('NULL school.timezone -> null', async (t) => {
      if (sqlite()) {
        t.skip('sql.js schema keeps NOT NULL (no ALTER ... DROP NOT NULL); covered by normalizeSchoolTimezone(null) + empty-string case');
        return;
      }
      await db.run(`INSERT INTO school (id, tenant_id, name, timezone, policy_revision) VALUES (?, ?, 'P2-094b Null TZ (synthetic)', 'America/Denver', 1)`, [SCHOOL_NULL, IDS.tenant]);
      await addUser(USER_NULL, 'P2-094b null-tz staff');
      await addMembership(USER_NULL, IDS.tenant, SCHOOL_NULL, ['pickup_staff']);
      // Throwaway DB only: relax NOT NULL to simulate an unreadable value.
      await db.run(`ALTER TABLE school ALTER COLUMN timezone DROP NOT NULL`);
      await db.run(`UPDATE school SET timezone = NULL WHERE id = ?`, [SCHOOL_NULL]);
      const r = await me(USER_NULL, SCHOOL_NULL);
      assert.equal(r.statusCode, 200, r.body);
      checkMembership(r.json(), SCHOOL_NULL, null);
    });

    it('no cross-tenant leak: other-tenant school zone never returned', async () => {
      // 1) No membership in another tenant's school -> 403, no zone in body.
      const denied = await me(IDS.userOakAdmin, SCHOOL_OTHER_TENANT);
      assert.equal(denied.statusCode, 403, denied.body);
      assert.equal(denied.json().code, 'CROSS_SCHOOL_DENIED');
      assert.ok(!denied.body.includes('Asia/Tokyo'));
      // 2) Oak admin asking for Pine (same tenant, no membership) -> 403, no Pine zone.
      const pine = await me(IDS.userOakAdmin, IDS.schoolPine);
      assert.equal(pine.statusCode, 403, pine.body);
      assert.ok(!pine.body.includes('Los_Angeles'));
      // 3) Skewed membership (tenant A row pointing at tenant B school): lookup is tenant-scoped -> null.
      const skew = await me(USER_SKEW, SCHOOL_OTHER_TENANT);
      assert.equal(skew.statusCode, 200, skew.body);
      checkMembership(skew.json(), SCHOOL_OTHER_TENANT, null);
      assert.ok(!skew.body.includes('Asia/Tokyo'));
    });

    it('real responses validate against MeResponse membership items + fixtures shape', async () => {
      const withTz = fixture('me.with-timezone.response.json').memberships[0];
      const nullTz = fixture('me.null-timezone.response.json').memberships[0];
      const a = (await me(IDS.userOakAdmin, IDS.schoolOak)).json().memberships[0];
      const n = (await me(USER_EMPTY, SCHOOL_EMPTY)).json().memberships[0];
      assert.equal(typeof a.timezone, typeof withTz.timezone);
      assert.equal(n.timezone, nullTz.timezone);
      for (const k of Object.keys(withTz)) assert.ok(k in a, `fixture key ${k} present in real response`);
      assert.equal(validateMembership(a), true);
      assert.equal(validateMembership(n), true);
      assert.equal(validateMembership({ ...a, timezone: '' }), false, 'schema rejects ""');
    });
  });
}
