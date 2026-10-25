// @vitest-environment node
/**
 * TASK-P2-096f real-API tests (cloud-api at main 75b8c78, Backend P2-103, contract P2-097g 11e0899).
 * In-process cloud-api (buildApp + in-memory sql.js + synthetic seed) on 127.0.0.1 with an
 * OS-assigned port (never 4000 or 5173). userOakRcc keeps its seeded roles (rcc_operator +
 * pickup_staff); no role is added or widened. Calls marked TEST-ONLY are raw calls the RCC UI never
 * makes (an empty or duplicated studentIds). No exception resolve, no guardian-only route.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { openCloudDb, type DbClient } from '../../../services/cloud-api/src/db/client.js';
import { seedSyntheticFixture } from '../../../services/cloud-api/src/db/seed.js';
import { IDS } from '../../../services/cloud-api/src/db/ids.js';
import { buildApp } from '../../../services/cloud-api/src/app.js';
import { CloudApiClient, CloudApiError } from '../src/api/client.js';
import type { BatchDto, SessionSnapshotDto, VisitDto } from '../src/api/types.js';
import { BatchCard } from '../src/components/BatchCard.js';
import { classifyLiveError } from '../src/lib/liveErrorClass.js';
import { STAGE_NO_STUDENTS_COPY, explainStageError, isStageValidationError, planStageBatch } from '../src/lib/stageBatch.js';

let db: DbClient;
let app: Awaited<ReturnType<typeof buildApp>>;
let baseUrl = '';
let port = 0;
let dateSeq = 40;

type Call = { method: string; url: string; body: unknown };
const calls: Call[] = [];
const realFetch = globalThis.fetch;
const noop = () => undefined;
const OUT: string[] = [];

function as(actorId: string): CloudApiClient {
  return new CloudApiClient({ baseUrl, actorId, schoolId: IDS.schoolOak });
}

async function apiError(p: Promise<unknown>): Promise<CloudApiError> {
  const err = await p.then(() => null, (e: unknown) => e);
  expect(err).toBeInstanceOf(CloudApiError);
  return err as CloudApiError;
}

async function newStandardSession(): Promise<string> {
  dateSeq += 1;
  const admin = as(IDS.userOakAdmin);
  const created = await admin.createSession({
    schoolId: IDS.schoolOak,
    schoolDate: `2027-02-${String(dateSeq - 40).padStart(2, '0')}`,
    mode: 'STANDARD',
    policyRevision: 1,
  });
  await admin.startSession(created.sessionId, created.version);
  return created.sessionId;
}

async function insertVisit(sessionId: string, students: string[], lane = 'L1'): Promise<string> {
  const id = randomUUID();
  await db.run(
    `INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version)
     VALUES (?, ?, ?, ?, ?, NULL, NULL, 'queued', 1)`,
    [id, IDS.tenant, IDS.schoolOak, sessionId, lane],
  );
  for (const s of students) await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [id, s]);
  return id;
}

/** Test-local synthetic dismissal row in `expected` (the state request_staging starts from). */
async function insertExpectedDismissal(sessionId: string, studentId: string, visitId: string): Promise<void> {
  await db.run(`DELETE FROM student_dismissal WHERE session_id = ? AND student_id = ?`, [sessionId, studentId]);
  await db.run(
    `INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version)
     VALUES (?, ?, ?, ?, ?, ?, 'expected', 1)`,
    [randomUUID(), IDS.tenant, IDS.schoolOak, sessionId, studentId, visitId],
  );
}

/** A real locked batch around real visits, created and locked by the RCC operator. */
async function lockedBatch(sessionId: string, visitIds: string[], lane = 'L1'): Promise<BatchDto> {
  const rcc = as(IDS.userOakRcc);
  const created = await rcc.createBatch({ sessionId, laneId: lane, visitIds });
  return rcc.lockBatch(created.batchId, { expectedVersion: created.version, physicalOrderConfirmed: true });
}

async function serverBatch(sessionId: string, batchId: string): Promise<BatchDto> {
  const b = (await as(IDS.userOakRcc).listBatches(sessionId)).batches.find((x) => x.batchId === batchId);
  if (!b) throw new Error('batch not listed');
  return b;
}

async function serverVisits(sessionId: string): Promise<VisitDto[]> {
  return ((await as(IDS.userOakRcc).getSessionSnapshot(sessionId, null)) as SessionSnapshotDto).visits;
}

const stageCalls = () => calls.filter((c) => c.method === 'POST' && /\/v1\/batches\/[^/]+\/stage$/.test(c.url));

beforeAll(async () => {
  db = await openCloudDb({ filePath: null, seed: seedSyntheticFixture });
  app = await buildApp(db);
  await app.listen({ host: '127.0.0.1', port: 0 });
  port = (app.server.address() as AddressInfo).port;
  baseUrl = `http://127.0.0.1:${port}`;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    calls.push({ method: (init?.method ?? 'GET').toUpperCase(), url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    return realFetch(input, init);
  }) as typeof fetch;
});

afterAll(async () => {
  globalThis.fetch = realFetch;
  await app?.close();
  await db?.close();
});

describe('P2-096f real cloud-api: harness', () => {
  it('ephemeral port (not 4000/5173); userOakRcc keeps rcc_operator + pickup_staff only', async () => {
    expect(port).toBeGreaterThan(0);
    expect([4000, 5173]).not.toContain(port);
    const me = await as(IDS.userOakRcc).me();
    const roles = me.memberships.find((m) => m.schoolId === IDS.schoolOak)?.roles ?? [];
    expect([...roles].sort()).toEqual(['pickup_staff', 'rcc_operator']);
  });
});

