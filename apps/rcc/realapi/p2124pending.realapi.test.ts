// @vitest-environment node
/**
 * TASK-P2-124 pending real-API tests for Backend P2-123d against P2-120a contracts (ADR-013).
 * Capability probes, never silent skip (P2-096 pending pattern):
 *
 *  (A) 409 SESSION_DATE_ACTIVE on competing same-date startSession. Force: RCC_EXPECT_P2123D_SESSION=1
 *  (B) POST /v1/dismissals/{id}/return-to-class. Force: RCC_EXPECT_P2123D_RETURN=1
 *  (C) reopen Other with reasonExplanation / 422 REASON_EXPLANATION_REQUIRED. Force: RCC_EXPECT_P2123D_REOPEN=1
 *
 * In-process cloud-api, OS-assigned port. userOakRcc roles untouched. No server edits.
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

async function createAndStart(schoolDate: string) {
  const admin = as(IDS.userOakAdmin);
  const created = await admin.createSession({
    schoolId: IDS.schoolOak,
    schoolDate,
    mode: 'STANDARD',
    policyRevision: 1,
  });
  return admin.startSession(created.sessionId, created.version);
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

// ---- probes ----
const PROBE_DATE = '2027-11-07';
let HAS_SESSION = false;
let sessionCode: string | null = null;
try {
  await createAndStart(PROBE_DATE);
  try {
    await createAndStart(PROBE_DATE);
  } catch (err) {
    if (err instanceof CloudApiError && err.status === 409 && err.code === 'SESSION_DATE_ACTIVE') {
      HAS_SESSION = true;
      sessionCode = err.code;
    } else if (err instanceof CloudApiError) {
      sessionCode = err.code;
    } else throw err;
  }
} catch (err) {
  if (err instanceof CloudApiError) sessionCode = err.code;
}

let HAS_RETURN = false;
let returnProbe: string | null = null;
try {
  const sid = await createAndStart('2027-11-08');
  const did = await insertDismissal(sid, IDS.studentAlice, 'release_authorized');
  await db.run(`UPDATE student_dismissal SET release_commit_id = ? WHERE id = ?`, ['rc-probe', did]);
  const rcc = as(IDS.userOakRcc);
  try {
    await rcc.returnToClass(did, {
      expectedVersion: 1,
      reason: 'Probe return to class',
      responsibleStaffId: IDS.userOakTeacher,
    });
    HAS_RETURN = true;
    returnProbe = '200';
  } catch (err) {
    if (err instanceof CloudApiError) {
      returnProbe = `${err.status} ${err.code}`;
      // Implemented but precondition/version issues still count as "route present"
      if (err.status !== 404 && err.code !== 'NOT_FOUND') {
        HAS_RETURN = true;
      }
    } else throw err;
  }
} catch (err) {
  if (err instanceof CloudApiError) returnProbe = `${err.status} ${err.code}`;
}

let HAS_REOPEN_OTHER = false;
let reopenProbe: string | null = null;
try {
  const admin = as(IDS.userOakAdmin);
  const sid = await createAndStart('2027-11-09');
  await insertDismissal(sid, IDS.studentBob, 'absent');
  const listed = await admin.listSessions();
  const s = listed.sessions.find((x) => x.sessionId === sid)!;
  await admin.closeSession(sid, {
    expectedVersion: s.version,
    reconciliationReportId: '0f0f0f0f-0000-4000-8000-000000001299',
    unresolvedCaseAcknowledgements: [],
  });
  const s2 = (await admin.listSessions()).sessions.find((x) => x.sessionId === sid)!;
  // P2-120b: 9-char (or missing) reasonExplanation → 422 REASON_EXPLANATION_REQUIRED when Backend lands.
  try {
    await admin.reopenSession(sid, {
      expectedVersion: s2.version,
      reason: REOPEN_REASON_OTHER,
      reasonExplanation: '123456789',
    });
    reopenProbe = '200-with-9-char-explanation';
  } catch (err) {
    if (err instanceof CloudApiError) {
      reopenProbe = `${err.status} ${err.code}`;
      if (err.status === 422 && err.code === 'REASON_EXPLANATION_REQUIRED') {
        HAS_REOPEN_OTHER = true;
      }
    } else throw err;
  }
} catch (err) {
  if (err instanceof CloudApiError) reopenProbe = `${err.status} ${err.code}`;
}

const FORCE_SESSION = process.env.RCC_EXPECT_P2123D_SESSION === '1';
const FORCE_RETURN = process.env.RCC_EXPECT_P2123D_RETURN === '1';
const FORCE_REOPEN = process.env.RCC_EXPECT_P2123D_REOPEN === '1';
const RUN_A = HAS_SESSION || FORCE_SESSION;
const RUN_B = HAS_RETURN || FORCE_RETURN;
const RUN_C = HAS_REOPEN_OTHER || FORCE_REOPEN;

const PENDING_A =
  'PENDING Backend P2-123d: 409 SESSION_DATE_ACTIVE on competing same-date start not enforced; set RCC_EXPECT_P2123D_SESSION=1 to force';
const PENDING_B =
  'PENDING Backend P2-123d: POST /dismissals/{id}/return-to-class not implemented on this server; set RCC_EXPECT_P2123D_RETURN=1 to force';
const PENDING_C =
  'PENDING Backend P2-123d: reopen Other + reasonExplanation / 422 REASON_EXPLANATION_REQUIRED not enforced; set RCC_EXPECT_P2123D_REOPEN=1 to force';

console.log(
  `[p2124pending] probe port=${port} SESSION_DATE_ACTIVE=${HAS_SESSION ? 'present' : 'absent'}${FORCE_SESSION ? ' FORCED' : ''} code=${sessionCode ?? 'none'} ` +
    `return-to-class=${HAS_RETURN ? 'present' : 'absent'}${FORCE_RETURN ? ' FORCED' : ''} (${returnProbe ?? 'n/a'}) ` +
    `reopen-Other=${HAS_REOPEN_OTHER ? 'present' : 'absent'}${FORCE_REOPEN ? ' FORCED' : ''} (${reopenProbe ?? 'n/a'}) ` +
    `contract.returnToClass=${RETURN_TO_CLASS_ROUTE_IN_CONTRACT}`,
);
if (!RUN_A) console.log(`[p2124pending] ${PENDING_A}`);
if (!RUN_B) console.log(`[p2124pending] ${PENDING_B}`);
if (!RUN_C) console.log(`[p2124pending] ${PENDING_C}`);

if (!RUN_A) describe('P2-124 pending (A) SESSION_DATE_ACTIVE', () => { it.todo(PENDING_A); });
if (!RUN_B) describe('P2-124 pending (B) return-to-class', () => { it.todo(PENDING_B); });
if (!RUN_C) describe('P2-124 pending (C) reopen Other reasonExplanation', () => { it.todo(PENDING_C); });

describe.runIf(RUN_A)('P2-124 (A) SESSION_DATE_ACTIVE — Backend P2-123d', () => {
  it('second start on the same school date is 409 SESSION_DATE_ACTIVE; RCC points to audited reopen', async () => {
    const date = '2027-12-21';
    await createAndStart(date);
    let err: CloudApiError | null = null;
    try {
      await createAndStart(date);
    } catch (e) {
      if (e instanceof CloudApiError) err = e;
      else throw e;
    }
    expect(err).toBeTruthy();
    expect(err!.status).toBe(409);
    expect(err!.code).toBe('SESSION_DATE_ACTIVE');
    expect(isSessionStartRefusal(err!.status, err!.code)).toBe(true);
    const text = explainCompetingSessionRefusal(err!.code, err!.serverMessage);
    expect(text.startsWith('SESSION_DATE_ACTIVE:')).toBe(true);
    expect(text).toContain(COMPETING_SESSION_REOPEN_POINTER);
  });
});

describe.runIf(RUN_B)('P2-124 (B) return-to-class — Backend P2-123d', () => {
  it('rcc (pickup_staff) returns release_authorized student; release permission invalidated', async () => {
    expect(RETURN_TO_CLASS_ROUTE_IN_CONTRACT).toBe(true);
    const sid = await createAndStart('2027-12-22');
    const did = await insertDismissal(sid, IDS.studentAlice, 'release_authorized');
    await db.run(`UPDATE student_dismissal SET release_commit_id = ?, version = 2 WHERE id = ?`, [
      'rc-live',
      did,
    ]);
    const plan = planReturnToClass({
      dismissal: { dismissalId: did, state: 'release_authorized', version: 2 },
      reason: 'False match — return to class',
      responsibleStaffId: IDS.userOakTeacher,
      roles: ['pickup_staff', 'rcc_operator'],
    });
    expect(plan.send).toBe(true);
    if (!plan.send) throw new Error(plan.message);
    const res = await as(IDS.userOakRcc).returnToClass(did, plan.body);
    expect(res.releasePermissionInvalidated).toBe(true);
    expect(res.state).not.toBe('handed_over');
  });
});

describe.runIf(RUN_C)('P2-124 (C) reopen Other / REASON_EXPLANATION_REQUIRED — Backend P2-123d', () => {
  it('Other without explanation is 422 REASON_EXPLANATION_REQUIRED; with explanation reopens', async () => {
    const admin = as(IDS.userOakAdmin);
    const sid = await createAndStart('2027-12-23');
    await insertDismissal(sid, IDS.studentAlice, 'absent');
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
    // Server refuses missing and too-short (9 after trim) reasonExplanation
    try {
      await admin.reopenSession(sid, { expectedVersion: s.version, reason: REOPEN_REASON_OTHER });
      expect.fail('expected 422');
    } catch (e) {
      expect(e).toBeInstanceOf(CloudApiError);
      expect((e as CloudApiError).status).toBe(422);
      expect((e as CloudApiError).code).toBe('REASON_EXPLANATION_REQUIRED');
    }
    try {
      await admin.reopenSession(sid, {
        expectedVersion: s.version,
        reason: REOPEN_REASON_OTHER,
        reasonExplanation: '123456789',
      });
      expect.fail('expected 422 for 9-char reasonExplanation');
    } catch (e) {
      expect(e).toBeInstanceOf(CloudApiError);
      expect((e as CloudApiError).status).toBe(422);
      expect((e as CloudApiError).code).toBe('REASON_EXPLANATION_REQUIRED');
    }
    const good = planSessionReopen({
      roles: ['school_admin'],
      sessionId: sid,
      sessionStatus: s.status,
      serverVersion: s.version,
      reason: REOPEN_REASON_OTHER,
      otherExplanation: 'Late bus wave needed audited reopen',
    });
    expect(good.send).toBe(true);
    if (!good.send) throw new Error(good.message);
    const reopened = await admin.reopenSession(sid, good.body);
    expect(reopened.session.status).toBe('reopened');
    // Fixed list still works on a fresh closed session
    expect(REOPEN_REASONS.length).toBe(3);
  });
});

describe('P2-124 pending harness (always)', () => {
  it('userOakRcc roles unchanged; contract maps SESSION_DATE_ACTIVE and return-to-class path', async () => {
    const me = await as(IDS.userOakRcc).me();
    const membership = me.memberships.find((m) => m.schoolId === IDS.schoolOak);
    expect(membership!.roles.slice().sort()).toEqual(['pickup_staff', 'rcc_operator']);
    expect(RETURN_TO_CLASS_ROUTE_IN_CONTRACT).toBe(true);
    expect(isSessionStartRefusal(409, 'SESSION_DATE_ACTIVE')).toBe(true);
  });
});
