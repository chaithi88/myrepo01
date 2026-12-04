// @vitest-environment node
/**
 * TASK-P2-118r2 (F1, QA P2-108h P4) real-API tests, built on the P2-118r harness (cloud-api at main 98b0ff6b: P2-115b per-date release guard,
 * contract P2-097s). In-process cloud-api (buildApp + in-memory sql.js + synthetic seed) on
 * 127.0.0.1 with an OS-assigned port (never 4000 or 5173). Calls go through the RCC
 * CloudApiClient as userOakRcc (rcc_operator + pickup_staff, seeded; no role added).
 *
 * Sessions are created/started by the seeded school_admin. Visits and the starting dismissal rows
 * are inserted test-locally (synthetic), as in the other RCC real-API files. No guardian-only
 * route, no exception resolve, no reserve/commit route.
 *
 * P2-123d: a second same-date session is a closed fixture (one operational active/reopened slot).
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
import type { BatchDto, DismissalDto, SessionSnapshotDto } from '../src/api/types.js';
import { BatchCard } from '../src/components/BatchCard.js';
import { handoffOrBlock } from '../src/lib/handoffBlock.js';
import { classifyLiveError } from '../src/lib/liveErrorClass.js';
import { explainAlreadyConsumed } from '../src/lib/serverCodes.js';
import { unusedSchoolDate } from './unusedSchoolDate.js';

let db: DbClient;
let app: Awaited<ReturnType<typeof buildApp>>;
let baseUrl = '';
let port = 0;
type Call = { method: string; url: string };
const calls: Call[] = [];
const realFetch = globalThis.fetch;
const OUT: string[] = [];
const noop = () => undefined;

const as = (actorId: string) => new CloudApiClient({ baseUrl, actorId, schoolId: IDS.schoolOak });
const rcc = () => as(IDS.userOakRcc);

async function apiError(p: Promise<unknown>): Promise<CloudApiError> {
  const err = await p.then(() => null, (e: unknown) => e);
  expect(err).toBeInstanceOf(CloudApiError);
  return err as CloudApiError;
}

async function standardSession(schoolDate: string): Promise<string> {
  const admin = as(IDS.userOakAdmin);
  const created = await admin.createSession({ schoolId: IDS.schoolOak, schoolDate, mode: 'STANDARD', policyRevision: 1 });
  await admin.startSession(created.sessionId, created.version);
  return created.sessionId;
}

/** P2-123d: secondary same-date session as a closed fixture (one operational slot). Release guard still counts its rows. */
async function closedSessionFixture(schoolDate: string): Promise<string> {
  const id = randomUUID();
  await db.run(
    `INSERT INTO dismissal_session (id, tenant_id, school_id, school_date, mode, policy_revision, status, version)
     VALUES (?, ?, ?, ?, 'STANDARD', 1, 'closed', 1)`,
    [id, IDS.tenant, IDS.schoolOak, schoolDate],
  );
  return id;
}

async function insertVisit(sessionId: string, students: string[]): Promise<string> {
  const id = randomUUID();
  await db.run(
    `INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version)
     VALUES (?, ?, ?, ?, 'L1', NULL, NULL, 'queued', 1)`,
    [id, IDS.tenant, IDS.schoolOak, sessionId],
  );
  for (const s of students) await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [id, s]);
  return id;
}

async function insertDismissal(sessionId: string, studentId: string, visitId: string, state: string, releaseCommitId: string | null = null): Promise<string> {
  await db.run(`DELETE FROM student_dismissal WHERE session_id = ? AND student_id = ?`, [sessionId, studentId]);
  const id = randomUUID();
  await db.run(
    `INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version, release_commit_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`,
    [id, IDS.tenant, IDS.schoolOak, sessionId, studentId, visitId, state, releaseCommitId],
  );
  return id;
}

/** C1 (CHANDRA_DECISIONS_2026-11-07 item 2): Standard handoff needs a recorded eligible pickup party.
 * Test-local insert only (no guardian-arrival). Ensures an Oak relationship when the seed lacks one
 * (Alice/Bob/Carol), then records visit_party for Avery (or the seeded Avery→Jordan/Riley rows). */
