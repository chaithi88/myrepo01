// @vitest-environment node
/**
 * TASK-P2-048h real-API tests: RCC owner picker bound to GET /v1/exceptions/{id}/eligible-owners
 * (P2-048f, operationId listEligibleExceptionOwners) at main d47c967.
 * In-process cloud-api (buildApp + in-memory sql.js + synthetic seed) on 127.0.0.1 with an
 * OS-assigned port (never 4000 or 5173). RCC CloudApiClient mints signed synthetic HS256 Bearer
 * tokens and sends X-School-Id; no tokens in query strings.
 *
 * Test-local synthetic identities are inserted directly. userOakRcc keeps its seeded roles.
 * No guardian-only route, no exception resolve. Calls marked TEST-ONLY are raw calls the RCC UI
 * never makes.
 *
 * Empty list: not reachable over HTTP. Only an active school_admin / exception_operator at the
 * case's school can read the list, and both are staff roles, so the caller is always on it (a
 * deactivated caller gets 401 before the list is built). The empty state is covered by mocked tests
 * in src/lib/p2048hEligibleOwners.test.tsx.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { openCloudDb, type DbClient } from '../../../services/cloud-api/src/db/client.js';
import { seedSyntheticFixture } from '../../../services/cloud-api/src/db/seed.js';
import { IDS } from '../../../services/cloud-api/src/db/ids.js';
import { buildApp } from '../../../services/cloud-api/src/app.js';
import { CloudApiClient, CloudApiError } from '../src/api/client.js';
import type { EligibleExceptionOwnersResponse } from '../src/api/types.js';
import { apiExceptionToView } from '../src/lib/exceptions.js';
import {
  explainEligibleOwnersError,
  explainOwnerError,
  nextOwnerAttempt,
  ownerChoicesFromEligible,
  planOwnerAssign,
  shouldFetchEligibleOwners,
} from '../src/lib/ownerAssign.js';

const OP_A = '33333333-3333-4333-8333-33333348a301'; // exception_operator (test-local)
const OP_B = '33333333-3333-4333-8333-33333348a302'; // exception_operator + classroom_staff (test-local)
const INACTIVE = '33333333-3333-4333-8333-33333348a303'; // exception_operator, membership deactivated
const PINE_OP = '33333333-3333-4333-8333-33333348a304'; // exception_operator at Pine only
const GUARDIAN_ONLY = '33333333-3333-4333-8333-33333348a305'; // guardian-only at Oak
const CLASSROOM = '33333333-3333-4333-8333-33333348a306'; // classroom_staff only (not owner-eligible since P2-059a)
const LEAVER = '33333333-3333-4333-8333-33333348a307'; // exception_operator, deactivated mid-test

let db: DbClient;
let app: Awaited<ReturnType<typeof buildApp>>;
let baseUrl = '';
let port = 0;
let dateSeq = 0;

const as = (actorId: string, schoolId: string = IDS.schoolOak) => new CloudApiClient({ baseUrl, actorId, schoolId });

async function insertUser(id: string, roles: string[], school: string = IDS.schoolOak, deactivated = false) {
  const name = `P2-048h ${roles.join('+')}`;
  await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`, [id, name, `${id.slice(-8)}@synthetic.invalid`]);
  await db.run(
    `INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version, deactivated_at) VALUES (?, ?, ?, ?, ?, 1, ?)`,
    [randomUUID(), IDS.tenant, school, id, JSON.stringify(roles), deactivated ? new Date().toISOString() : null],
  );
}

async function newCase(): Promise<string> {
  dateSeq += 1;
  const admin = as(IDS.userOakAdmin);
  const s = await admin.createSession({ schoolId: IDS.schoolOak, schoolDate: `2027-06-${String(dateSeq).padStart(2, '0')}`, mode: 'STANDARD', policyRevision: 1 });
  await admin.startSession(s.sessionId, s.version);
  const c = await as(OP_A).createException({ sessionId: s.sessionId, type: 'unknown_tag', severity: 'high', reason: 'Synthetic P2-048h case.' });
  return c.exceptionId;
}

async function apiError(p: Promise<unknown>): Promise<CloudApiError> {
  const err = await p.then(() => null, (e: unknown) => e);
  expect(err).toBeInstanceOf(CloudApiError);
  return err as CloudApiError;
}

async function rolesOf(actorId: string): Promise<string[]> {
  const me = await as(actorId).me();
  return me.memberships.find((m) => m.schoolId === IDS.schoolOak)?.roles ?? [];
}

/** Shape check against EligibleExceptionOwnersResponse / EligibleExceptionOwner (additionalProperties: false). */
function expectContractShape(res: EligibleExceptionOwnersResponse) {
  expect(Object.keys(res)).toEqual(['eligibleOwners']);
  expect(Array.isArray(res.eligibleOwners)).toBe(true);
  for (const o of res.eligibleOwners) {
    expect(Object.keys(o).sort()).toEqual(['displayName', 'roles', 'userId']);
    expect(o.userId).toMatch(/^[0-9a-f-]{36}$/);
    expect(o.displayName === null || typeof o.displayName === 'string').toBe(true);
    expect(new Set(o.roles).size).toBe(o.roles.length);
  }
}

