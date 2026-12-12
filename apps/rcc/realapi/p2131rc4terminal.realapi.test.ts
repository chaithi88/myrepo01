// @vitest-environment node
/**
 * TASK-P2-131r c4 follow-up (Backend c4 / Architect P2-131a8, main d9ec4c6e). The RCC calls
 * POST /v1/dismissals/{id}/handoff (authorizeHandoff) and POST /v1/dismissals/{id}/confirm-physical-handoff
 * (confirmPhysicalHandoff) from useLiveWorkspace.advanceDismissalToHandover. Under c4 both answer 409
 * INVALID_TRANSITION ("Visit is <state>") when the visit is terminal, in every mode. This file drives a
 * Standard visit to terminal and calls the routes through the RCC client, then asserts that the RCC
 * classifies the answer as a refusal in "CODE: plain words (server detail)".
 *
 * Capability probe: a terminal-visit refusal on handoff is 409 INVALID_TRANSITION with message
 * "Visit is cancelled"; a server without the c4 guard answers with another code. Without the feature and
 * without RCC_EXPECT_P2131C4=1 the block reports it.todo (PENDING), never a silent skip.
 *
 * Test setup writes rows directly on the throwaway DB (visit state, dismissal state); it is never an
 * oracle. In-process cloud-api on an OS-assigned port (never 4000 / 5173 / 5432). No guardian-only
 * route is called. Synthetic data only. No server code is changed.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { openCloudDb } from '../../../services/cloud-api/src/db/client.js';
import { seedSyntheticFixture } from '../../../services/cloud-api/src/db/seed.js';
import { IDS } from '../../../services/cloud-api/src/db/ids.js';
import { buildApp } from '../../../services/cloud-api/src/app.js';
import { CloudApiClient, CloudApiError } from '../src/api/client.js';
import type { DismissalDto } from '../src/api/types.js';
import { handoffOrBlock } from '../src/lib/handoffBlock.js';
import { classifyLiveError } from '../src/lib/liveErrorClass.js';
import { SERVER_CODE_COPY, explainServerCode } from '../src/lib/serverCodes.js';
import { unusedSchoolDate } from './unusedSchoolDate.js';
import { replaceDismissalRow, settleProvisionedRoster } from './rosterSetup.js';

const db = await openCloudDb({ filePath: null, seed: seedSyntheticFixture });
const app = await buildApp(db);
await app.listen({ host: '127.0.0.1', port: 0 });
const port = (app.server.address() as AddressInfo).port;
if ([4000, 5173, 5432].includes(port)) throw new Error(`refusing reserved port ${port}`);
const baseUrl = `http://127.0.0.1:${port}`;
const as = (actorId: string) => new CloudApiClient({ baseUrl, actorId, schoolId: IDS.schoolOak });
const rcc = as(IDS.userOakRcc);
const admin = as(IDS.userOakAdmin);
const J = IDS.studentJordan;

afterAll(async () => {
  await app.close();
  await db.close();
});

async function apiError(p: Promise<unknown>): Promise<CloudApiError> {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(CloudApiError);
  return err as CloudApiError;
}

async function startedSession(): Promise<string> {
  const created = await admin.createSession({ schoolId: IDS.schoolOak, schoolDate: unusedSchoolDate(), mode: 'STANDARD', policyRevision: 1 });
  await admin.startSession(created.sessionId, created.version);
  return created.sessionId;
}

async function insertVisit(sessionId: string, state: string, studentIds: string[]): Promise<string> {
  const id = randomUUID();
  await db.run(
    `INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version)
     VALUES (?, ?, ?, ?, 'lane-1', ?, ?, ?, 1)`,
    [id, IDS.tenant, IDS.schoolOak, sessionId, IDS.vehicleOak, IDS.familyOak, state],
  );
  for (const sid of studentIds) await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [id, sid]);
  return id;
}

/** Put one (session, student) row in an exact state (setup only). */
async function setDismissal(sessionId: string, studentId: string, state: string, visitId: string | null, releaseCommitId: string | null = null): Promise<string> {
  await replaceDismissalRow(db, sessionId, studentId);
  const id = randomUUID();
  await db.run(
    `INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version, release_commit_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`,
    [id, IDS.tenant, IDS.schoolOak, sessionId, studentId, visitId, state, releaseCommitId],
  );
  return id;
}

async function rowDb(id: string) {
  return db.get<{ state: string; version: number; visit_id: string | null }>(`SELECT state, version, visit_id FROM student_dismissal WHERE id = ?`, [id]);
}