async function recordEligibleGuardianParty(visitId: string, studentId: string): Promise<void> {
  const guardianId = IDS.userOakGuardianAvery;
  const hit = await db.get<{ id: string }>(
    `SELECT id FROM guardian_student_relationship WHERE school_id = ? AND guardian_user_id = ? AND student_id = ?`,
    [IDS.schoolOak, guardianId, studentId],
  );
  if (!hit) {
    await db.run(
      `INSERT INTO guardian_student_relationship (id, tenant_id, school_id, guardian_user_id, student_id, source, permissions_json, effective_from)
       VALUES (?, ?, ?, ?, ?, 'school_roster', ?, '2026-09-01T00:00:00.000Z')`,
      [randomUUID(), IDS.tenant, IDS.schoolOak, guardianId, studentId, JSON.stringify(['view_today', 'create_delegation'])],
    );
  }
  await db.run(
    `INSERT INTO visit_party (id, tenant_id, school_id, visit_id, student_id, guardian_user_id, delegation_id, actor_id, actor_role, source)
     VALUES (?, ?, ?, ?, ?, ?, NULL, ?, 'pickup_staff', 'checkpoint_confirm')`,
    [randomUUID(), IDS.tenant, IDS.schoolOak, visitId, studentId, guardianId, IDS.userOakRcc],
  );
}

async function serverDismissal(sessionId: string, dismissalId: string): Promise<DismissalDto> {
  const snap = (await rcc().getSessionSnapshot(sessionId, null)) as SessionSnapshotDto;
  const d = snap.dismissals.find((x) => x.dismissalId === dismissalId);
  if (!d) throw new Error('dismissal not in snapshot');
  return d;
}

/** Session A on `date`: a real RCC handoff + confirm-physical-handoff → handed_over. */
async function releasedInSessionA(date: string, studentId: string): Promise<{ sessionId: string; dismissalId: string }> {
  const sessionId = await standardSession(date);
  const visitId = await insertVisit(sessionId, [studentId]);
  const dismissalId = await insertDismissal(sessionId, studentId, visitId, 'ready_for_pickup');
  await recordEligibleGuardianParty(visitId, studentId);
  const d0 = await serverDismissal(sessionId, dismissalId);
  const d1 = await handoffOrBlock(rcc(), d0, visitId);
  expect(d1.state).toBe('release_authorized');
  expect(d1.releaseCommitId).toBeTruthy();
  const d2 = await rcc().confirmPhysicalHandoff(dismissalId, { expectedVersion: d1.version, releaseCommitId: d1.releaseCommitId! });
  expect(d2.state).toBe('handed_over');
  return { sessionId, dismissalId };
}

function renderRow(sessionId: string, d: DismissalDto, visitId: string, blockText: string) {
  const batch: BatchDto = { batchId: randomUUID(), sessionId, schoolId: IDS.schoolOak, laneId: 'L1', state: 'staging', version: 1, visitIds: [visitId] };
  const before = calls.length;
  const html = renderToStaticMarkup(
    createElement(BatchCard, {
      batch, visits: [], dismissals: [d], handoffBlocks: { [d.dismissalId]: blockText }, actionPhase: 'idle', highImpactDisabled: false,
      onStage: noop, onAuthorizeExit: noop, onHoldBatch: noop, onHoldDismissal: noop, onRetainDismissal: noop, onAdvanceDismissal: noop, onDemoStale: noop,
    }),
  );
  expect(calls.length).toBe(before);
  return html;
}

beforeAll(async () => {
  db = await openCloudDb({ filePath: null, seed: seedSyntheticFixture });
  app = await buildApp(db);
  await app.listen({ host: '127.0.0.1', port: 0 });
  port = (app.server.address() as AddressInfo).port;
  baseUrl = `http://127.0.0.1:${port}`;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    calls.push({ method: (init?.method ?? 'GET').toUpperCase(), url });
    return realFetch(input, init);
  }) as typeof fetch;
});

afterAll(async () => {
  globalThis.fetch = realFetch;
  await app?.close();
  await db?.close();
  if (process.env.P2118R2_OUT) appendFileSync(process.env.P2118R2_OUT, OUT.join('\n') + '\n');
});


const advanceButton = (html: string) => html.match(/<button[^>]*>Advance handoff \(sim\)<\/button>/)?.[0] ?? '';

