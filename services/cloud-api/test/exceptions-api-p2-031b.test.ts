/**
 * TASK-P2-031b — exceptions, audit, and membership API.
 * Contract: docs/architecture/EXCEPTIONS_CONTRACTS.md.
 * Synthetic only. Does not add exception_operator to the Oak seed.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import { seedSyntheticFixture } from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import type { FastifyInstance } from 'fastify';
import { authHeaders } from './helpers/authHeaders.js';

const EXCEPTION_OPERATOR = '33333333-3333-4333-8333-333333333399';
const PICKUP_ONLY = '33333333-3333-4333-8333-333333333397';
const DUAL_RCC = '33333333-3333-4333-8333-333333333398';

let db: DbClient;
let app: FastifyInstance;

function inject(
  method: string,
  url: string,
  opts: { actorId: string; schoolId?: string; idem?: string; body?: unknown },
) {
  return app.inject({
    method,
    url,
    headers: authHeaders(opts.actorId, opts.schoolId ?? IDS.schoolOak, opts.idem),
    payload: opts.body as object | undefined,
  });
}

async function insertUser(id: string, name: string, roles: string[]) {
  await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`, [
    id,
    name,
    `${id.slice(0, 8)}@synthetic.invalid`,
  ]);
  await db.run(
    `INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`,
    [randomUUID(), IDS.tenant, IDS.schoolOak, id, JSON.stringify(roles)],
  );
}

async function createCase(actorId: string, body: Record<string, unknown>, idem = randomUUID()) {
  const res = await inject('POST', '/v1/exceptions', { actorId, idem, body });
  return res;
}

function baseBody(extra: Record<string, unknown> = {}) {
  return {
    sessionId: IDS.sessionOakEnhanced,
    type: 'mismatched_tag_plate',
    severity: 'high',
    reason: 'Tag and plate disagree (synthetic).',
    ...extra,
  };
}

async function signalCount() {
  const row = await db.get<{ c: number }>(`SELECT COUNT(*) AS c FROM signal_command`);
  return Number(row?.c ?? 0);
}

async function dismissalVersion() {
  const row = await db.get<{ version: number; state: string }>(
    `SELECT version, state FROM student_dismissal WHERE id = ?`,
    [IDS.dismissalJordanEnhanced],
  );
  return { version: Number(row?.version), state: String(row?.state) };
}

async function outbox(eventType: string, exceptionId: string) {
  const rows = await db.all<{ payload_json: string; event_type: string }>(
    `SELECT event_type, payload_json FROM outbox_event WHERE event_type = ?`,
    [eventType],
  );
  return rows
    .map((row) => JSON.parse(String(row.payload_json)) as Record<string, unknown>)
    .filter((payload) => payload.exceptionId === exceptionId);
}

before(async () => {
  db = await openCloudDb({ filePath: null, seed: seedSyntheticFixture });
  await insertUser(EXCEPTION_OPERATOR, 'Oak Exception Operator', ['exception_operator']);
  await insertUser(PICKUP_ONLY, 'Oak Pickup Only', ['pickup_staff']);
  await insertUser(DUAL_RCC, 'Oak RCC Dual', ['rcc_operator', 'pickup_staff']);
  app = await buildApp(db);
  await app.ready();
});

after(async () => {
  await app.close();
  await db.close();
});

describe('P2-031b exceptions API', () => {
  it('leaves Oak RCC seed as rcc_operator + pickup_staff', async () => {
    const res = await inject('GET', '/v1/me', { actorId: IDS.userOakRcc });
    assert.equal(res.statusCode, 200, res.body);
    const membership = res.json().memberships[0];
    const roles = membership.roles as string[];
    assert.deepEqual(roles, ['rcc_operator', 'pickup_staff']);
    assert.equal(roles.includes('exception_operator'), false);
    const version = membership.version as number;
    assert.equal(Number.isInteger(version), true);
    assert.ok(version >= 1);

    const updated = await inject('POST', '/v1/memberships', {
      actorId: IDS.userOakAdmin,
      idem: randomUUID(),
      body: {
        userId: IDS.userOakRcc,
        roles: ['rcc_operator', 'pickup_staff'],
        reason: 'use GET /v1/me membership.version as expectedVersion',
        expectedVersion: version,
      },
    });
    assert.equal(updated.statusCode, 200, updated.body);
    assert.deepEqual(updated.json().roles, ['rcc_operator', 'pickup_staff']);
    assert.equal(updated.json().membership.version, version + 1);
    assert.equal(updated.json().roles.includes('exception_operator'), false);

    const again = await inject('GET', '/v1/me', { actorId: IDS.userOakRcc });
    assert.equal(again.statusCode, 200, again.body);
    assert.equal(again.json().memberships[0].version, version + 1);
    assert.deepEqual(again.json().memberships[0].roles, ['rcc_operator', 'pickup_staff']);
  });

  it('denies guardian, classroom, pickup, and verifier; allows the three read roles', async () => {
    for (const actorId of [IDS.userOakGuardianAvery, IDS.userOakTeacher, PICKUP_ONLY, IDS.userOakVerifier]) {
      const res = await inject('GET', '/v1/exceptions', { actorId });
      assert.equal(res.statusCode, 403, `${actorId} ${res.body}`);
      assert.equal(res.json().code, 'ROLE_DENIED');
    }
    for (const actorId of [IDS.userOakRcc, IDS.userOakAdmin, EXCEPTION_OPERATOR]) {
      const res = await inject('GET', '/v1/exceptions?sessionId=' + IDS.sessionOakEnhanced, { actorId });
      assert.equal(res.statusCode, 200, res.body);
      assert.ok(Array.isArray(res.json().exceptions));
    }
  });

  it('rcc creates but cannot resolve; school_admin cannot resolve; exception_operator can', async () => {
    const beforeSignals = await signalCount();
    const beforeDismissal = await dismissalVersion();
    const created = await createCase(IDS.userOakRcc, baseBody({ studentId: IDS.studentJordan }));
    assert.equal(created.statusCode, 201, created.body);
    const exception = created.json();
    assert.equal(exception.status, 'open');
    assert.equal(exception.ownerUserId, null);
    assert.equal(exception.restrictionDetail, null);
    assert.equal(exception.secondaryReviewerRequired, false);
    assert.ok(exception.allowedResolutions.includes('disassociate_false_observation'));
    assert.equal(JSON.stringify(exception).includes('bay'), false);
    assert.equal(exception.version, 1);

    const createdEvents = await outbox('exception.created', exception.exceptionId);
    assert.equal(createdEvents.length, 1);
    assert.equal(createdEvents[0]!.actorRole, 'rcc_operator');
    assert.equal(createdEvents[0]!.writesSignalState, undefined);
    assert.equal('bayId' in createdEvents[0]!, false);

    const rccResolve = await inject('POST', `/v1/exceptions/${exception.exceptionId}/resolve`, {
      actorId: IDS.userOakRcc,
      idem: randomUUID(),
      body: { expectedVersion: 1, resolution: 'disassociate_false_observation', reason: 'false plate' },
    });
    assert.equal(rccResolve.statusCode, 403, rccResolve.body);
    assert.equal(rccResolve.json().code, 'ROLE_DENIED');

    const adminResolve = await inject('POST', `/v1/exceptions/${exception.exceptionId}/resolve`, {
      actorId: IDS.userOakAdmin,
      idem: randomUUID(),
      body: { expectedVersion: 1, resolution: 'disassociate_false_observation', reason: 'false plate' },
    });
    assert.equal(adminResolve.statusCode, 403, adminResolve.body);
    assert.equal(adminResolve.json().code, 'ROLE_DENIED');

    const resolved = await inject('POST', `/v1/exceptions/${exception.exceptionId}/resolve`, {
      actorId: EXCEPTION_OPERATOR,
      idem: 'p2031b-resolve-1',
      body: { expectedVersion: 1, resolution: 'disassociate_false_observation', reason: 'false plate' },
    });
    assert.equal(resolved.statusCode, 200, resolved.body);
    const body = resolved.json();
    assert.equal(body.exception.status, 'resolved');
    assert.equal(body.exception.version, 2);
    assert.equal(body.audit.outcome, 'success');
    assert.equal(body.audit.action, 'exception_resolve');
    assert.equal(body.audit.entityType, 'exception_case');
    assert.equal(body.audit.entityId, exception.exceptionId);
    assert.equal(body.audit.actorId, EXCEPTION_OPERATOR);
    assert.equal(body.audit.beforeState, 'open');
    assert.equal(body.audit.afterState, 'resolved');
    assert.equal(body.audit.reason, 'false plate');
    assert.ok(body.audit.auditId);
    assert.ok(body.audit.occurredAt);
    assert.equal(JSON.stringify(body).includes('bay'), false);

    const events = await outbox('exception.resolved', exception.exceptionId);
    assert.equal(events.length, 1);
    assert.equal(events[0]!.actorRole, 'exception_operator');
    assert.equal(events[0]!.grantsGuardianAuthority, false);
    assert.equal(events[0]!.writesSignalState, false);
    assert.equal(events[0]!.afterStatus, 'resolved');
    assert.equal(events[0]!.beforeStatus, 'open');
    assert.equal('bayId' in events[0]!, false);

    const replay = await inject('POST', `/v1/exceptions/${exception.exceptionId}/resolve`, {
      actorId: EXCEPTION_OPERATOR,
      idem: 'p2031b-resolve-1',
      body: { expectedVersion: 1, resolution: 'disassociate_false_observation', reason: 'false plate' },
    });
    assert.equal(replay.statusCode, 200, replay.body);
    assert.equal(replay.json().audit.auditId, body.audit.auditId);
    assert.equal((await outbox('exception.resolved', exception.exceptionId)).length, 1);

    const again = await inject('POST', `/v1/exceptions/${exception.exceptionId}/resolve`, {
      actorId: EXCEPTION_OPERATOR,
      idem: randomUUID(),
      body: { expectedVersion: 2, resolution: 'disassociate_false_observation', reason: 'again' },
    });
    assert.equal(again.statusCode, 409, again.body);
    assert.equal(again.json().code, 'ALREADY_RESOLVED');

    assert.equal(await signalCount(), beforeSignals);
    assert.deepEqual(await dismissalVersion(), beforeDismissal);
  });

  it('rejects forbidden resolutions, bay, signal writes, and client restrictionDetail', async () => {
    const created = await createCase(EXCEPTION_OPERATOR, baseBody());
    assert.equal(created.statusCode, 201, created.body);
    const id = created.json().exceptionId as string;
    const forbidden = await inject('POST', `/v1/exceptions/${id}/resolve`, {
      actorId: EXCEPTION_OPERATOR,
      idem: randomUUID(),
      body: { expectedVersion: 1, resolution: 'authorize_exit', reason: 'no' },
    });
    assert.equal(forbidden.statusCode, 422, forbidden.body);
    assert.equal(forbidden.json().code, 'RESOLUTION_FORBIDDEN');

    const bay = await createCase(IDS.userOakAdmin, { ...baseBody(), bayId: 'bay-1' });
    assert.equal(bay.statusCode, 400, bay.body);
    assert.equal(bay.json().code, 'BAY_FORBIDDEN');

    const signal = await createCase(IDS.userOakAdmin, { ...baseBody(), desiredMovement: 'authorize_exit' });
    assert.equal(signal.statusCode, 422, signal.body);
    assert.equal(signal.json().code, 'SIGNAL_WRITE_FORBIDDEN');

    const narrative = await createCase(IDS.userOakAdmin, { ...baseBody(), restrictionDetail: 'custody story' });
    assert.equal(narrative.statusCode, 422, narrative.body);
    assert.equal(narrative.json().code, 'RESTRICTION_DETAIL_FORBIDDEN');

    const still = await inject('GET', `/v1/exceptions/${id}`, { actorId: EXCEPTION_OPERATOR });
    assert.equal(still.json().status, 'open');
  });

  it('requires a named secondary reviewer and a resolution on the case list', async () => {
    const blocked = await createCase(EXCEPTION_OPERATOR, baseBody({ type: 'custody_restriction', severity: 'critical' }));
    assert.equal(blocked.statusCode, 201, blocked.body);
    assert.equal(blocked.json().secondaryReviewerRequired, true);
    assert.equal(blocked.json().secondaryReviewerName, null);
    const denied = await inject('POST', `/v1/exceptions/${blocked.json().exceptionId}/resolve`, {
      actorId: EXCEPTION_OPERATOR,
      idem: randomUUID(),
      body: { expectedVersion: 1, resolution: 'retain_missing_student', reason: 'hold' },
    });
    assert.equal(denied.statusCode, 409, denied.body);
    assert.equal(denied.json().code, 'SECONDARY_REVIEW');
    const still = await inject('GET', `/v1/exceptions/${blocked.json().exceptionId}`, { actorId: IDS.userOakAdmin });
    assert.equal(still.json().status, 'open');

    const named = await createCase(EXCEPTION_OPERATOR, baseBody({
      type: 'staff_disagreement',
      secondaryReviewerUserId: IDS.userOakAdmin,
    }));
    assert.equal(named.statusCode, 201, named.body);
    assert.equal(named.json().secondaryReviewerName, 'Oak School Admin');
    const ok = await inject('POST', `/v1/exceptions/${named.json().exceptionId}/resolve`, {
      actorId: EXCEPTION_OPERATOR,
      idem: randomUUID(),
      body: { expectedVersion: 1, resolution: 'reconcile_duplicate_visit', reason: 'reviewed' },
    });
    assert.equal(ok.statusCode, 200, ok.body);

    const narrowedId = blocked.json().exceptionId as string;
    await db.run(
      `UPDATE exception_case SET allowed_resolutions_json = ? WHERE id = ?`,
      [JSON.stringify(['retain_missing_student']), narrowedId],
    );
    const notAllowed = await inject('POST', `/v1/exceptions/${narrowedId}/resolve`, {
      actorId: EXCEPTION_OPERATOR,
      idem: randomUUID(),
      body: { expectedVersion: 1, resolution: 'correct_misread_plate', reason: 'not on this case' },
    });
    // reviewer still unnamed, so secondary review wins before the list check
    assert.equal(notAllowed.statusCode, 409, notAllowed.body);

    await db.run(
      `UPDATE exception_case SET secondary_reviewer_required = 0 WHERE id = ?`,
      [narrowedId],
    );
    const notOnList = await inject('POST', `/v1/exceptions/${narrowedId}/resolve`, {
      actorId: EXCEPTION_OPERATOR,
      idem: randomUUID(),
      body: { expectedVersion: 1, resolution: 'correct_misread_plate', reason: 'not on this case' },
    });
    assert.equal(notOnList.statusCode, 422, notOnList.body);
    assert.equal(notOnList.json().code, 'RESOLUTION_NOT_ALLOWED');
  });

  it('masks restrictionDetail from rcc_operator and hides other-school ids', async () => {
    const created = await createCase(IDS.userOakAdmin, baseBody({ ownerUserId: IDS.userOakAdmin }));
    assert.equal(created.statusCode, 201, created.body);
    assert.equal(created.json().status, 'in_progress');
    const id = created.json().exceptionId as string;
    await db.run(`UPDATE exception_case SET restriction_detail = ? WHERE id = ?`, ['school record only', id]);

    const asAdmin = await inject('GET', `/v1/exceptions/${id}`, { actorId: IDS.userOakAdmin });
    assert.equal(asAdmin.json().restrictionDetail, 'school record only');
    const asOperator = await inject('GET', `/v1/exceptions/${id}`, { actorId: EXCEPTION_OPERATOR });
    assert.equal(asOperator.json().restrictionDetail, 'school record only');
    const asRcc = await inject('GET', `/v1/exceptions/${id}`, { actorId: IDS.userOakRcc });
    assert.equal(asRcc.json().restrictionDetail, null);
    const listed = await inject('GET', `/v1/exceptions?sessionId=${IDS.sessionOakEnhanced}`, { actorId: IDS.userOakRcc });
    const row = (listed.json().exceptions as Array<{ exceptionId: string; restrictionDetail: string | null }>)
      .find((item) => item.exceptionId === id);
    assert.ok(row);
    assert.equal(row!.restrictionDetail, null);

    const otherId = randomUUID();
    await db.run(
      `INSERT INTO exception_case (id, tenant_id, school_id, exception_type, severity, state, reason, version)
       VALUES (?, ?, ?, 'late_parent', 'low', 'open', 'other school', 1)`,
      [otherId, IDS.tenant, IDS.schoolPine],
    );
    const missing = await inject('GET', `/v1/exceptions/${otherId}`, { actorId: IDS.userOakAdmin });
    assert.equal(missing.statusCode, 404, missing.body);
    assert.equal(missing.json().code, 'NOT_FOUND');
    assert.equal(JSON.stringify(missing.json()).includes(otherId), false);

    const stale = await inject('POST', `/v1/exceptions/${id}/resolve`, {
      actorId: EXCEPTION_OPERATOR,
      idem: randomUUID(),
      body: { expectedVersion: 9, resolution: 'disassociate_false_observation', reason: 'stale' },
    });
    assert.equal(stale.statusCode, 409, stale.body);
    assert.equal(stale.json().code, 'STALE_VERSION');
  });

  it('school_admin adds a role without wiping others; other roles cannot write memberships', async () => {
    const deniedActors = [IDS.userOakRcc, EXCEPTION_OPERATOR, IDS.userOakGuardianAvery, PICKUP_ONLY, IDS.userOakTeacher];
    for (const actorId of deniedActors) {
      const res = await inject('POST', '/v1/memberships', {
        actorId,
        idem: randomUUID(),
        body: { userId: DUAL_RCC, role: 'exception_operator', reason: 'no', expectedVersion: 1 },
      });
      assert.equal(res.statusCode, 403, `${actorId} ${res.body}`);
      assert.equal(res.json().code, 'ROLE_DENIED');
    }

    const missingVersion = await inject('POST', '/v1/memberships', {
      actorId: IDS.userOakAdmin,
      idem: randomUUID(),
      body: { userId: DUAL_RCC, role: 'exception_operator', reason: 'cover exceptions' },
    });
    assert.equal(missingVersion.statusCode, 409, missingVersion.body);
    assert.equal(missingVersion.json().code, 'VERSION_REQUIRED');

    const added = await inject('POST', '/v1/memberships', {
      actorId: IDS.userOakAdmin,
      idem: 'p2031b-add-role',
      body: { userId: DUAL_RCC, role: 'exception_operator', reason: 'cover exceptions', expectedVersion: 1 },
    });
    assert.equal(added.statusCode, 200, added.body);
    const body = added.json();
    assert.deepEqual(body.roles, ['rcc_operator', 'pickup_staff', 'exception_operator']);
    assert.deepEqual(body.membership.roles, body.roles);
    assert.equal(body.membership.version, 2);
    assert.equal(body.audit.action, 'assign_role');
    assert.equal(body.audit.entityType, 'membership');
    assert.equal(body.audit.entityId, DUAL_RCC);
    assert.equal(body.audit.beforeState, 'rcc_operator,pickup_staff');
    assert.equal(body.audit.afterState, 'rcc_operator,pickup_staff,exception_operator');
    assert.equal(body.audit.outcome, 'success');
    assert.equal(JSON.stringify(body).includes('bay'), false);

    const me = await inject('GET', '/v1/me', { actorId: DUAL_RCC });
    assert.deepEqual(me.json().memberships[0].roles, ['rcc_operator', 'pickup_staff', 'exception_operator']);

    const replay = await inject('POST', '/v1/memberships', {
      actorId: IDS.userOakAdmin,
      idem: 'p2031b-add-role',
      body: { userId: DUAL_RCC, role: 'exception_operator', reason: 'cover exceptions', expectedVersion: 1 },
    });
    assert.equal(replay.statusCode, 200, replay.body);
    assert.equal(replay.json().audit.auditId, body.audit.auditId);

    const conflict = await inject('POST', '/v1/memberships', {
      actorId: IDS.userOakAdmin,
      idem: 'p2031b-add-role',
      body: { userId: DUAL_RCC, role: 'classroom_staff', reason: 'different', expectedVersion: 2 },
    });
    assert.equal(conflict.statusCode, 409, conflict.body);
    assert.equal(conflict.json().code, 'IDEMPOTENCY_CONFLICT');

    const guardianRole = await inject('POST', '/v1/memberships', {
      actorId: IDS.userOakAdmin,
      idem: randomUUID(),
      body: { userId: DUAL_RCC, role: 'guardian', reason: 'no', expectedVersion: 2 },
    });
    assert.equal(guardianRole.statusCode, 422, guardianRole.body);
    assert.equal(guardianRole.json().code, 'ROLE_NOT_STAFF');

    const mismatch = await inject('POST', '/v1/memberships', {
      actorId: IDS.userOakAdmin,
      idem: randomUUID(),
      body: {
        userId: DUAL_RCC,
        schoolId: IDS.schoolPine,
        role: 'classroom_staff',
        reason: 'wrong school',
        expectedVersion: 2,
      },
    });
    assert.equal(mismatch.statusCode, 422, mismatch.body);
    assert.equal(mismatch.json().code, 'SCHOOL_MISMATCH');

    const ghost = await inject('POST', '/v1/memberships', {
      actorId: IDS.userOakAdmin,
      idem: randomUUID(),
      body: { userId: randomUUID(), role: 'pickup_staff', reason: 'new', expectedVersion: 1 },
    });
    assert.equal(ghost.statusCode, 404, ghost.body);

    const freshUser = randomUUID();
    await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`, [
      freshUser,
      'New Staff',
      'new-staff@synthetic.invalid',
    ]);
    const createdMembership = await inject('POST', '/v1/memberships', {
      actorId: IDS.userOakAdmin,
      idem: randomUUID(),
      body: { userId: freshUser, roles: ['classroom_staff', 'pickup_staff'], reason: 'hire' },
    });
    assert.equal(createdMembership.statusCode, 201, createdMembership.body);
    assert.equal(createdMembership.json().audit.beforeState, null);
    assert.equal(createdMembership.json().audit.afterState, 'classroom_staff,pickup_staff');
    assert.equal(createdMembership.json().membership.version, 1);

    const nonStaff = await inject('POST', '/v1/memberships', {
      actorId: IDS.userOakAdmin,
      idem: randomUUID(),
      body: { userId: IDS.userOakGuardianAvery, role: 'pickup_staff', reason: 'promote', expectedVersion: 1 },
    });
    assert.equal(nonStaff.statusCode, 409, nonStaff.body);
    assert.equal(nonStaff.json().code, 'MEMBERSHIP_NON_STAFF');
  });

  it('lists audits for staff only and rejects name queries', async () => {
    const denied = await inject('GET', '/v1/audit-events', { actorId: IDS.userOakGuardianAvery });
    assert.equal(denied.statusCode, 403, denied.body);
    const bad = await inject('GET', '/v1/audit-events?studentName=Jordan', { actorId: IDS.userOakAdmin });
    assert.equal(bad.statusCode, 400, bad.body);
    assert.equal(bad.json().code, 'AUDIT_QUERY_FORBIDDEN');
    const listed = await inject('GET', '/v1/audit-events?action=assign_role&entityType=membership', {
      actorId: IDS.userOakRcc,
    });
    assert.equal(listed.statusCode, 200, listed.body);
    const events = listed.json().auditEvents as Array<{ action: string; entityId: string; afterState: string | null }>;
    assert.ok(events.some((event) => event.entityId === DUAL_RCC && event.action === 'assign_role'));
    assert.equal(JSON.stringify(events).includes('bay'), false);
  });
});