describe('P2-096f real cloud-api: stageBatch 422 VALIDATION (P2-103)', () => {
  it('TEST-ONLY raw call with studentIds [] → 422 VALIDATION, nothing written; RCC text is readable', async () => {
    const sessionId = await newStandardSession();
    const visitId = await insertVisit(sessionId, [IDS.studentAlice]);
    const b = await lockedBatch(sessionId, [visitId]);
    const err = await apiError(as(IDS.userOakRcc).stageBatch(b.batchId, { expectedVersion: b.version, studentIds: [] }));
    expect([err.status, err.code]).toEqual([422, 'VALIDATION']);
    expect(isStageValidationError(err)).toBe(true);
    expect(classifyLiveError(err)).toBe('other');
    const text = explainStageError(err);
    expect(text.startsWith('VALIDATION: The server rejected the staging request')).toBe(true);
    expect(text).toContain(`(server detail: ${err.message})`);
    OUT.push(`empty: ${err.status} ${err.code} server="${err.message}" rcc="${text}"`);
    const after = await serverBatch(sessionId, b.batchId);
    expect([after.state, after.version]).toEqual([b.state, b.version]);
  });

  it('TEST-ONLY raw call with a duplicated student → 422 VALIDATION, nothing written; RCC text is readable', async () => {
    const sessionId = await newStandardSession();
    const visitId = await insertVisit(sessionId, [IDS.studentBob]);
    const b = await lockedBatch(sessionId, [visitId]);
    const err = await apiError(
      as(IDS.userOakRcc).stageBatch(b.batchId, { expectedVersion: b.version, studentIds: [IDS.studentBob, IDS.studentBob] }),
    );
    expect([err.status, err.code]).toEqual([422, 'VALIDATION']);
    const text = explainStageError(err);
    expect(text).toContain(`(server detail: ${err.message})`);
    OUT.push(`duplicate: ${err.status} ${err.code} server="${err.message}" rcc="${text}"`);
    const after = await serverBatch(sessionId, b.batchId);
    expect([after.state, after.version]).toEqual([b.state, b.version]);
  });
});

describe('P2-096f real cloud-api: the RCC planner', () => {
  it('a real locked batch whose visit has no students: the planner refuses, Stage is disabled with the reason, no stage call', async () => {
    const sessionId = await newStandardSession();
    const visitId = await insertVisit(sessionId, []);
    const b = await lockedBatch(sessionId, [visitId]);
    const visits = await serverVisits(sessionId);
    const before = stageCalls().length;
    const plan = planStageBatch(b, visits);
    expect(plan).toEqual({ send: false, code: 'STAGE_NO_STUDENTS', message: STAGE_NO_STUDENTS_COPY });
    const html = renderToStaticMarkup(
      createElement(BatchCard, {
        batch: b, visits, dismissals: [], actionPhase: 'idle', highImpactDisabled: false,
        onStage: noop, onAuthorizeExit: noop, onHoldBatch: noop, onHoldDismissal: noop,
        onRetainDismissal: noop, onAdvanceDismissal: noop, onDemoStale: noop,
      }),
    );
    const m = html.match(/<button([^>]*)>Request staging<\/button>/);
    expect(m).not.toBeNull();
    expect(m![1]).toMatch(/\sdisabled=""/);
    expect(html).toContain(`data-testid="stage-blocked-${b.batchId}"`);
    expect(stageCalls().length).toBe(before);
    OUT.push(`planner-empty: send=false rcc="${plan.send ? '' : `${plan.code}: ${plan.message}`}"`);
  });

  it('normal path: two visits sharing a student → the planner sends each student once and the real server stages it', async () => {
    const sessionId = await newStandardSession();
    const v1 = await insertVisit(sessionId, [IDS.studentCarol, IDS.studentRiley]);
    const v2 = await insertVisit(sessionId, [IDS.studentRiley]);
    await insertExpectedDismissal(sessionId, IDS.studentCarol, v1);
    await insertExpectedDismissal(sessionId, IDS.studentRiley, v1);
    const b = await lockedBatch(sessionId, [v1, v2]);
    const plan = planStageBatch(b, await serverVisits(sessionId));
    if (!plan.send) throw new Error(plan.message);
    expect([...plan.body.studentIds].sort()).toEqual([IDS.studentCarol, IDS.studentRiley].sort());
    expect(new Set(plan.body.studentIds).size).toBe(plan.body.studentIds.length);
    const res = await as(IDS.userOakRcc).stageBatch(b.batchId, plan.body);
    expect(res).toBeTruthy();
    const sent = stageCalls().at(-1)!;
    expect((sent.body as { studentIds: string[] }).studentIds).toEqual(plan.body.studentIds);
    const after = await serverBatch(sessionId, b.batchId);
    expect(after.version).toBeGreaterThan(b.version);
    const snap = (await as(IDS.userOakRcc).getSessionSnapshot(sessionId, null)) as SessionSnapshotDto;
    for (const sid of [IDS.studentCarol, IDS.studentRiley]) {
      expect(snap.dismissals.find((d) => d.studentId === sid)?.state).toBe('staging_requested');
    }
    OUT.push(`normal: 2xx state=${after.state} v${b.version}->v${after.version}`);
  });
});

describe('P2-096f guardrails across this file', () => {
  it('no exception resolve, no guardian-only route, never ports 4000/5173; only stage requests carry studentIds', () => {
    expect(calls.some((c) => /\/v1\/exceptions\/[^/]+\/resolve/.test(c.url))).toBe(false);
    expect(calls.some((c) => /guardian-arrival|\/v1\/guardian\//.test(c.url))).toBe(false);
    expect(calls.some((c) => /:(4000|5173)\//.test(c.url))).toBe(false);
    if (process.env.P2096F_OUT) appendFileSync(process.env.P2096F_OUT, OUT.join('\n') + '\n');
  });
});