async function writes(): Promise<string> {
  const q = async (t: string) => Number((await db.get<{ c: number }>(`SELECT COUNT(*) AS c FROM ${t}`))?.c ?? 0);
  return JSON.stringify([await q('audit_event'), await q('release_commit').catch(() => -1), await q('idempotency_record')]);
}

// ---- capability probe: cancelled visit, dismissal absent, handoff citing the cancelled visit ----
async function probe(): Promise<boolean> {
  const sid = await startedSession();
  await settleProvisionedRoster(db, sid, [J]);
  const v = await insertVisit(sid, 'cancelled', [J]);
  const d = await setDismissal(sid, J, 'absent', v);
  const err = await apiError(rcc.handoff(d, { expectedVersion: 1, visitId: v }));
  return err.status === 409 && err.code === 'INVALID_TRANSITION' && /^Visit is /.test(err.serverMessage ?? '');
}
const HAS_C4 = await probe();
const FORCE = process.env.RCC_EXPECT_P2131C4 === '1';
const RUN = HAS_C4 || FORCE;
const PENDING = 'PENDING Backend c4: terminal-visit 409 INVALID_TRANSITION on Standard handoff not served by this server; set RCC_EXPECT_P2131C4=1 to force';
console.log(`[p2131rc4terminal] probe port=${port} driver=${process.env.CLOUD_DB_DRIVER ?? 'sqljs'} c4TerminalGuard=${HAS_C4 ? 'present' : 'absent'}${FORCE ? ' FORCED' : ''}`);
if (!RUN) console.log(`[p2131rc4terminal] ${PENDING}`);

const COPY = SERVER_CODE_COPY.INVALID_TRANSITION!;
function assertRefusal(err: CloudApiError, state: string) {
  expect([err.status, err.code]).toEqual([409, 'INVALID_TRANSITION']);
  expect(err.serverMessage).toBe(`Visit is ${state}`);
  expect(classifyLiveError(err)).toBe('refusal');
  expect(err.retryable).toBe(false);
  expect(explainServerCode(err.code, err.serverMessage)).toBe(`INVALID_TRANSITION: ${COPY} (Visit is ${state})`);
}

describe('P2-131r c4 harness (always runs)', () => {
  it('ephemeral port; userOakRcc keeps rcc_operator + pickup_staff', async () => {
    expect([4000, 5173, 5432]).not.toContain(port);
    const me = await rcc.me();
    expect(me.memberships.find((m) => m.schoolId === IDS.schoolOak)!.roles.slice().sort()).toEqual(['pickup_staff', 'rcc_operator']);
  });
});

describe('P2-131r c4 — terminal visit refuses the RCC handoff routes with 409 INVALID_TRANSITION (hard)', () => {
  if (!RUN) {
    it.todo(PENDING);
    return;
  }

  it('handoff of a ready_for_pickup row bound to a terminal visit (cancelled, exited, pickup_resolved) is refused before NOT_ASSOCIATED, writes nothing, and is an RCC refusal', async () => {
    for (const state of ['cancelled', 'exited', 'pickup_resolved']) {
      const sid = await startedSession();
      await settleProvisionedRoster(db, sid, [J]);
      const v = await insertVisit(sid, state, [J]);
      const d = await setDismissal(sid, J, 'ready_for_pickup', v);
      const before = await writes();
      const rowBefore = await rowDb(d);
      const err = await apiError(handoffOrBlock(rcc, { dismissalId: d, version: 1 }, v));
      assertRefusal(err, state);
      expect(await writes()).toBe(before);
      expect(await rowDb(d)).toEqual(rowBefore);
    }
  });

  it('confirm-physical-handoff on a terminal visit (row release_authorized with a release commit) is refused, writes nothing, and is an RCC refusal', async () => {
    for (const state of ['cancelled', 'exited', 'pickup_resolved']) {
      const sid = await startedSession();
      await settleProvisionedRoster(db, sid, [J]);
      const v = await insertVisit(sid, state, [J]);
      const rc = randomUUID();
      const d = await setDismissal(sid, J, 'release_authorized', v, rc);
      const before = await writes();
      const rowBefore = await rowDb(d);
      const err = await apiError(rcc.confirmPhysicalHandoff(d, { expectedVersion: 1, releaseCommitId: rc }));
      assertRefusal(err, state);
      expect(await writes()).toBe(before);
      expect(await rowDb(d)).toEqual(rowBefore);
    }
  });
});
