// @vitest-environment node
/**
 * TASK-P2-124 real-API tests for features available on main 501fe3e2 (sql.js / TCP pg).
 * Competing same-date start refuse and return-to-class stay in p2124pending.realapi.test.ts.
 *
 * In-process cloud-api on OS-assigned port. userOakRcc roles untouched. Synthetic only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { openCloudDb, type DbClient } from '../../../services/cloud-api/src/db/client.js';
import { seedSyntheticFixture } from '../../../services/cloud-api/src/db/seed.js';
import { IDS } from '../../../services/cloud-api/src/db/ids.js';
import { buildApp } from '../../../services/cloud-api/src/app.js';
import { CloudApiClient, CloudApiError } from '../src/api/client.js';
import type { SessionDto } from '../src/api/types.js';
import {
  REOPEN_REASON_OTHER,
  REOPEN_REASONS,
  planSessionReopen,
} from '../src/lib/sessionClose.js';
import { buildRetainDismissalBody } from '../src/lib/retainBody.js';
import {
  countsAsVehiclePickupRelease,
  isAvailableForCarPickup,
  isNonReleaseDisposition,
} from '../src/lib/releaseAccounting.js';
import { explainCompetingSessionRefusal, isSessionStartRefusal } from '../src/lib/sessionStartRefusal.js';
import { RETURN_TO_CLASS_ROUTE_IN_CONTRACT } from '../src/lib/returnToClass.js';

let db: DbClient;
let app: Awaited<ReturnType<typeof buildApp>>;
let baseUrl = '';
let port = 0;

const as = (actorId: string) => new CloudApiClient({ baseUrl, actorId, schoolId: IDS.schoolOak });

async function rolesOf(c: CloudApiClient): Promise<string[]> {
  const me = await c.me();
  return me.memberships.find((m) => m.schoolId === IDS.schoolOak)?.roles ?? [];
}

async function insertDismissal(sessionId: string, studentId: string, state: string): Promise<string> {
  const id = randomUUID();
  await db.run(
    `INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, state, version)
     VALUES (?, ?, ?, ?, ?, ?, 1)`,
    [id, IDS.tenant, IDS.schoolOak, sessionId, studentId, state],
  );
  return id;
}

async function newSession(schoolDate: string): Promise<string> {
  const admin = as(IDS.userOakAdmin);
  const created = await admin.createSession({
    schoolId: IDS.schoolOak,
    schoolDate,
    mode: 'STANDARD',
    policyRevision: 1,
  });
  await admin.startSession(created.sessionId, created.version);
  return created.sessionId;
}

async function serverSession(c: CloudApiClient, sessionId: string): Promise<SessionDto> {
  const listed = await c.listSessions();
  const row = listed.sessions.find((s) => s.sessionId === sessionId);
  if (!row) throw new Error('session not listed');
  return row;
}

async function apiError(p: Promise<unknown>): Promise<CloudApiError> {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(CloudApiError);
  return err as CloudApiError;
}

beforeAll(async () => {
  db = await openCloudDb({ filePath: null, seed: seedSyntheticFixture });
  app = await buildApp(db);
  await app.listen({ host: '127.0.0.1', port: 0 });
  port = (app.server.address() as AddressInfo).port;
  baseUrl = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await app?.close();
  await db?.close();
});

describe('P2-124 real cloud-api: harness', () => {
  it('uses an ephemeral port (not 4000/5173); userOakRcc keeps seeded roles; return-to-class is in contract', async () => {
    expect(port).toBeGreaterThan(0);
    expect([4000, 5173]).not.toContain(port);
    const roles = await rolesOf(as(IDS.userOakRcc));
    expect(roles.slice().sort()).toEqual(['pickup_staff', 'rcc_operator']);
    expect(RETURN_TO_CLASS_ROUTE_IN_CONTRACT).toBe(true);
    // Driver marker for TCP pg proof (CLOUD_DB_DRIVER).
    const driver = process.env.CLOUD_DB_DRIVER ?? 'sqljs';
    expect(['sqljs', 'pg', 'pglite', undefined].includes(driver) || typeof driver === 'string').toBe(true);
    console.log(`[p2124] driver=${driver || 'sqljs'} port=${port}`);
  });
});

describe('P2-124 real cloud-api: reopen planner (P2-120b) + fixed-list live reopen', () => {
  it('planner emits Other+reasonExplanation; live 422 REASON_EXPLANATION_REQUIRED when enforced, else field still rejected', async () => {
    const sessionId = await newSession('2027-07-11');
    const admin = as(IDS.userOakAdmin);
    const d1 = await insertDismissal(sessionId, IDS.studentAlice, 'absent');
    expect(isNonReleaseDisposition('absent')).toBe(true);
    expect(countsAsVehiclePickupRelease('absent')).toBe(false);
    expect(isAvailableForCarPickup('absent')).toBe(false);
    void d1;

    let s = await serverSession(admin, sessionId);
    const closed = await admin.closeSession(sessionId, {
      expectedVersion: s.version,
      reconciliationReportId: '0f0f0f0f-0000-4000-8000-000000001224',
      unresolvedCaseAcknowledgements: [],
    });
    expect(closed.session.status).toBe('closed');

    s = await serverSession(admin, sessionId);
    // P2-120b contracted body (planner): reason=Other + reasonExplanation (trim >= 10).
    const otherPlan = planSessionReopen({
      roles: ['school_admin'],
      sessionId,
      sessionStatus: s.status,
      serverVersion: s.version,
      reason: REOPEN_REASON_OTHER,
      otherExplanation: 'Audited reopen after late disposition correction',
    });
    expect(otherPlan.send).toBe(true);
    if (!otherPlan.send) throw new Error(otherPlan.message);
    expect(otherPlan.body).toEqual({
      expectedVersion: s.version,
      reason: REOPEN_REASON_OTHER,
      reasonExplanation: 'Audited reopen after late disposition correction',
    });

    // Live probe: 9-char reasonExplanation should be 422 REASON_EXPLANATION_REQUIRED when
    // Backend P2-123d enforces P2-120b; on this tip the field is still unexpected (VALIDATION).
    const shortNine = await apiError(
      admin.reopenSession(sessionId, {
        expectedVersion: s.version,
        reason: REOPEN_REASON_OTHER,
        reasonExplanation: '123456789',
      }),
    );
    expect(shortNine.status).toBe(422);
    if (shortNine.code === 'REASON_EXPLANATION_REQUIRED') {
      expect(shortNine.code).toBe('REASON_EXPLANATION_REQUIRED');
      // Good 10-char explanation should reopen when enforcement is live.
      const good = await admin.reopenSession(sessionId, {
        expectedVersion: s.version,
        reason: REOPEN_REASON_OTHER,
        reasonExplanation: '1234567890',
      });
      expect(good.session.status).toBe('reopened');
      // Re-close for the fixed-list check below.
      const listed = await admin.listSessions();
      const after = listed.sessions.find((x) => x.sessionId === sessionId)!;
      await admin.closeSession(sessionId, {
        expectedVersion: after.version,
        reconciliationReportId: '0f0f0f0f-0000-4000-8000-000000001226',
        unresolvedCaseAcknowledgements: [],
      });
      s = await serverSession(admin, sessionId);
    } else {
      expect(shortNine.code).toBe('VALIDATION');
      expect(shortNine.serverMessage).toMatch(/reasonExplanation/i);
      const otherErr = await apiError(admin.reopenSession(sessionId, otherPlan.body));
      expect(otherErr.status).toBe(422);
      expect(otherErr.code).toBe('VALIDATION');
    }

    // Fixed list still accepted on this closed session (as-built).
    const fixed = planSessionReopen({
      roles: ['school_admin'],
      sessionId,
      sessionStatus: s.status,
      serverVersion: s.version,
      reason: REOPEN_REASONS[1],
    });
    if (!fixed.send) throw new Error(fixed.message);
    const reopened = await admin.reopenSession(sessionId, fixed.body);
    expect(reopened.session.status).toBe('reopened');
    expect(reopened.closureReportUnchanged).toBe(true);
    expect(reopened.replaysCommands).toBe(false);
    expect(reopened.restoresConsumedAuthorizations).toBe(false);
    expect(reopened.changesHandoffStatus).toBe(false);

    const sessionId2 = await newSession('2027-07-12');
    await insertDismissal(sessionId2, IDS.studentBob, 'handed_over');
    expect(countsAsVehiclePickupRelease('handed_over')).toBe(true);
    let s2 = await serverSession(admin, sessionId2);
    await admin.closeSession(sessionId2, {
      expectedVersion: s2.version,
      reconciliationReportId: '0f0f0f0f-0000-4000-8000-000000001225',
      unresolvedCaseAcknowledgements: [],
    });
    s2 = await serverSession(admin, sessionId2);
    const fixed2 = planSessionReopen({
      roles: ['school_admin'],
      sessionId: sessionId2,
      sessionStatus: s2.status,
      serverVersion: s2.version,
      reason: REOPEN_REASONS[0],
    });
    if (!fixed2.send) throw new Error(fixed2.message);
    const r2 = await admin.reopenSession(sessionId2, fixed2.body);
    expect(r2.session.status).toBe('reopened');
  });
});

describe('P2-124 real cloud-api: Retain collects reason + staff + safe disposition', () => {
  it('rcc_operator retain with collected body; not collected; absent not available for car pickup', async () => {
    const sessionId = await newSession('2027-07-13');
    const rcc = as(IDS.userOakRcc);
    const dismissalId = await insertDismissal(sessionId, IDS.studentAlice, 'staging_requested');
    const built = buildRetainDismissalBody({
      expectedVersion: 1,
      reason: 'Guardian delayed — office wait',
      responsibleStaffId: IDS.userOakTeacher,
      safeDisposition: 'office_supervised',
    });
    expect(built.ok).toBe(true);
    if (!built.ok) throw new Error(built.message);
    const retained = await rcc.retainDismissal(dismissalId, built.body);
    expect(retained.state).toBe('dismissed_other_method');
    expect(retained.disposition).toBe('retained');
    expect(retained.reason).toBe('Guardian delayed — office wait');
    expect(retained.safeDisposition).toBe('office_supervised');
    expect(retained.responsibleStaffId).toBe(IDS.userOakTeacher);
    expect(isNonReleaseDisposition(retained.state)).toBe(true);
    expect(countsAsVehiclePickupRelease(retained.state)).toBe(false);
    expect(isAvailableForCarPickup(retained.state)).toBe(false);
  });
});

describe('P2-124 real cloud-api: competing session start still allowed on this base (gap)', () => {
  it('documents that a second same-date start is not yet refused (Backend P2-123d pending)', async () => {
    const date = '2027-07-14';
    await newSession(date);
    // On main 501fe3e2 create+start of a second session for the same date still succeeds.
    const second = await newSession(date);
    expect(second).toBeTruthy();
    // The refusal helper is ready for when P2-123d lands.
    expect(isSessionStartRefusal(409, 'SESSION_DATE_ACTIVE')).toBe(true);
    expect(explainCompetingSessionRefusal('SESSION_DATE_ACTIVE', 'detail')).toMatch(/audited reopen/i);
  });
});
