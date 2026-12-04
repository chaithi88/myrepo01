// @vitest-environment node
/**
 * TASK-P2-124 hard real-API assertions for Backend P2-123d (merged on 585d3e16):
 *  (A) 409 SESSION_DATE_ACTIVE on competing same-date start; plain-words UI path
 *  (B) POST /v1/dismissals/{id}/return-to-class success + handed_over / STALE_VERSION refusals
 *  (C) reopen Other + reasonExplanation (≥10 trim accepted; shorter → 422 REASON_EXPLANATION_REQUIRED)
 *
 * In-process cloud-api, OS-assigned port. userOakRcc roles untouched. No server edits.
 * Filename retained for continuity with the former pending-probe suite.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { openCloudDb } from '../../../services/cloud-api/src/db/client.js';
import { seedSyntheticFixture } from '../../../services/cloud-api/src/db/seed.js';
import { IDS } from '../../../services/cloud-api/src/db/ids.js';
import { buildApp } from '../../../services/cloud-api/src/app.js';
import { CloudApiClient, CloudApiError } from '../src/api/client.js';
import {
  COMPETING_SESSION_REOPEN_POINTER,
  explainCompetingSessionRefusal,
  isSessionStartRefusal,
} from '../src/lib/sessionStartRefusal.js';
import {
  RETURN_TO_CLASS_ROUTE_IN_CONTRACT,
  planReturnToClass,
} from '../src/lib/returnToClass.js';
import {
  REOPEN_REASON_OTHER,
  REOPEN_REASONS,
  planSessionReopen,
} from '../src/lib/sessionClose.js';
import { unusedSchoolDate } from './unusedSchoolDate.js';
import { replaceDismissalRow, settleProvisionedRoster } from './rosterSetup.js';

const db = await openCloudDb({ filePath: null, seed: seedSyntheticFixture });
const app = await buildApp(db);
await app.listen({ host: '127.0.0.1', port: 0 });
const port = (app.server.address() as AddressInfo).port;
if (port === 4000 || port === 5173) throw new Error(`refusing reserved port ${port}`);
const baseUrl = `http://127.0.0.1:${port}`;
const as = (actorId: string, schoolId: string = IDS.schoolOak) =>
  new CloudApiClient({ baseUrl, actorId, schoolId });

afterAll(async () => {
  await app.close();
  await db.close();
});

async function createAndStart(schoolDate: string): Promise<string> {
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

async function insertDismissal(
  sessionId: string,
  studentId: string,
  state: string,
  extras?: { releaseCommitId?: string; version?: number },
): Promise<string> {
  await replaceDismissalRow(db, sessionId, studentId);
  const id = randomUUID();
  await db.run(
    `INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, state, version)
     VALUES (?, ?, ?, ?, ?, ?, 1)`,
    [id, IDS.tenant, IDS.schoolOak, sessionId, studentId, state],
  );
  if (extras) {
    if (extras.releaseCommitId != null && extras.version != null) {
      await db.run(
        `UPDATE student_dismissal SET release_commit_id = ?, version = ? WHERE id = ?`,
        [extras.releaseCommitId, extras.version, id],
      );
    } else if (extras.releaseCommitId != null) {
      await db.run(`UPDATE student_dismissal SET release_commit_id = ? WHERE id = ?`, [
        extras.releaseCommitId,
        id,
      ]);
    } else if (extras.version != null) {
      await db.run(`UPDATE student_dismissal SET version = ? WHERE id = ?`, [extras.version, id]);
    }
  }
  return id;
}

async function apiError(p: Promise<unknown>): Promise<CloudApiError> {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(CloudApiError);
  return err as CloudApiError;
}

describe('P2-124 harness', () => {
  it('ephemeral port; userOakRcc roles unchanged; return-to-class contracted', async () => {
    expect(port).toBeGreaterThan(0);
    expect([4000, 5173]).not.toContain(port);
    const me = await as(IDS.userOakRcc).me();
    const membership = me.memberships.find((m) => m.schoolId === IDS.schoolOak);
    expect(membership!.roles.slice().sort()).toEqual(['pickup_staff', 'rcc_operator']);
    expect(RETURN_TO_CLASS_ROUTE_IN_CONTRACT).toBe(true);
    expect(isSessionStartRefusal(409, 'SESSION_DATE_ACTIVE')).toBe(true);
    console.log(`[p2124pending] hard assertions port=${port} driver=${process.env.CLOUD_DB_DRIVER ?? 'sqljs'}`);
  });
});

describe('P2-124 (A) SESSION_DATE_ACTIVE', () => {
  it('second start on the same school date is 409 SESSION_DATE_ACTIVE; plain-words UI path points to audited reopen', async () => {
    const date = unusedSchoolDate();
    await createAndStart(date);
    const err = await apiError(createAndStart(date));
    expect(err.status).toBe(409);
    expect(err.code).toBe('SESSION_DATE_ACTIVE');
    expect(isSessionStartRefusal(err.status, err.code)).toBe(true);
    const text = explainCompetingSessionRefusal(err.code, err.serverMessage);
    expect(text.startsWith('SESSION_DATE_ACTIVE:')).toBe(true);
    expect(text).toMatch(/An active session already exists for this school date/);
    expect(text).toContain(COMPETING_SESSION_REOPEN_POINTER);
  });
});

describe('P2-124 (B) return-to-class', () => {
  it('pickup_staff returns release_authorized student; release permission invalidated', async () => {
    expect(RETURN_TO_CLASS_ROUTE_IN_CONTRACT).toBe(true);
    const sid = await createAndStart(unusedSchoolDate());
    const did = await insertDismissal(sid, IDS.studentAlice, 'release_authorized', {
      releaseCommitId: 'aaaaaaaa-bbbb-4ccc-8ddd-000000000001',
      version: 2,
    });
    const plan = planReturnToClass({
      dismissal: { dismissalId: did, state: 'release_authorized', version: 2 },
      reason: 'False match — return to class',
      responsibleStaffId: IDS.userOakTeacher,
      roles: ['pickup_staff', 'rcc_operator'],
    });
    expect(plan.send).toBe(true);
    if (!plan.send) throw new Error(plan.message);
    expect(plan.body).toEqual({
      expectedVersion: 2,
      reason: 'False match — return to class',
      responsibleStaffId: IDS.userOakTeacher,
    });
    const res = await as(IDS.userOakRcc).returnToClass(did, plan.body);
    expect(res.releasePermissionInvalidated).toBe(true);
    expect(res.dismissalId).toBe(did);
    expect(res.state).toBe('expected');
    expect(res.reason).toBe('False match — return to class');
    expect(res.responsibleStaffId).toBe(IDS.userOakTeacher);
    const row = await db.get<{ state: string; release_commit_id: string | null; version: number }>(
      `SELECT state, release_commit_id, version FROM student_dismissal WHERE id = ?`,
      [did],
    );
    expect(row!.state).toBe('expected');
    expect(row!.release_commit_id).toBeNull();
    expect(Number(row!.version)).toBe(3);
  });

  it('handed_over student is refused with 409 HANDOFF_ALREADY_CONFIRMED; nothing written', async () => {
    const sid = await createAndStart(unusedSchoolDate());
    const did = await insertDismissal(sid, IDS.studentBob, 'handed_over', {
      releaseCommitId: 'aaaaaaaa-bbbb-4ccc-8ddd-000000000002',
      version: 1,
    });
    const plan = planReturnToClass({
      dismissal: { dismissalId: did, state: 'handed_over', version: 1 },
      reason: 'Should never send for handed over',
      responsibleStaffId: IDS.userOakTeacher,
      roles: ['pickup_staff'],
    });
    expect(plan.send).toBe(false);
    if (!plan.send) expect(plan.code).toBe('HANDED_OVER');
    const err = await apiError(
      as(IDS.userOakRcc).returnToClass(did, {
        expectedVersion: 1,
        reason: 'Should never send for handed over',
        responsibleStaffId: IDS.userOakTeacher,
      }),
    );
    expect(err.status).toBe(409);
    expect(err.code).toBe('HANDOFF_ALREADY_CONFIRMED');
    expect(err.serverMessage).toMatch(/Physical handoff already recorded/i);
    const row = await db.get<{ state: string; release_commit_id: string | null; version: number }>(
      `SELECT state, release_commit_id, version FROM student_dismissal WHERE id = ?`,
      [did],
    );
    expect(row!.state).toBe('handed_over');
    expect(row!.release_commit_id).toBe('aaaaaaaa-bbbb-4ccc-8ddd-000000000002');
    expect(Number(row!.version)).toBe(1);
  });

  it('mismatched expectedVersion is 409 VERSION_CONFLICT (feasible path); nothing written', async () => {
    // OpenAPI lists VERSION_CONFLICT and STALE_VERSION. A wrong client expectedVersion hits
    // domain VERSION_CONFLICT before the row-count STALE_VERSION race path (not forced here).
    const sid = await createAndStart(unusedSchoolDate());
    const did = await insertDismissal(sid, IDS.studentCarol, 'release_authorized', {
      releaseCommitId: 'aaaaaaaa-bbbb-4ccc-8ddd-000000000003',
      version: 4,
    });
    const err = await apiError(
      as(IDS.userOakRcc).returnToClass(did, {
        expectedVersion: 1,
        reason: 'Stale version probe',
        responsibleStaffId: IDS.userOakTeacher,
      }),
    );
    expect(err.status).toBe(409);
    expect(err.code).toBe('VERSION_CONFLICT');
    const row = await db.get<{ state: string; release_commit_id: string | null; version: number }>(
      `SELECT state, release_commit_id, version FROM student_dismissal WHERE id = ?`,
      [did],
    );
    expect(row!.state).toBe('release_authorized');
    expect(row!.release_commit_id).toBe('aaaaaaaa-bbbb-4ccc-8ddd-000000000003');
    expect(Number(row!.version)).toBe(4);
  });
});

describe('P2-124 (C) reopen Other / REASON_EXPLANATION_REQUIRED', () => {
  it('Other with trim>=10 reasonExplanation reopens; shorter is 422 REASON_EXPLANATION_REQUIRED', async () => {
    const admin = as(IDS.userOakAdmin);
    const sid = await createAndStart(unusedSchoolDate());
    await insertDismissal(sid, IDS.studentAlice, 'absent');
    // P2-131b R2 provisioning (setup only): settle the provisioned roster so this close is not stopped by DISPOSITION_INCOMPLETE.
    await settleProvisionedRoster(db, sid);
    let s = (await admin.listSessions()).sessions.find((x) => x.sessionId === sid)!;
    await admin.closeSession(sid, {
      expectedVersion: s.version,
      reconciliationReportId: '0f0f0f0f-0000-4000-8000-000000001298',
      unresolvedCaseAcknowledgements: [],
    });
    s = (await admin.listSessions()).sessions.find((x) => x.sessionId === sid)!;

    const blank = planSessionReopen({
      roles: ['school_admin'],
      sessionId: sid,
      sessionStatus: s.status,
      serverVersion: s.version,
      reason: REOPEN_REASON_OTHER,
      otherExplanation: '',
    });
    expect(blank.send).toBe(false);
    if (!blank.send) expect(blank.code).toBe('REASON_EXPLANATION_REQUIRED');

    const shortNine = await apiError(
      admin.reopenSession(sid, {
        expectedVersion: s.version,
        reason: REOPEN_REASON_OTHER,
        reasonExplanation: '123456789',
      }),
    );
    expect(shortNine.status).toBe(422);
    expect(shortNine.code).toBe('REASON_EXPLANATION_REQUIRED');

    const paddedShort = await apiError(
      admin.reopenSession(sid, {
        expectedVersion: s.version,
        reason: REOPEN_REASON_OTHER,
        reasonExplanation: '   123456789   ',
      }),
    );
    expect(paddedShort.status).toBe(422);
    expect(paddedShort.code).toBe('REASON_EXPLANATION_REQUIRED');

    const missing = await apiError(
      admin.reopenSession(sid, { expectedVersion: s.version, reason: REOPEN_REASON_OTHER }),
    );
    expect(missing.status).toBe(422);
    expect(missing.code).toBe('REASON_EXPLANATION_REQUIRED');

    const good = planSessionReopen({
      roles: ['school_admin'],
      sessionId: sid,
      sessionStatus: s.status,
      serverVersion: s.version,
      reason: REOPEN_REASON_OTHER,
      otherExplanation: '  Late bus wave needed audited reopen  ',
    });
    expect(good.send).toBe(true);
    if (!good.send) throw new Error(good.message);
    expect(good.body).toEqual({
      expectedVersion: s.version,
      reason: REOPEN_REASON_OTHER,
      reasonExplanation: 'Late bus wave needed audited reopen',
    });
    const reopened = await admin.reopenSession(sid, good.body);
    expect(reopened.session.status).toBe('reopened');
    expect(reopened.closureReportUnchanged).toBe(true);
    expect(reopened.replaysCommands).toBe(false);
    expect(REOPEN_REASONS.length).toBe(3);
  });
});
