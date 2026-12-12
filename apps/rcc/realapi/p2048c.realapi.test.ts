// @vitest-environment node
/**
 * TASK-P2-048c real-API tests, bound to cloud-api at main a505fec (P2-048a contract + P2-048b server).
 * P2-048h: owner choices now come from GET /v1/exceptions/{id}/eligible-owners (P2-048f), not /v1/me.
 * In-process cloud-api (buildApp + in-memory sql.js + synthetic seed) on 127.0.0.1 with an
 * OS-assigned port (never 4000 or 5173). RCC CloudApiClient mints signed synthetic HS256 Bearer
 * tokens and sends X-School-Id; no tokens in query strings.
 *
 * Test-local synthetic identities are inserted directly. userOakRcc keeps its seeded roles
 * (rcc_operator + pickup_staff) and is not changed. No guardian-only route is called. Exception
 * resolve is never called. Calls marked TEST-ONLY are raw calls the RCC UI never makes.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { openCloudDb, type DbClient } from '../../../services/cloud-api/src/db/client.js';
import { seedSyntheticFixture } from '../../../services/cloud-api/src/db/seed.js';
import { IDS } from '../../../services/cloud-api/src/db/ids.js';
import { buildApp } from '../../../services/cloud-api/src/app.js';
import { CloudApiClient, CloudApiError } from '../src/api/client.js';
import { apiExceptionToView, type ExceptionCaseView } from '../src/lib/exceptions.js';
import {
  OWNER_REASON_MAX_LENGTH,
  canAssignOwner,
  explainOwnerError,
  nextOwnerAttempt,
  ownerChoicesFromEligible,
  planOwnerAssign,
  type OwnerAttempt,
} from '../src/lib/ownerAssign.js';
import {
  HandoffVisitDisassociatedError,
  handoffBlockText,
  handoffOrBlock,
} from '../src/lib/handoffBlock.js';
import { explainServerCode, isRefusalNotConflict } from '../src/lib/serverCodes.js';
import { unusedSchoolDate } from './unusedSchoolDate.js';
import { replaceDismissalRow } from './rosterSetup.js';

const OP_ONE = '33333333-3333-4333-8333-33333348c201'; // exception_operator (test-local)
const OP_TWO = '33333333-3333-4333-8333-33333348c202'; // exception_operator (test-local)
const INACTIVE = '33333333-3333-4333-8333-33333348c203'; // exception_operator, membership deactivated
const PINE_STAFF = '33333333-3333-4333-8333-33333348c204'; // exception_operator at Pine only
const GUARDIAN_ONLY = '33333333-3333-4333-8333-33333348c205'; // guardian-only membership at Oak
// Free-text reasons (the contract's shape). Synthetic operational text only; no custody details.
const R_FIRST = 'First owner for this unassigned case';
const R_COVER = 'Covering while the previous owner is off shift';
const R_BALANCE = 'Workload balancing across operators';

let db: DbClient;
let app: Awaited<ReturnType<typeof buildApp>>;
let baseUrl = '';
let port = 0;

function as(actorId: string, schoolId: string = IDS.schoolOak): CloudApiClient {
  return new CloudApiClient({ baseUrl, actorId, schoolId });
}

async function insertUser(id: string, roles: string[], school: string = IDS.schoolOak, deactivated = false) {
  await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`, [
    id,
    `P2-048c ${roles.join('+')}`,
    `${id.slice(-8)}@synthetic.invalid`,
  ]);
  await db.run(
    `INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version, deactivated_at) VALUES (?, ?, ?, ?, ?, 1, ?)`,
    [randomUUID(), IDS.tenant, school, id, JSON.stringify(roles), deactivated ? new Date().toISOString() : null],
  );
}

async function newSession(): Promise<string> {
  const admin = as(IDS.userOakAdmin);
  const created = await admin.createSession({
    schoolId: IDS.schoolOak,
    schoolDate: unusedSchoolDate(),
    mode: 'STANDARD',
    policyRevision: 1,
  });
  await admin.startSession(created.sessionId, created.version);
  return created.sessionId;
}

async function newCase(): Promise<{ sessionId: string; exceptionId: string }> {
  const sessionId = await newSession();
  const created = await as(OP_ONE).createException({
    sessionId,
    type: 'unknown_tag',
    severity: 'high',
    reason: 'Synthetic P2-048c case.',
  });
  return { sessionId, exceptionId: created.exceptionId };
}

async function viewOf(actorId: string, exceptionId: string): Promise<ExceptionCaseView> {
  return apiExceptionToView(await as(actorId).getException(exceptionId))!;
}

async function rolesOf(actorId: string): Promise<string[]> {
  const me = await as(actorId).me();
  return me.memberships.find((m) => m.schoolId === IDS.schoolOak)?.roles ?? [];
}

/** P2-048h: the RCC's owner choices, exactly the server's eligible-owner list for the case. */
async function eligibleChoices(actorId: string, exceptionId: string) {
  return ownerChoicesFromEligible((await as(actorId).listEligibleOwners(exceptionId)).eligibleOwners);
}

