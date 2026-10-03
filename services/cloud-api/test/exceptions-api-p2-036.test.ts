/**
 * TASK-P2-036 — RG-016 coverage inside the existing exceptions contract.
 * Grants exception_operator through school_admin POST /v1/memberships
 * using GET /v1/me membership.version as expectedVersion.
 * Does not seed exception_operator onto Oak userOakRcc.
 * Synthetic only. No new permission model.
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

/** Separate synthetic staff identity. Not Oak userOakRcc. */
const SYNTH_OPERATOR = '33333333-3333-4333-8333-3333333333a6';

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

async function oakRccRoles(): Promise<string[]> {
  const res = await inject('GET', '/v1/me', { actorId: IDS.userOakRcc });
  assert.equal(res.statusCode, 200, res.body);
  return res.json().memberships[0].roles as string[];
}

before(async () => {
  db = await openCloudDb({ filePath: null, seed: seedSyntheticFixture });
  await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`, [
    SYNTH_OPERATOR,
    'Synthetic Exception Operator',
    'synth-exception-operator@synthetic.invalid',
  ]);
  app = await buildApp(db);
  await app.ready();
});

after(async () => {
  await app.close();
  await db.close();
});

describe('P2-036 RG-016 membership grant and resolve', () => {
  it('keeps Oak RCC as rcc_operator + pickup_staff with no exception_operator', async () => {
    assert.deepEqual(await oakRccRoles(), ['rcc_operator', 'pickup_staff']);
  });

  it('grants exception_operator with me.version, audits the assignment, and rejects stale or missing versions', async () => {
    const created = await inject('POST', '/v1/memberships', {
      actorId: IDS.userOakAdmin,
      idem: randomUUID(),
      body: {
        userId: SYNTH_OPERATOR,
        roles: ['pickup_staff'],
        reason: 'synthetic staff before exception cover',
      },
    });
    assert.equal(created.statusCode, 201, created.body);
    const createdBody = created.json();
    assert.equal(createdBody.audit.outcome, 'success');
    assert.equal(createdBody.audit.action, 'assign_role');
    assert.equal(createdBody.audit.entityType, 'membership');
    assert.equal(createdBody.audit.entityId, SYNTH_OPERATOR);
    assert.equal(createdBody.audit.beforeState, null);
    assert.equal(createdBody.audit.afterState, 'pickup_staff');
    assert.ok(createdBody.audit.auditId);
    assert.equal(createdBody.membership.version, 1);

    const me = await inject('GET', '/v1/me', { actorId: SYNTH_OPERATOR });
    assert.equal(me.statusCode, 200, me.body);
    const version = me.json().memberships[0].version as number;
    assert.equal(version, 1);
    assert.deepEqual(me.json().memberships[0].roles, ['pickup_staff']);

    const missing = await inject('POST', '/v1/memberships', {
      actorId: IDS.userOakAdmin,
      idem: randomUUID(),
      body: { userId: SYNTH_OPERATOR, role: 'exception_operator', reason: 'missing version' },
    });
    assert.equal(missing.statusCode, 409, missing.body);
    assert.equal(missing.json().code, 'VERSION_REQUIRED');

    const stale = await inject('POST', '/v1/memberships', {
      actorId: IDS.userOakAdmin,
      idem: randomUUID(),
      body: {
        userId: SYNTH_OPERATOR,
        role: 'exception_operator',
        reason: 'stale version',
        expectedVersion: version + 9,
      },
    });
    assert.equal(stale.statusCode, 409, stale.body);
    assert.equal(stale.json().code, 'STALE_VERSION');

    const still = await inject('GET', '/v1/me', { actorId: SYNTH_OPERATOR });
    assert.equal(still.json().memberships[0].version, version);
    assert.deepEqual(still.json().memberships[0].roles, ['pickup_staff']);

    const rccAssign = await inject('POST', '/v1/memberships', {
      actorId: IDS.userOakRcc,
      idem: randomUUID(),
      body: {
        userId: SYNTH_OPERATOR,
        role: 'exception_operator',
        reason: 'rcc must not assign',
        expectedVersion: version,
      },
    });
    assert.equal(rccAssign.statusCode, 403, rccAssign.body);
    assert.equal(rccAssign.json().code, 'ROLE_DENIED');

    const granted = await inject('POST', '/v1/memberships', {
      actorId: IDS.userOakAdmin,
      idem: randomUUID(),
      body: {
        userId: SYNTH_OPERATOR,
        role: 'exception_operator',
        reason: 'cover exceptions without changing Oak RCC',
        expectedVersion: version,
      },
    });
    assert.equal(granted.statusCode, 200, granted.body);
    const grant = granted.json();
    assert.deepEqual(grant.roles, ['pickup_staff', 'exception_operator']);
    assert.equal(grant.membership.version, version + 1);
    assert.equal(grant.audit.outcome, 'success');
    assert.equal(grant.audit.action, 'assign_role');
    assert.equal(grant.audit.entityType, 'membership');
    assert.equal(grant.audit.entityId, SYNTH_OPERATOR);
    assert.equal(grant.audit.beforeState, 'pickup_staff');
    assert.equal(grant.audit.afterState, 'pickup_staff,exception_operator');
    assert.equal(JSON.stringify(grant).includes('bay'), false);

    const after = await inject('GET', '/v1/me', { actorId: SYNTH_OPERATOR });
    assert.equal(after.json().memberships[0].version, version + 1);
    assert.deepEqual(after.json().memberships[0].roles, ['pickup_staff', 'exception_operator']);
    assert.deepEqual(await oakRccRoles(), ['rcc_operator', 'pickup_staff']);
  });

  it('lets only the granted exception_operator resolve, hides other schools, and does not write signal or bay state', async () => {
    const beforeSignals = await signalCount();
    const beforeDismissal = await dismissalVersion();

    const created = await inject('POST', '/v1/exceptions', {
      actorId: IDS.userOakRcc,
      idem: randomUUID(),
      body: {
        sessionId: IDS.sessionOakEnhanced,
        type: 'mismatched_tag_plate',
        severity: 'high',
        reason: 'Synthetic tag and plate disagree.',
        studentId: IDS.studentJordan,
      },
    });
    assert.equal(created.statusCode, 201, created.body);
    const exceptionId = created.json().exceptionId as string;
    assert.equal(created.json().version, 1);
    assert.equal(JSON.stringify(created.json()).includes('bay'), false);

    for (const actorId of [IDS.userOakRcc, IDS.userOakAdmin]) {
      const denied = await inject('POST', `/v1/exceptions/${exceptionId}/resolve`, {
        actorId,
        idem: randomUUID(),
        body: {
          expectedVersion: 1,
          resolution: 'disassociate_false_observation',
          reason: 'not this role',
        },
      });
      assert.equal(denied.statusCode, 403, `${actorId} ${denied.body}`);
      assert.equal(denied.json().code, 'ROLE_DENIED');
    }

    const bay = await inject('POST', `/v1/exceptions/${exceptionId}/resolve`, {
      actorId: SYNTH_OPERATOR,
      idem: randomUUID(),
      body: {
        expectedVersion: 1,
        resolution: 'disassociate_false_observation',
        reason: 'no bay',
        bayId: 'bay-1',
      },
    });
    assert.equal(bay.statusCode, 400, bay.body);
    assert.equal(bay.json().code, 'BAY_FORBIDDEN');

    const signal = await inject('POST', `/v1/exceptions/${exceptionId}/resolve`, {
      actorId: SYNTH_OPERATOR,
      idem: randomUUID(),
      body: {
        expectedVersion: 1,
        resolution: 'disassociate_false_observation',
        reason: 'no signal',
        desiredMovement: 'authorize_exit',
      },
    });
    assert.equal(signal.statusCode, 422, signal.body);
    assert.equal(signal.json().code, 'SIGNAL_WRITE_FORBIDDEN');

    const stillOpen = await inject('GET', `/v1/exceptions/${exceptionId}`, { actorId: SYNTH_OPERATOR });
    assert.equal(stillOpen.statusCode, 200, stillOpen.body);
    assert.equal(stillOpen.json().status, 'open');
    assert.equal(stillOpen.json().version, 1);

    const resolved = await inject('POST', `/v1/exceptions/${exceptionId}/resolve`, {
      actorId: SYNTH_OPERATOR,
      idem: randomUUID(),
      body: {
        expectedVersion: 1,
        resolution: 'disassociate_false_observation',
        reason: 'false plate',
      },
    });
    assert.equal(resolved.statusCode, 200, resolved.body);
    const body = resolved.json();
    assert.equal(body.exception.status, 'resolved');
    assert.equal(body.audit.outcome, 'success');
    assert.equal(body.audit.action, 'exception_resolve');
    assert.equal(body.audit.entityType, 'exception_case');
    assert.equal(body.audit.entityId, exceptionId);
    assert.equal(body.audit.actorId, SYNTH_OPERATOR);
    assert.equal(body.audit.beforeState, 'open');
    assert.equal(body.audit.afterState, 'resolved');
    assert.ok(body.audit.auditId);
    assert.equal(JSON.stringify(body).includes('bay'), false);

    const events = await db.all<{ payload_json: string }>(
      `SELECT payload_json FROM outbox_event WHERE event_type = 'exception.resolved'`,
    );
    const payloads = events
      .map((row) => JSON.parse(String(row.payload_json)) as Record<string, unknown>)
      .filter((payload) => payload.exceptionId === exceptionId);
    assert.equal(payloads.length, 1);
    assert.equal(payloads[0]!.actorRole, 'exception_operator');
    assert.equal(payloads[0]!.writesSignalState, false);
    assert.equal(payloads[0]!.grantsGuardianAuthority, false);
    assert.equal('bayId' in payloads[0]!, false);

    assert.equal(await signalCount(), beforeSignals);
    assert.deepEqual(await dismissalVersion(), beforeDismissal);

    const otherId = randomUUID();
    await db.run(
      `INSERT INTO exception_case (id, tenant_id, school_id, exception_type, severity, state, reason, version)
       VALUES (?, ?, ?, 'late_parent', 'low', 'open', 'other school', 1)`,
      [otherId, IDS.tenant, IDS.schoolPine],
    );
    const missing = await inject('GET', `/v1/exceptions/${otherId}`, { actorId: SYNTH_OPERATOR });
    assert.equal(missing.statusCode, 404, missing.body);
    assert.equal(missing.json().code, 'NOT_FOUND');
    assert.equal(JSON.stringify(missing.json()).includes(otherId), false);

    const otherResolve = await inject('POST', `/v1/exceptions/${otherId}/resolve`, {
      actorId: SYNTH_OPERATOR,
      idem: randomUUID(),
      body: {
        expectedVersion: 1,
        resolution: 'disassociate_false_observation',
        reason: 'cross school',
      },
    });
    assert.equal(otherResolve.statusCode, 404, otherResolve.body);
    assert.equal(otherResolve.json().code, 'NOT_FOUND');
    assert.equal(JSON.stringify(otherResolve.json()).includes(otherId), false);

    assert.deepEqual(await oakRccRoles(), ['rcc_operator', 'pickup_staff']);
  });
});