beforeAll(async () => {
  db = await openCloudDb({ filePath: null, seed: seedSyntheticFixture });
  await insertUser(OP_A, ['exception_operator']);
  await insertUser(OP_B, ['exception_operator', 'classroom_staff']);
  await insertUser(INACTIVE, ['exception_operator'], IDS.schoolOak, true);
  await insertUser(PINE_OP, ['exception_operator'], IDS.schoolPine);
  await insertUser(GUARDIAN_ONLY, ['guardian']);
  await insertUser(CLASSROOM, ['classroom_staff']);
  await insertUser(LEAVER, ['exception_operator']);
  app = await buildApp(db);
  await app.listen({ host: '127.0.0.1', port: 0 });
  port = (app.server.address() as AddressInfo).port;
  baseUrl = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await app?.close();
  await db?.close();
});

describe('P2-048h real cloud-api: GET /v1/exceptions/{id}/eligible-owners', () => {
  it('harness: ephemeral port (not 4000/5173); userOakRcc keeps its seeded roles', async () => {
    expect([4000, 5173]).not.toContain(port);
    expect((await rolesOf(IDS.userOakRcc)).sort()).toEqual(['pickup_staff', 'rcc_operator']);
  });

  for (const [label, actor, roles] of [
    ['school_admin', IDS.userOakAdmin, ['school_admin']],
    ['exception_operator', OP_A, ['exception_operator']],
  ] as const) {
    it(`${label} reads the server list; the RCC choices are exactly that list (order, userId, displayName, roles)`, async () => {
      const exceptionId = await newCase();
      expect((await rolesOf(actor)).includes(roles[0])).toBe(true);
      const item = apiExceptionToView(await as(actor).getException(exceptionId))!;
      expect(shouldFetchEligibleOwners(await rolesOf(actor), item)).toBe(true);
      const res = await as(actor).listEligibleOwners(exceptionId);
      expectContractShape(res);
      const choices = ownerChoicesFromEligible(res.eligibleOwners);
      expect(choices.map(({ userId, displayName, roles: r }) => ({ userId, displayName, roles: r }))).toEqual(res.eligibleOwners);
      const ids = res.eligibleOwners.map((o) => o.userId);
      // Spot-check the server's eligibility (active staff at Oak) through what the RCC shows.
      expect(ids).toContain(actor);
      expect(ids).toContain(OP_B);
      expect(res.eligibleOwners.find((o) => o.userId === OP_B)!.roles.slice().sort()).toEqual(['classroom_staff', 'exception_operator']);
      // Server owner policy on main (P2-059a): only school_admin / exception_operator are eligible,
      // so a classroom_staff-only user is absent, and the RCC does not add them.
      expect(ids).not.toContain(CLASSROOM);
      expect(choices.map((c) => c.userId)).not.toContain(CLASSROOM);
      expect(choices.find((c) => c.userId === OP_B)!.label).toMatch(/^P2-048h /);
      for (const absent of [INACTIVE, PINE_OP, GUARDIAN_ONLY]) expect(ids).not.toContain(absent);
    });
  }

  it('both callers get the same list for the same case; the read writes no audit row', async () => {
    const exceptionId = await newCase();
    const before = Number((await db.get<{ c: number }>(`SELECT COUNT(*) AS c FROM audit_event`))?.c ?? 0);
    const a = await as(IDS.userOakAdmin).listEligibleOwners(exceptionId);
    const b = await as(OP_A).listEligibleOwners(exceptionId);
    expect(b).toEqual(a);
    const after = Number((await db.get<{ c: number }>(`SELECT COUNT(*) AS c FROM audit_event`))?.c ?? 0);
    expect(after).toBe(before);
  });

  it('rcc_operator: the RCC never calls the route (shouldFetchEligibleOwners false); TEST-ONLY raw GET is 403 ROLE_DENIED', async () => {
    const exceptionId = await newCase();
    const roles = await rolesOf(IDS.userOakRcc);
    const item = apiExceptionToView(await as(IDS.userOakRcc).getException(exceptionId))!;
    expect(shouldFetchEligibleOwners(roles, item)).toBe(false);
    const err = await apiError(as(IDS.userOakRcc).request('GET', `/v1/exceptions/${exceptionId}/eligible-owners`));
    expect(err.status).toBe(403);
    expect(err.code).toBe('ROLE_DENIED');
    expect(explainEligibleOwnersError(err.status, err.code, err.message)).toMatch(/^ROLE_DENIED: .*Only school_admin or exception_operator/s);
  });

  it("404 NOT_FOUND for another school's case (Pine operator, Oak case), explained as not-found and not an empty list", async () => {
    const exceptionId = await newCase();
    const err = await apiError(as(PINE_OP, IDS.schoolPine).listEligibleOwners(exceptionId));
    expect(err.status).toBe(404);
    expect(err.code).toBe('NOT_FOUND');
    const text = explainEligibleOwnersError(err.status, err.code, err.message);
    expect(text).toMatch(/^NOT_FOUND: /);
    expect(text).toMatch(/another school/);
    expect(text).toMatch(/not an empty owner list/);
  });

  it('404 NOT_FOUND for an unknown id and a malformed id', async () => {
    for (const id of [randomUUID(), 'not-a-uuid']) {
      const err = await apiError(as(IDS.userOakAdmin).listEligibleOwners(id));
      expect(err.status).toBe(404);
      expect(err.code).toBe('NOT_FOUND');
      expect(explainEligibleOwnersError(err.status, err.code, err.message)).toMatch(/not an empty owner list/);
    }
  });

  it('assigning someone from the returned list succeeds (school_admin assigns OP_B), and the re-read still matches the server', async () => {
    const exceptionId = await newCase();
    const admin = as(IDS.userOakAdmin);
    const choices = ownerChoicesFromEligible((await admin.listEligibleOwners(exceptionId)).eligibleOwners);
    const item = apiExceptionToView(await admin.getException(exceptionId))!;
    const plan = planOwnerAssign({ roles: ['school_admin'], item, ownerUserId: OP_B, reason: 'Covering the afternoon queue', choices });
    if (!plan.send) throw new Error(plan.message);
    const res = await admin.assignExceptionOwner(exceptionId, plan.body, nextOwnerAttempt(null, exceptionId, plan.body).key);
    expect(res.exception.ownerUserId).toBe(OP_B);
    expect(res.assignment).toMatchObject({ newOwnerUserId: OP_B, grantsRoles: false, grantsReleaseAuthority: false, permitsSelfSecondaryApproval: false });
    // Refetch after success (what the hook does): the current owner is listed iff eligible, and it is.
    const again = await admin.listEligibleOwners(exceptionId);
    expect(again.eligibleOwners.map((o) => o.userId)).toContain(OP_B);
    expect(ownerChoicesFromEligible(again.eligibleOwners).map((c) => c.userId)).toEqual(again.eligibleOwners.map((o) => o.userId));
  });

  it('a user absent from the list is not offered, even when the signed-in role could act; choices never come from /v1/me', async () => {
    const exceptionId = await newCase();
    const choices = ownerChoicesFromEligible((await as(OP_A).listEligibleOwners(exceptionId)).eligibleOwners);
    const item = apiExceptionToView(await as(OP_A).getException(exceptionId))!;
    for (const ownerUserId of [INACTIVE, PINE_OP, GUARDIAN_ONLY, IDS.userOakGuardianAvery]) {
      expect(choices.map((c) => c.userId)).not.toContain(ownerUserId);
      const plan = planOwnerAssign({ roles: ['exception_operator'], item, ownerUserId, reason: 'Covering', choices });
      expect(plan.send).toBe(false);
      if (!plan.send) expect(plan.code).toBe('OWNER_NOT_OFFERED');
    }
    // The signed-in user is offered only because the server listed them: drop them from the
    // server list and the planner refuses to offer them (no self-fallback).
    const withoutSelf = choices.filter((c) => c.userId !== OP_A);
    const self = planOwnerAssign({ roles: ['exception_operator'], item, ownerUserId: OP_A, reason: 'Covering', choices: withoutSelf });
    expect(self.send).toBe(false);
    if (!self.send) expect(self.code).toBe('OWNER_NOT_OFFERED');
  });

  it('eligibility changes between reads: a deactivated user drops off on re-read, is no longer offered, and a TEST-ONLY raw POST gets 422 OWNER_NOT_ELIGIBLE', async () => {
    const exceptionId = await newCase();
    const admin = as(IDS.userOakAdmin);
    const first = (await admin.listEligibleOwners(exceptionId)).eligibleOwners.map((o) => o.userId);
    expect(first).toContain(LEAVER);
    await db.run(`UPDATE membership SET deactivated_at = ? WHERE user_id = ?`, [new Date().toISOString(), LEAVER]); // test-only setup
    const second = await admin.listEligibleOwners(exceptionId);
    expect(second.eligibleOwners.map((o) => o.userId)).not.toContain(LEAVER);
    const item = apiExceptionToView(await admin.getException(exceptionId))!;
    const plan = planOwnerAssign({ roles: ['school_admin'], item, ownerUserId: LEAVER, reason: 'Covering', choices: ownerChoicesFromEligible(second.eligibleOwners) });
    expect(plan.send).toBe(false);
    if (!plan.send) expect(plan.code).toBe('OWNER_NOT_OFFERED');
    const err = await apiError(admin.assignExceptionOwner(exceptionId, { expectedVersion: item.version, ownerUserId: LEAVER, reason: 'Covering' }, `test-only-${randomUUID()}`));
    expect(err.status).toBe(422);
    expect(err.code).toBe('OWNER_NOT_ELIGIBLE');
    expect(explainOwnerError(err.code)).toMatch(/^OWNER_NOT_ELIGIBLE: /);
  });

  it('TEST-ONLY unauthenticated GET is 401 (the RCC always signs)', async () => {
    const exceptionId = await newCase();
    const r = await fetch(`${baseUrl}/v1/exceptions/${exceptionId}/eligible-owners`, { headers: { 'X-School-Id': IDS.schoolOak } });
    expect(r.status).toBe(401);
  });
});