/** The same steps the RCC hook takes: planner (choices from GET eligible-owners) → client with the attempt key. */
async function assignViaRcc(actorId: string, exceptionId: string, reason: string = R_COVER) {
  const c = as(actorId);
  const me = await c.me();
  const roles = me.memberships.find((m) => m.schoolId === IDS.schoolOak)?.roles ?? [];
  const choices = await eligibleChoices(actorId, exceptionId);
  const item = await viewOf(actorId, exceptionId);
  const plan = planOwnerAssign({ roles, item, ownerUserId: actorId, reason, choices });
  if (!plan.send) throw new Error(plan.message);
  expect(Object.keys(plan.body).sort()).toEqual(['expectedVersion', 'ownerUserId', 'reason']);
  const attempt = nextOwnerAttempt(null, exceptionId, plan.body);
  return { res: await c.assignExceptionOwner(exceptionId, plan.body, attempt.key), plan, attempt };
}

async function apiError(p: Promise<unknown>): Promise<CloudApiError> {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(CloudApiError);
  return err as CloudApiError;
}

async function count(sql: string, params: unknown[] = []): Promise<number> {
  return Number((await db.get<{ c: number }>(sql, params))?.c ?? 0);
}

beforeAll(async () => {
  db = await openCloudDb({ filePath: null, seed: seedSyntheticFixture });
  await insertUser(OP_ONE, ['exception_operator']);
  await insertUser(OP_TWO, ['exception_operator']);
  await insertUser(INACTIVE, ['exception_operator'], IDS.schoolOak, true);
  await insertUser(PINE_STAFF, ['exception_operator'], IDS.schoolPine);
  await insertUser(GUARDIAN_ONLY, ['guardian']);
  app = await buildApp(db);
  await app.listen({ host: '127.0.0.1', port: 0 });
  port = (app.server.address() as AddressInfo).port;
  baseUrl = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await app?.close();
  await db?.close();
});

describe('P2-048c real cloud-api: harness', () => {
  it('uses an ephemeral port (not 4000/5173); userOakRcc keeps its seeded roles', async () => {
    expect(port).toBeGreaterThan(0);
    expect([4000, 5173]).not.toContain(port);
    const roles = await rolesOf(IDS.userOakRcc);
    expect(roles.sort()).toEqual(['pickup_staff', 'rcc_operator']);
  });
});

