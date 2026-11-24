/**
 * TASK-P2-048f — GET /v1/exceptions/{id}/eligible-owners (listEligibleExceptionOwners), implemented to
 * the P2-048e contract (main 6408e58), plus the app_user.deactivated_at eligibility defect fix for both
 * the list and POST /v1/exceptions/{id}/owner. One shared eligibility function serves both routes.
 * Synthetic, test-local identities only. Nothing added to the Oak seed; userOakRcc is not used or changed.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import {seedSyntheticFixture, SEED_SCHOOL_DATE} from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { authHeaders } from './helpers/authHeaders.js';
import { TEST_DRIVERS, openTestDb } from './helpers/testDrivers.js';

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

const here = dirname(fileURLToPath(import.meta.url));
const contractsDir = resolve(here, '../../../packages/contracts');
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
const openapi = yaml.load(readFileSync(join(contractsDir, 'openapi', 'openapi.yaml'), 'utf8'));
ajv.addSchema({ $id: 'rideguard-openapi-p2048f', components: { schemas: toJsonSchema(openapi.components.schemas) } });
function validateComponent(name: string, data: unknown): string | null {
  const v = ajv.getSchema(`rideguard-openapi-p2048f#/components/schemas/${name}`);
  assert.ok(v, `OpenAPI schema ${name} missing (P2-048e contract not on this base?)`);
  return v(data) ? null : ajv.errorsText(v.errors);
}
const STAFF_ROLES = new Set<string>(openapi.components.schemas.StaffRole.enum as string[]);

// Separate synthetic identities for this file (suffix 48f2xx).
const ADMIN = '33333333-3333-4333-8333-33333348f201'; // school_admin (caller, eligible)
const OPER = '33333333-3333-4333-8333-33333348f202'; // exception_operator (caller, eligible)
const RCC_T = '33333333-3333-4333-8333-33333348f203'; // rcc_operator (403 caller; not eligible owner per P2-059a)
const PICKUP = '33333333-3333-4333-8333-33333348f204'; // pickup_staff (403 caller; not eligible owner per P2-059a)
const CLASSROOM = '33333333-3333-4333-8333-33333348f205'; // classroom_staff (403 caller; not eligible owner per P2-059a)
const VERIFIER = '33333333-3333-4333-8333-33333348f206'; // enhanced_verifier (403 caller; not eligible owner per P2-059a)
const MULTI = '33333333-3333-4333-8333-33333348f207'; // exception_operator + rcc_operator
const GUARDIAN = '33333333-3333-4333-8333-33333348f208'; // guardian-only membership at Oak (excluded)
const GUARD_STAFF = '33333333-3333-4333-8333-33333348f209'; // guardian + pickup_staff: listed with [pickup_staff] only
const INACTIVE_MEM = '33333333-3333-4333-8333-33333348f20a'; // exception_operator, membership deactivated
const DEACT_USER = '33333333-3333-4333-8333-33333348f20b'; // exception_operator, app_user.deactivated_at set
const PINE_STAFF = '33333333-3333-4333-8333-33333348f20c'; // exception_operator at Pine only
const PINE_OP = '33333333-3333-4333-8333-33333348f20d'; // exception_operator at Pine (other-school caller)
const LATER_DEACT = '33333333-3333-4333-8333-33333348f20e'; // pickup_staff, deactivated mid-test
const NO_ROLES = '33333333-3333-4333-8333-33333348f20f'; // Oak membership with no roles at all

for (const driver of TEST_DRIVERS) {
  describe(`P2-048f eligible owners (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    let dateSeq = 0;

    const inject = (method: 'GET' | 'POST', url: string, actorId: string, body?: unknown, opts: { school?: string; idem?: boolean } = {}) =>
      app.inject({
        method,
        url,
        headers: authHeaders(actorId, opts.school ?? IDS.schoolOak, method === 'POST' || opts.idem ? randomUUID() : undefined),
        payload: body as object | undefined,
      });
    const list = (id: string, actor: string, school?: string) =>
      inject('GET', `/v1/exceptions/${id}/eligible-owners`, actor, undefined, { school });
    const assign = (id: string, actor: string, body: Record<string, unknown>) =>
      inject('POST', `/v1/exceptions/${id}/owner`, actor, body);

    async function insertUser(
      id: string,
      roles: string[],
      opts: { school?: string; memberDeactivated?: boolean; userDeactivated?: boolean } = {},
    ) {
      await db.run(`INSERT INTO app_user (id, display_name, email, phone_e164, deactivated_at) VALUES (?, ?, ?, ?, ?)`, [
        id,
        `P2-048f ${roles.join('+') || 'none'}`,
        `${id.slice(-8)}@synthetic.invalid`,
        '+15555550148',
        opts.userDeactivated ? new Date().toISOString() : null,
      ]);
      await db.run(
        `INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version, deactivated_at) VALUES (?, ?, ?, ?, ?, 1, ?)`,
        [randomUUID(), IDS.tenant, opts.school ?? IDS.schoolOak, id, JSON.stringify(roles), opts.memberDeactivated ? new Date().toISOString() : null],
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
    async function newCase(): Promise<string> {
      const sid = await newSession();
      const c = await inject('POST', '/v1/exceptions', OPER, {
        sessionId: sid,
        type: 'stalled_vehicle',
        severity: 'medium',
        reason: 'Synthetic P2-048f case.',
      });
      assert.equal(c.statusCode, 201, c.body);
      return c.json().exceptionId as string;
    }
    async function caseVersion(id: string): Promise<number> {
      return Number((await db.get<{ version: number }>(`SELECT version FROM exception_case WHERE id = ?`, [id]))!.version);
    }
    async function writeCounts() {
      return {
        audit: await count(`SELECT COUNT(*) AS c FROM audit_event`),
        outbox: await count(`SELECT COUNT(*) AS c FROM outbox_event`),
        idem: await count(`SELECT COUNT(*) AS c FROM idempotency_record`),
      };
    }
    /** Independent oracle: every user with any Oak membership, and whether the policy says eligible. */
    async function oakMembers(): Promise<{ userId: string; eligible: boolean; staffRoles: string[] }[]> {
      const rows = await db.all<Record<string, unknown>>(
        `SELECT m.user_id AS user_id, m.roles_json AS roles_json, m.deactivated_at AS m_deact, u.deactivated_at AS u_deact
           FROM membership m JOIN app_user u ON u.id = m.user_id
          WHERE m.school_id = ? AND m.tenant_id = ?`,
        [IDS.schoolOak, IDS.tenant],
      );
      return rows.map((r) => {
        const raw = r.roles_json;
        const roles = Array.isArray(raw)
          ? raw.map(String)
          : String(raw ?? '').replace(/[[\]{}"\s]/g, '').split(',').filter(Boolean);
        const staffRoles = roles.filter((x) => STAFF_ROLES.has(x));
        return {
          userId: String(r.user_id),
          eligible: r.m_deact == null && r.u_deact == null && staffRoles.some((role) => role === 'school_admin' || role === 'exception_operator'),
          staffRoles,
        };
      });
    }

    before(async () => {
      db =
        await openTestDb(driver);
      await insertUser(ADMIN, ['school_admin']);
      await insertUser(OPER, ['exception_operator']);
      await insertUser(RCC_T, ['rcc_operator']);
      await insertUser(PICKUP, ['pickup_staff']);
      await insertUser(CLASSROOM, ['classroom_staff']);
      await insertUser(VERIFIER, ['enhanced_verifier']);
      await insertUser(MULTI, ['exception_operator', 'rcc_operator']);
      await insertUser(GUARDIAN, ['guardian']);
      await insertUser(GUARD_STAFF, ['guardian', 'pickup_staff']);
      await insertUser(INACTIVE_MEM, ['exception_operator'], { memberDeactivated: true });
      await insertUser(DEACT_USER, ['exception_operator'], { userDeactivated: true });
      await insertUser(PINE_STAFF, ['exception_operator'], { school: IDS.schoolPine });
      await insertUser(PINE_OP, ['exception_operator'], { school: IDS.schoolPine });
      await insertUser(LATER_DEACT, ['exception_operator']);
      await insertUser(NO_ROLES, []);
      app = await buildApp(db);
      await app.ready();
    });
    after(async () => {
      await app.close();
      await db.close();
    });

    it('contract on this base: GET path, operationId, schemas present', () => {
      const op = openapi.paths['/exceptions/{exceptionId}/eligible-owners'];
      assert.ok(op?.get, 'P2-048e GET eligible-owners missing from openapi.yaml');
      assert.equal(op.get.operationId, 'listEligibleExceptionOwners');
      assert.deepEqual(Object.keys(op).sort(), ['get']);
      assert.ok(openapi.components.schemas.EligibleExceptionOwnersResponse);
      assert.ok(openapi.components.schemas.EligibleExceptionOwner);
    });

    it('school_admin and exception_operator get the list; 200 validates EligibleExceptionOwnersResponse; read-only', async () => {
      const id = await newCase();
      const v0 = await caseVersion(id);
      const w0 = await writeCounts();
      for (const actor of [ADMIN, OPER, MULTI]) {
        const r = await list(id, actor);
        assert.equal(r.statusCode, 200, `${actor}: ${r.body}`);
        const body = r.json();
        assert.equal(validateComponent('EligibleExceptionOwnersResponse', body), null);
        assert.ok(body.eligibleOwners.length > 0);
      }
      assert.equal(await caseVersion(id), v0, 'GET does not bump the case version');
      assert.deepEqual(await writeCounts(), w0, 'GET writes no audit, outbox, or idempotency rows');
    });

    it('rcc_operator, pickup_staff, classroom_staff, enhanced_verifier, guardian → 403 ROLE_DENIED (ErrorBody); unauthenticated → 401', async () => {
      const id = await newCase();
      for (const actor of [RCC_T, PICKUP, CLASSROOM, VERIFIER, GUARDIAN, GUARD_STAFF]) {
        const r = await list(id, actor);
        assert.equal(r.statusCode, 403, `${actor}: ${r.body}`);
        assert.equal(r.json().code, 'ROLE_DENIED');
        assert.equal(validateComponent('ErrorBody', r.json()), null);
      }
      const unauth = await app.inject({
        method: 'GET',
        url: `/v1/exceptions/${id}/eligible-owners`,
        headers: { 'x-school-id': IDS.schoolOak },
      });
      assert.equal(unauth.statusCode, 401, unauth.body);
    });

    it('unknown, malformed, and other-school exception → 404 NOT_FOUND', async () => {
      const id = await newCase();
      for (const [actor, exceptionId, school] of [
        [ADMIN, randomUUID(), IDS.schoolOak],
        [OPER, 'not-a-uuid', IDS.schoolOak],
        [PINE_OP, id, IDS.schoolPine],
      ] as const) {
        const r = await list(exceptionId, actor, school);
        assert.equal(r.statusCode, 404, `${actor} ${exceptionId}: ${r.body}`);
        assert.equal(r.json().code, 'NOT_FOUND');
        assert.equal(validateComponent('ErrorBody', r.json()), null);
      }
    });

    it('list is exactly the eligible owners (school_admin/exception_operator) at this school: excludes inactive membership, other-school, guardian-only, no-role, deactivated app_user', async () => {
      const id = await newCase();
      const r = await list(id, ADMIN);
      assert.equal(r.statusCode, 200, r.body);
      const owners = r.json().eligibleOwners as { userId: string; displayName: string | null; roles: string[] }[];
      const byId = new Map(owners.map((o) => [o.userId, o]));
      assert.equal(byId.size, owners.length, 'no duplicate users');
      // P2-059a: only school_admin / exception_operator are listed.
      for (const u of [ADMIN, OPER]) {
        assert.ok(byId.has(u), `${u} should be listed`);
      }
      for (const u of [RCC_T, PICKUP, CLASSROOM, VERIFIER, GUARD_STAFF]) {
        assert.equal(byId.has(u), false, `${u} must not be listed under P2-059a`);
      }
      for (const u of [GUARDIAN, INACTIVE_MEM, DEACT_USER, PINE_STAFF, PINE_OP, NO_ROLES, PICKUP]) {
        assert.ok(!byId.has(u), `${u} must not be listed`);
      }
      assert.ok(byId.has(MULTI), 'MULTI (exception_operator) should be listed');
      assert.ok(byId.has(LATER_DEACT), 'LATER_DEACT (exception_operator) should be listed before deactivation');
      assert.deepEqual([...byId.get(MULTI)!.roles].sort(), ['exception_operator', 'rcc_operator']);
      assert.equal(byId.get(ADMIN)!.displayName, 'P2-048f school_admin', 'displayName from app_user.display_name');
      // Oracle: same set as an independent read of Oak memberships, roles = staff roles at Oak.
      const oracle = (await oakMembers()).filter((m) => m.eligible);
      assert.deepEqual([...byId.keys()].sort(), oracle.map((m) => m.userId).sort());
      for (const m of oracle) assert.deepEqual([...byId.get(m.userId)!.roles].sort(), [...new Set(m.staffRoles)].sort());
    });

    it('no contact fields: each item has exactly userId, displayName, roles; no email or phone anywhere in the body', async () => {
      const id = await newCase();
      const r = await list(id, OPER);
      assert.equal(r.statusCode, 200, r.body);
      for (const o of r.json().eligibleOwners as Record<string, unknown>[]) {
        assert.deepEqual(Object.keys(o).sort(), ['displayName', 'roles', 'userId']);
      }
      assert.deepEqual(Object.keys(r.json()), ['eligibleOwners']);
      assert.ok(!r.body.includes('@synthetic.invalid'), 'no email in body');
      assert.ok(!r.body.includes('+15555550148'), 'no phone in body');
      assert.ok(!/email|phone|address/i.test(r.body), 'no contact field names in body');
    });

    it('parity: every listed user is accepted by POST .../owner; every unlisted Oak member and sampled outsiders get 422 OWNER_NOT_ELIGIBLE', async () => {
      const id = await newCase();
      const r = await list(id, ADMIN);
      assert.equal(r.statusCode, 200, r.body);
      const listed = new Set((r.json().eligibleOwners as { userId: string }[]).map((o) => o.userId));
      let version = await caseVersion(id);
      for (const userId of listed) {
        const a = await assign(id, ADMIN, { expectedVersion: version, ownerUserId: userId, reason: 'P2-048f parity.' });
        assert.equal(a.statusCode, 200, `${userId}: ${a.body}`);
        version += 1;
        assert.equal(a.json().exception.version, version);
      }
      const unlisted = (await oakMembers()).filter((m) => !listed.has(m.userId)).map((m) => m.userId);
      assert.ok(unlisted.includes(GUARDIAN) && unlisted.includes(INACTIVE_MEM) && unlisted.includes(DEACT_USER) && unlisted.includes(NO_ROLES));
      for (const userId of [...unlisted, PINE_STAFF, PINE_OP, randomUUID()]) {
        const w0 = await writeCounts();
        const a = await assign(id, ADMIN, { expectedVersion: version, ownerUserId: userId, reason: 'P2-048f parity.' });
        assert.equal(a.statusCode, 422, `${userId}: ${a.body}`);
        assert.equal(a.json().code, 'OWNER_NOT_ELIGIBLE');
        assert.equal(await caseVersion(id), version, 'rejection leaves the version unchanged');
        const w1 = await writeCounts();
        assert.equal(w1.audit, w0.audit);
        assert.equal(w1.outbox, w0.outbox);
      }
    });

    it('deactivated app_user (active staff membership) → POST .../owner 422 OWNER_NOT_ELIGIBLE; deactivating a listed user removes them from both routes', async () => {
      const id = await newCase();
      const v0 = await caseVersion(id);
      const d = await assign(id, OPER, { expectedVersion: v0, ownerUserId: DEACT_USER, reason: 'Deactivated user.' });
      assert.equal(d.statusCode, 422, d.body);
      assert.equal(d.json().code, 'OWNER_NOT_ELIGIBLE');
      assert.equal(await caseVersion(id), v0);

      const before1 = await list(id, ADMIN);
      assert.ok((before1.json().eligibleOwners as { userId: string }[]).some((o) => o.userId === LATER_DEACT));
      await db.run(`UPDATE app_user SET deactivated_at = ? WHERE id = ?`, [new Date().toISOString(), LATER_DEACT]);
      const after1 = await list(id, ADMIN);
      assert.equal(after1.statusCode, 200, after1.body);
      assert.ok(!(after1.json().eligibleOwners as { userId: string }[]).some((o) => o.userId === LATER_DEACT));
      const a = await assign(id, ADMIN, { expectedVersion: v0, ownerUserId: LATER_DEACT, reason: 'Now deactivated.' });
      assert.equal(a.statusCode, 422, a.body);
      assert.equal(a.json().code, 'OWNER_NOT_ELIGIBLE');
      assert.equal(await caseVersion(id), v0);
    });

    it('current owner is listed iff eligible; listing grants nothing (membership roles unchanged)', async () => {
      const id = await newCase();
      // P2-059a: pickup_staff is not eligible; assign OPER (exception_operator) instead.
      const deniedPickup = await assign(id, ADMIN, {
        expectedVersion: await caseVersion(id),
        ownerUserId: PICKUP,
        reason: 'Pickup not eligible.',
      });
      assert.equal(deniedPickup.statusCode, 422, deniedPickup.body);
      assert.equal(deniedPickup.json().code, 'OWNER_NOT_ELIGIBLE');
      const a = await assign(id, ADMIN, { expectedVersion: await caseVersion(id), ownerUserId: OPER, reason: 'Owner for listing.' });
      assert.equal(a.statusCode, 200, a.body);
      const r = await list(id, ADMIN);
      assert.ok((r.json().eligibleOwners as { userId: string }[]).some((o) => o.userId === OPER));
      const roles = await db.get<{ roles_json: unknown }>(`SELECT roles_json FROM membership WHERE user_id = ?`, [OPER]);
      const raw = roles?.roles_json;
      const parsed = Array.isArray(raw) ? raw.map(String) : String(raw).replace(/[[\]{}"\s]/g, '').split(',');
      assert.deepEqual(parsed, ['exception_operator']);
      const denied = await list(id, PICKUP);
      assert.equal(denied.statusCode, 403, 'pickup_staff cannot list eligible owners');
    });
  });
}