describe('P2-118r2 F1 real cloud-api: Advance disabled on any ALREADY_CONSUMED row', () => {
  it('harness: ephemeral port, userOakRcc roles unchanged, driver recorded', async () => {
    expect([4000, 5173]).not.toContain(port);
    const me = await rcc().me();
    expect([...(me.memberships.find((m) => m.schoolId === IDS.schoolOak)?.roles ?? [])].sort()).toEqual(['pickup_staff', 'rcc_operator']);
    OUT.push(`p2118r2 driver=${db.driver} port=${port}`);
  });

  it('confirm-physical (release_authorized row): one POST → 409, nothing changes, Advance disabled with the reason; no further call', async () => {
    const date = unusedSchoolDate();
    await releasedInSessionA(date, IDS.studentRiley);
    const sessionB = await closedSessionFixture(date);
    const visitB = await insertVisit(sessionB, [IDS.studentRiley]);
    const commitB = randomUUID();
    // Legacy / pre-fix row (as QA P2-108h P4 and P2-118r): real routes refuse the handoff first.
    const dB = await insertDismissal(sessionB, IDS.studentRiley, visitB, 'release_authorized', commitB);
    const before = await serverDismissal(sessionB, dB);
    const n0 = calls.length;

    const err = await apiError(rcc().confirmPhysicalHandoff(dB, { expectedVersion: before.version, releaseCommitId: commitB }));
    expect([err.status, err.code]).toEqual([409, 'ALREADY_CONSUMED']);
    expect(classifyLiveError(err)).toBe('refusal');
    const text = explainAlreadyConsumed(err.serverMessage);
    const after = await serverDismissal(sessionB, dB);
    expect([after.state, after.version, after.releaseCommitId]).toEqual([before.state, before.version, before.releaseCommitId]);
    expect(calls.slice(n0).filter((c) => c.method === 'POST').map((c) => new URL(c.url).pathname)).toEqual([`/v1/dismissals/${dB}/confirm-physical-handoff`]);

    const html = renderRow(sessionB, after, visitB, text);
    expect(html).toContain(`data-testid="handoff-blocked-${dB}"`);
    const adv = advanceButton(html);
    expect(adv).toContain('disabled=""');
    expect(adv).toContain(`title="${text}"`);
    expect(calls.slice(n0).filter((c) => c.method === 'POST').length).toBe(1); // rendering sent nothing more
    OUT.push(`p2118r2 confirm row=release_authorized: ${err.status} ${err.code}; advance=${adv}`);
  });

  it('handoff (ready_for_pickup row): one POST → 409, Advance disabled with the reason', async () => {
    const date = unusedSchoolDate();
    await releasedInSessionA(date, IDS.studentJordan);
    const sessionB = await closedSessionFixture(date);
    const visitB = await insertVisit(sessionB, [IDS.studentJordan]);
    const dB = await insertDismissal(sessionB, IDS.studentJordan, visitB, 'ready_for_pickup');
    await recordEligibleGuardianParty(visitB, IDS.studentJordan); // C1: reach ALREADY_CONSUMED, not AUTHORIZATION_INVALID
    const before = await serverDismissal(sessionB, dB);
    const n0 = calls.length;
    const err = await apiError(handoffOrBlock(rcc(), before, visitB));
    expect([err.status, err.code]).toEqual([409, 'ALREADY_CONSUMED']);
    const text = explainAlreadyConsumed(err.serverMessage);
    const after = await serverDismissal(sessionB, dB);
    expect([after.state, after.version]).toEqual([before.state, before.version]);
    expect(calls.slice(n0).filter((c) => c.method === 'POST').length).toBe(1);
    const adv = advanceButton(renderRow(sessionB, after, visitB, text));
    expect(adv).toContain('disabled=""');
    expect(adv).toContain(`title="${text}"`);
    OUT.push(`p2118r2 handoff row=ready_for_pickup: ${err.status} ${err.code}; advance=${adv}`);
  });

  it('guardrails: no reserve/commit, no exception resolve, no guardian-only route, never ports 4000/5173', () => {
    expect(calls.some((c) => /reserve-release|commit-consumption/.test(c.url))).toBe(false);
    expect(calls.some((c) => /\/v1\/exceptions\/[^/]+\/resolve/.test(c.url))).toBe(false);
    expect(calls.some((c) => /guardian-arrival|\/v1\/guardian\//.test(c.url))).toBe(false);
    expect(calls.some((c) => /:(4000|5173)\//.test(c.url))).toBe(false);
  });
});