describe('P2-048c real cloud-api: exception owner assign / reassign (POST /v1/exceptions/{id}/owner)', () => {
  it('school_admin assigns (self, from the eligible-owner list); exception_operator reassigns; audit + assignment flags; the stale version is STALE_VERSION', async () => {
    const { sessionId, exceptionId } = await newCase();
    const before = await viewOf(IDS.userOakAdmin, exceptionId);
    expect(before.ownerUserId ?? null).toBeNull();

    const first = await assignViaRcc(IDS.userOakAdmin, exceptionId, R_FIRST);
    expect(first.res.exception.ownerUserId).toBe(IDS.userOakAdmin);
    expect(first.res.exception.version).toBe(before.version + 1);
    expect(first.res.assignment).toMatchObject({
      previousOwnerUserId: null,
      newOwnerUserId: IDS.userOakAdmin,
      actorId: IDS.userOakAdmin,
      reason: R_FIRST,
      grantsRoles: false,
      grantsReleaseAuthority: false,
      permitsSelfSecondaryApproval: false,
    });
    expect(first.res.audit.action).toBe('exception_owner_assign');
    expect(first.res.audit.entityType).toBe('exception_case');
    expect(first.res.audit.entityId).toBe(exceptionId);
    expect(first.res.audit.afterState).toBe(IDS.userOakAdmin);
    expect(first.res.audit.reason).toBe(R_FIRST);

    const second = await assignViaRcc(OP_TWO, exceptionId, R_COVER);
    expect(second.res.assignment.previousOwnerUserId).toBe(IDS.userOakAdmin);
    expect(second.res.assignment.newOwnerUserId).toBe(OP_TWO);
    expect(second.res.audit.beforeState).toBe(IDS.userOakAdmin);
    expect(second.res.audit.afterState).toBe(OP_TWO);
    const after = await viewOf(OP_ONE, exceptionId);
    expect(after.ownerUserId).toBe(OP_TWO);
    expect(after.status).not.toBe('resolved');

    // The audit strip read (GET /v1/audit-events) carries both server rows.
    const audit = await as(IDS.userOakAdmin).listAuditEvents(sessionId);
    const ids = audit.auditEvents.map((r) => r.auditId);
    expect(ids).toContain(first.res.audit.auditId);
    expect(ids).toContain(second.res.audit.auditId);

    // STALE_VERSION: the admin's first plan carried the pre-reassign version.
    const stale = await apiError(
      as(IDS.userOakAdmin).assignExceptionOwner(exceptionId, first.plan.body, `exception-owner-${randomUUID()}`),
    );
    expect(stale.status).toBe(409);
    expect(stale.code).toBe('STALE_VERSION');
    expect(isRefusalNotConflict(stale.status, stale.code)).toBe(false);
    expect(explainOwnerError(stale.code, stale.message)).toMatch(/^STALE_VERSION: The record changed/);
    expect((await viewOf(OP_ONE, exceptionId)).ownerUserId).toBe(OP_TWO);
  });

  it('free-text reason: sent and stored exactly as typed (no trimming); whitespace-only is blocked in the UI; server caps at 500 (P2-059c)', async () => {
    const { sessionId, exceptionId } = await newCase();
    const choices = await eligibleChoices(OP_ONE, exceptionId);
    let item = await viewOf(OP_ONE, exceptionId);
    for (const reason of ['   ', '\t', '']) {
      const blocked = planOwnerAssign({ roles: ['exception_operator'], item, ownerUserId: OP_ONE, reason, choices });
      expect(blocked.send).toBe(false);
      if (!blocked.send) expect(blocked.code).toBe('REASON_REQUIRED');
    }
    const typed = '  Covering lane 2 during the afternoon rush  ';
    const ok = await assignViaRcc(OP_ONE, exceptionId, typed);
    expect(ok.plan.body.reason).toBe(typed);
    expect(ok.res.assignment.reason).toBe(typed);
    expect(ok.res.audit.reason).toBe(typed);
    const stored = await db.get<{ reason: string }>(
      `SELECT reason FROM audit_event WHERE action = 'exception_owner_assign' AND entity_id = ?`,
      [exceptionId],
    );
    expect(stored?.reason).toBe(typed);
    const listed = await as(IDS.userOakAdmin).listAuditEvents(sessionId);
    expect(listed.auditEvents.find((r) => r.auditId === ok.res.audit.auditId)?.reason).toBe(typed);

    // Main now caps request reasons at 500 (P2-059c, 422 VALIDATION). The RCC owner panel has no
    // client cap yet (OWNER_REASON_MAX_LENGTH null; follow-up), so the server enforces it.
    expect(OWNER_REASON_MAX_LENGTH).toBeNull();
    const tooLong = 'x'.repeat(501);
    const rejected = await apiError(
      as(IDS.userOakAdmin).assignExceptionOwner(
        exceptionId,
        { expectedVersion: (await viewOf(IDS.userOakAdmin, exceptionId)).version, ownerUserId: IDS.userOakAdmin, reason: tooLong },
        `test-only-${randomUUID()}`,
      ),
    );
    expect(rejected.status).toBe(422);
    expect(rejected.code).toBe('VALIDATION');
    const long = `Reassigned for coverage ${'x'.repeat(476)}`;
    expect(long.length).toBe(500);
    item = await viewOf(IDS.userOakAdmin, exceptionId);
    const plan = planOwnerAssign({
      roles: ['school_admin'],
      item,
      ownerUserId: IDS.userOakAdmin,
      reason: long,
      choices: await eligibleChoices(IDS.userOakAdmin, exceptionId),
    });
    if (!plan.send) throw new Error(plan.message);
    const res = await as(IDS.userOakAdmin).assignExceptionOwner(exceptionId, plan.body, nextOwnerAttempt(null, exceptionId, plan.body).key);
    expect(res.assignment.reason).toBe(long);
    expect(res.exception.ownerUserId).toBe(IDS.userOakAdmin);
  });

  it('rcc_operator is not offered the control; TEST-ONLY raw call gets 403 ROLE_DENIED and nothing changes', async () => {
    const { exceptionId } = await newCase();
    const roles = await rolesOf(IDS.userOakRcc);
    expect(canAssignOwner(roles)).toBe(false);
    const item = await viewOf(IDS.userOakRcc, exceptionId);
    // rcc_operator never reads the eligible-owner list (403 for it), so the RCC has no choices.
    const plan = planOwnerAssign({
      roles,
      item,
      ownerUserId: IDS.userOakRcc,
      reason: R_COVER,
      choices: null,
    });
    expect(plan.send).toBe(false);
    if (!plan.send) expect(plan.code).toBe('ROLE_DENIED');
    // TEST-ONLY raw call (the UI never sends this for rcc_operator).
    const err = await apiError(
      as(IDS.userOakRcc).assignExceptionOwner(
        exceptionId,
        { expectedVersion: item.version, ownerUserId: OP_ONE, reason: R_COVER },
        `test-only-${randomUUID()}`,
      ),
    );
    expect(err.status).toBe(403);
    expect(err.code).toBe('ROLE_DENIED');
    const still = await viewOf(OP_ONE, exceptionId);
    expect(still.ownerUserId ?? null).toBeNull();
    expect(still.version).toBe(item.version);
  });

  it('REASON_REQUIRED and VERSION_REQUIRED: the planner blocks; TEST-ONLY raw calls show the server codes', async () => {
    const { exceptionId } = await newCase();
    const item = await viewOf(OP_ONE, exceptionId);
    const choices = await eligibleChoices(OP_ONE, exceptionId);
    const noReason = planOwnerAssign({ roles: ['exception_operator'], item, ownerUserId: OP_ONE, reason: '  ', choices });
    expect(noReason.send).toBe(false);
    if (!noReason.send) expect(noReason.code).toBe('REASON_REQUIRED');
    const noVersion = planOwnerAssign({
      roles: ['exception_operator'],
      item: { ...item, version: null as unknown as number },
      ownerUserId: OP_ONE,
      reason: R_FIRST,
      choices,
    });
    expect(noVersion.send).toBe(false);
    if (!noVersion.send) expect(noVersion.code).toBe('VERSION_REQUIRED');

    const path = `/v1/exceptions/${exceptionId}/owner`;
    const raw = (body: Record<string, unknown>) =>
      apiError(as(OP_ONE).request('POST', path, { body, idempotencyKey: `test-only-${randomUUID()}` }));
    for (const reason of ['', '   ']) {
      const err = await raw({ expectedVersion: item.version, ownerUserId: OP_ONE, reason });
      expect(err.status).toBe(422);
      expect(err.code).toBe('REASON_REQUIRED');
      expect(explainOwnerError(err.code)).toMatch(/^REASON_REQUIRED: A reason is required/);
    }
    const tabs = await raw({ expectedVersion: item.version, ownerUserId: OP_ONE, reason: '\t\n ' });
    expect(tabs.code).toBe('REASON_REQUIRED');
    const nonString = await raw({ expectedVersion: item.version, ownerUserId: OP_ONE, reason: 42 });
    expect(nonString.code).toBe('REASON_REQUIRED');
    const missingReason = await raw({ expectedVersion: item.version, ownerUserId: OP_ONE });
    expect(missingReason.code).toBe('REASON_REQUIRED');
    const v = await raw({ ownerUserId: OP_ONE, reason: R_FIRST });
    expect(v.status).toBe(409);
    expect(v.code).toBe('VERSION_REQUIRED');
    expect(explainOwnerError(v.code)).toMatch(/^VERSION_REQUIRED: /);
    expect((await viewOf(OP_ONE, exceptionId)).version).toBe(item.version);
  });

  it('OWNER_NOT_ELIGIBLE: other-school, inactive, and guardian-only users are not offered; TEST-ONLY raw calls get 422', async () => {
    const { exceptionId } = await newCase();
    const item = await viewOf(OP_ONE, exceptionId);
    const choices = await eligibleChoices(OP_ONE, exceptionId);
    const offered = choices.map((c) => c.userId);
    expect(offered).toContain(OP_ONE);
    for (const absent of [PINE_STAFF, INACTIVE, GUARDIAN_ONLY]) expect(offered).not.toContain(absent);
    for (const ownerUserId of [PINE_STAFF, INACTIVE, GUARDIAN_ONLY, randomUUID()]) {
      const plan = planOwnerAssign({ roles: ['exception_operator'], item, ownerUserId, reason: R_BALANCE, choices });
      expect(plan.send).toBe(false);
      if (!plan.send) expect(plan.code).toBe('OWNER_NOT_OFFERED');
      // TEST-ONLY raw call with an owner the UI cannot offer.
      const err = await apiError(
        as(OP_ONE).assignExceptionOwner(
          exceptionId,
          { expectedVersion: item.version, ownerUserId, reason: R_BALANCE },
          `test-only-${randomUUID()}`,
        ),
      );
      expect(err.status).toBe(422);
      expect(err.code).toBe('OWNER_NOT_ELIGIBLE');
      expect(explainOwnerError(err.code)).toMatch(/^OWNER_NOT_ELIGIBLE: The chosen owner is not an active staff member/);
    }
    // An inactive or other-school user cannot even read GET /v1/me at Oak (and the eligible-owner list omits them).
    const inactiveMe = await apiError(as(INACTIVE).me());
    expect(inactiveMe.status).toBeGreaterThanOrEqual(401);
    const pineAtOak = await apiError(as(PINE_STAFF).me());
    expect(pineAtOak.status).toBeGreaterThanOrEqual(401);
    expect((await viewOf(OP_ONE, exceptionId)).ownerUserId ?? null).toBeNull();
  });

  it('idempotency: a retry of the same attempt reuses the key and replays the stored 200 (one write); same key + different body is 409 IDEMPOTENCY_CONFLICT', async () => {
    const { exceptionId } = await newCase();
    const c = as(OP_ONE);
    const item = await viewOf(OP_ONE, exceptionId);
    const plan = planOwnerAssign({
      roles: ['exception_operator'],
      item,
      ownerUserId: OP_ONE,
      reason: R_COVER,
      choices: await eligibleChoices(OP_ONE, exceptionId),
    });
    if (!plan.send) throw new Error(plan.message);
    const auditsBefore = await count(`SELECT COUNT(*) AS c FROM audit_event WHERE action = 'exception_owner_assign' AND entity_id = ?`, [exceptionId]);

    const attempt: OwnerAttempt = nextOwnerAttempt(null, exceptionId, plan.body);
    const first = await c.assignExceptionOwner(exceptionId, plan.body, attempt.key);
    // Simulate "response lost, user retries the same attempt": the hook keeps the attempt open
    // after a transport failure, and nextOwnerAttempt returns the same key for the same body.
    const retry = nextOwnerAttempt(attempt, exceptionId, plan.body);
    expect(retry.key).toBe(attempt.key);
    const replay = await c.assignExceptionOwner(exceptionId, plan.body, retry.key);
    expect(replay.audit.auditId).toBe(first.audit.auditId);
    expect(replay.exception.version).toBe(first.exception.version);
    expect(replay.assignment).toEqual(first.assignment);
    expect(
      await count(`SELECT COUNT(*) AS c FROM audit_event WHERE action = 'exception_owner_assign' AND entity_id = ?`, [exceptionId]),
    ).toBe(auditsBefore + 1);
    expect((await viewOf(OP_ONE, exceptionId)).version).toBe(item.version + 1);

    // TEST-ONLY: reusing that key with a different body.
    const conflict = await apiError(
      c.assignExceptionOwner(exceptionId, { ...plan.body, reason: R_BALANCE }, attempt.key),
    );
    expect(conflict.status).toBe(409);
    expect(conflict.code).toBe('IDEMPOTENCY_CONFLICT');

    // A new attempt (different body) gets a new key.
    const fresh = nextOwnerAttempt({ ...attempt, open: false }, exceptionId, plan.body);
    expect(fresh.key).not.toBe(attempt.key);
  });
});

describe('P2-048c real cloud-api: VISIT_DISASSOCIATED on the RCC handoff call', () => {
  it('handoffOrBlock (the RCC handoff path) turns 409 VISIT_DISASSOCIATED into a visit-observation disassociation; nothing changes; no re-link', async () => {
    const sessionId = await newSession();
    const rcc = as(IDS.userOakRcc); // rcc_operator + pickup_staff (seeded; unchanged)
    const visitId = randomUUID();
    await db.run(
      `INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version)
       VALUES (?, ?, ?, ?, 'lane-1', ?, ?, 'needs_resolution', 1)`,
      [visitId, IDS.tenant, IDS.schoolOak, sessionId, IDS.vehicleOak, IDS.familyOak],
    );
    // P2-086 (R-2): the server checks association first, so the visit must carry the student
    // for VISIT_DISASSOCIATED to be reached.
    await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [visitId, IDS.studentAlice]);
    const dis = await rcc.resolveVisitUnknown(visitId, 1);
    expect(dis.disassociated).toBe(true);
    const dismissalId = randomUUID();
    // P2-131b R2 provisioning: replace the session-start `expected` row with the state this fixture needs (setup only).
    await replaceDismissalRow(db, sessionId, IDS.studentAlice);
    await db.run(
      `INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version)
       VALUES (?, ?, ?, ?, ?, NULL, 'ready_for_pickup', 1)`,
      [dismissalId, IDS.tenant, IDS.schoolOak, sessionId, IDS.studentAlice],
    );

    const err = await handoffOrBlock(rcc, { dismissalId, version: 1 }, visitId).then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(HandoffVisitDisassociatedError);
    const blocked = err as HandoffVisitDisassociatedError;
    expect(blocked.code).toBe('VISIT_DISASSOCIATED');
    expect(blocked.dismissalId).toBe(dismissalId);
    expect(blocked.message).toMatch(/^VISIT_DISASSOCIATED: /);
    expect(blocked.message).toMatch(/visit-observation disassociation, not an exception resolution/);
    expect(blocked.message).toMatch(/no re-link workflow/);
    expect(blocked.message).toMatch(/stays blocked/);

    // Server state unchanged; the visit read shows disassociated, which the RCC also uses to pre-block.
    const listed = await rcc.listDismissals(sessionId);
    const row = listed.dismissals.find((d) => d.dismissalId === dismissalId)!;
    expect(row.state).toBe('ready_for_pickup');
    expect(row.version).toBe(1);
    expect(row.releaseCommitId ?? null).toBeNull();
    const visits = await rcc.listVisits(sessionId);
    const visit = visits.visits.find((v) => v.visitId === visitId);
    expect(visit?.disassociated).toBe(true);
    expect(handoffBlockText(visit, undefined)).toMatch(/^VISIT_DISASSOCIATED \(from the server visit read\)/);

    // Still blocked on a second attempt (no re-link exists).
    await expect(handoffOrBlock(rcc, { dismissalId, version: 1 }, visitId)).rejects.toBeInstanceOf(HandoffVisitDisassociatedError);
  });

  it('a normal visit still hands off through the same helper', async () => {
    // C1 (CHANDRA_DECISIONS_2026-11-07 item 2): Standard handoff requires a recorded eligible
    // pickup party (visit_party + active guardian relationship). Use Oak Jordan + Avery (seeded).
    const sessionId = await newSession();
    const rcc = as(IDS.userOakRcc);
    const visitId = randomUUID();
    await db.run(
      `INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version)
       VALUES (?, ?, ?, ?, 'lane-1', ?, ?, 'queued', 1)`,
      [visitId, IDS.tenant, IDS.schoolOak, sessionId, IDS.vehicleOak, IDS.familyOak],
    );
    const dismissalId = randomUUID();
    // P2-131b R2 provisioning: replace the session-start `expected` row with the state this fixture needs (setup only).
    await replaceDismissalRow(db, sessionId, IDS.studentJordan);
    await db.run(
      `INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version)
       VALUES (?, ?, ?, ?, ?, NULL, 'ready_for_pickup', 1)`,
      [dismissalId, IDS.tenant, IDS.schoolOak, sessionId, IDS.studentJordan],
    );
    await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [visitId, IDS.studentJordan]);
    await db.run(
      `INSERT INTO visit_party (id, tenant_id, school_id, visit_id, student_id, guardian_user_id, delegation_id, actor_id, actor_role, source)
       VALUES (?, ?, ?, ?, ?, ?, NULL, ?, 'pickup_staff', 'checkpoint_confirm')`,
      [randomUUID(), IDS.tenant, IDS.schoolOak, visitId, IDS.studentJordan, IDS.userOakGuardianAvery, IDS.userOakRcc],
    );
    const d = await handoffOrBlock(rcc, { dismissalId, version: 1 }, visitId);
    expect(d.state).toBe('release_authorized');
  });

  it('P2-085r: a visit that does not carry the student gives 409 NOT_ASSOCIATED (checked before VISIT_DISASSOCIATED); nothing changes', async () => {
    const sessionId = await newSession();
    const rcc = as(IDS.userOakRcc);
    const visitId = randomUUID();
    await db.run(
      `INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version)
       VALUES (?, ?, ?, ?, 'lane-1', ?, ?, 'needs_resolution', 1)`,
      [visitId, IDS.tenant, IDS.schoolOak, sessionId, IDS.vehicleOak, IDS.familyOak],
    );
    const dis = await rcc.resolveVisitUnknown(visitId, 1);
    expect(dis.disassociated).toBe(true);
    const dismissalId = randomUUID();
    // P2-131b R2 provisioning: replace the session-start `expected` row with the state this fixture needs (setup only).
    await replaceDismissalRow(db, sessionId, IDS.studentAlice);
    await db.run(
      `INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version)
       VALUES (?, ?, ?, ?, ?, NULL, 'ready_for_pickup', 1)`,
      [dismissalId, IDS.tenant, IDS.schoolOak, sessionId, IDS.studentAlice],
    );
    const err = await handoffOrBlock(rcc, { dismissalId, version: 1 }, visitId).then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(CloudApiError);
    expect(err).not.toBeInstanceOf(HandoffVisitDisassociatedError);
    const api = err as CloudApiError;
    expect(api.status).toBe(409);
    expect(api.code).toBe('NOT_ASSOCIATED');
    expect(isRefusalNotConflict(api.status, api.code)).toBe(true);
    expect(explainServerCode(api.code, api.message)).toMatch(/^NOT_ASSOCIATED: This student is not associated with that visit/);
    const row = (await rcc.listDismissals(sessionId)).dismissals.find((x) => x.dismissalId === dismissalId)!;
    expect(row.state).toBe('ready_for_pickup');
    expect(row.version).toBe(1);
    expect(row.releaseCommitId ?? null).toBeNull();
  });
});
