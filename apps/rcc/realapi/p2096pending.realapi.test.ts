// @vitest-environment node
/**
 * TASK-P2-096 pending real-API tests against FROZEN contracts whose Backend work is not on this
 * branch's server yet. Each block is gated by a live capability probe, never skipped silently:
 *
 *  (A) GET /v1/me memberships[].timezone, contract frozen at 1dd6c52 (task/P2-097c-me-timezone).
 *      Backend task: P2-094b. Force with RCC_EXPECT_P2094B=1.
 *  (B) POST /v1/sessions/{id}/close 409 DISPOSITION_INCOMPLETE details (DispositionIncompleteError),
 *      contract frozen at 3e45faa (task/P2-097-architect-completion). Backend task: P2-094.
 *      Force with RCC_EXPECT_P2094=1.
 *
 * Without the feature and without the flag: the run prints a "PENDING ..." line and reports an
 * it.todo naming the Backend task (vitest counts it as todo, not passed). With the flag set the
 * real test runs and fails hard if the feature is missing.
 *
 * In-process cloud-api (buildApp + in-memory sql.js + synthetic seed) on 127.0.0.1 with an
 * OS-assigned port (never 4000 or 5173). userOakRcc keeps its seeded roles. Synthetic data only.
 * Test-local rows are inserted directly. No server code is changed.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { openCloudDb } from '../../../services/cloud-api/src/db/client.js';
import { seedSyntheticFixture } from '../../../services/cloud-api/src/db/seed.js';
import { IDS } from '../../../services/cloud-api/src/db/ids.js';
import { buildApp } from '../../../services/cloud-api/src/app.js';
import { CloudApiClient, CloudApiError } from '../src/api/client.js';
import { SessionClosePanel } from '../src/components/SessionClosePanel.js';
import { remainingStudentsFromError } from '../src/lib/remainingStudents.js';
import { canOpenSession, resolveSchoolDate, schoolTimezoneFromServer } from '../src/lib/schoolDate.js';
import { planSessionClose } from '../src/lib/sessionClose.js';
import { unusedSchoolDate } from './unusedSchoolDate.js';
import { replaceDismissalRow, settleProvisionedRoster } from './rosterSetup.js';

const RECON = '0f0f0f0f-0000-4000-8000-000000009701';
const NON_TERMINAL = ['expected', 'staging_requested', 'staging_acknowledged', 'ready_for_pickup', 'release_authorized'];

// ---- in-process server (top level so the probes run before tests are registered) ----
const db = await openCloudDb({ filePath: null, seed: seedSyntheticFixture });
const app = await buildApp(db);
await app.listen({ host: '127.0.0.1', port: 0 });
const port = (app.server.address() as AddressInfo).port;
if (port === 4000 || port === 5173) throw new Error(`refusing reserved port ${port}`);
const baseUrl = `http://127.0.0.1:${port}`;
const as = (actorId: string, schoolId: string = IDS.schoolOak) => new CloudApiClient({ baseUrl, actorId, schoolId });

afterAll(async () => {
  await app.close();
  await db.close();
});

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

async function insertStudent(id: string, schoolId: string, name: string) {
  await db.run(
    `INSERT INTO student (id, tenant_id, school_id, external_id, display_name, classroom_id) VALUES (?, ?, ?, ?, ?, ?)`,
    [id, IDS.tenant, schoolId, `SYN-P2096P-${id.slice(-4)}`, name, 'room-101'],
  );
}

async function insertDismissal(sessionId: string, schoolId: string, studentId: string, state: string): Promise<string> {
  await replaceDismissalRow(db, sessionId, studentId);
  const id = randomUUID();
  await db.run(
    `INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version)
     VALUES (?, ?, ?, ?, ?, NULL, ?, 1)`,
    [id, IDS.tenant, schoolId, sessionId, studentId, state],
  );
  return id;
}

async function attemptClose(sessionId: string): Promise<CloudApiError | null> {
  const admin = as(IDS.userOakAdmin);
  const s = (await admin.listSessions()).sessions.find((x) => x.sessionId === sessionId)!;
  const me = await admin.me();
  const roles = me.memberships.find((m) => m.schoolId === IDS.schoolOak)?.roles ?? [];
  const plan = planSessionClose({ roles, sessionId, sessionStatus: s.status, serverVersion: s.version, reconciliationReportId: RECON, unresolvedCaseIds: [], acknowledgements: [] });
  if (!plan.send) throw new Error(plan.message);
  return admin.closeSession(sessionId, plan.body).then(
    () => null,
    (e: unknown) => {
      if (e instanceof CloudApiError) return e;
      throw e;
    },
  );
}

// ---- capability probes (read-only for A; B uses its own throwaway session) ----
const probeMe = await as(IDS.userOakRcc).me();
const probeMembership = probeMe.memberships.find((m) => m.schoolId === IDS.schoolOak);
const HAS_P2094B = !!probeMembership && Object.prototype.hasOwnProperty.call(probeMembership, 'timezone');

const probeSession = await newSession();
await insertDismissal(probeSession, IDS.schoolOak, IDS.studentAlice, 'expected');
const probeErr = await attemptClose(probeSession);
const HAS_P2094 = probeErr?.code === 'DISPOSITION_INCOMPLETE' && probeErr.details !== undefined;

const FORCE_P2094B = process.env.RCC_EXPECT_P2094B === '1';
const FORCE_P2094 = process.env.RCC_EXPECT_P2094 === '1';
const RUN_A = HAS_P2094B || FORCE_P2094B;
const RUN_B = HAS_P2094 || FORCE_P2094;

const PENDING_A =
  'PENDING Backend P2-094b: GET /v1/me memberships[].timezone (contract 1dd6c52) not sent by this server; set RCC_EXPECT_P2094B=1 to force';
const PENDING_B =
  'PENDING Backend P2-094: 409 DISPOSITION_INCOMPLETE details (DispositionIncompleteError, contract 3e45faa) not sent by this server; set RCC_EXPECT_P2094=1 to force';
console.log(
  `[p2096pending] probe port=${port} P2-094b(me.timezone)=${HAS_P2094B ? 'present' : 'absent'}${FORCE_P2094B ? ' FORCED' : ''} ` +
    `P2-094(disposition details)=${HAS_P2094 ? 'present' : 'absent'}${FORCE_P2094 ? ' FORCED' : ''} ` +
    `(probe close: ${probeErr ? `${probeErr.status} ${probeErr.code}` : 'no error'})`,
);
if (!RUN_A) console.log(`[p2096pending] ${PENDING_A}`);
if (!RUN_B) console.log(`[p2096pending] ${PENDING_B}`);

if (!RUN_A) {
  describe('P2-096 pending (A) /me timezone', () => {
    it.todo(PENDING_A);
  });
}
if (!RUN_B) {
  describe('P2-096 pending (B) PRD-009.2 remaining students', () => {
    it.todo(PENDING_B);
  });
}

describe.runIf(RUN_A)('P2-096 (A) GET /v1/me memberships[].timezone (1dd6c52) — Backend P2-094b', () => {
  it('userOakRcc: membership for X-School-Id has a valid IANA timezone equal to the seeded school.timezone; RCC school date uses it and enables open session', async () => {
    const rcc = as(IDS.userOakRcc);
    expect(rcc.schoolId).toBe(IDS.schoolOak);
    const me = await rcc.me();
    const membership = me.memberships.find((m) => m.schoolId === rcc.schoolId);
    expect(membership, 'membership for X-School-Id').toBeDefined();
    expect(membership!.roles.slice().sort()).toEqual(['pickup_staff', 'rcc_operator']); // roles untouched
    const tz = membership!.timezone;
    expect(typeof tz, 'memberships[].timezone must be a string (P2-094b)').toBe('string');
    expect((tz as string).length).toBeGreaterThan(0);
    expect(() => new Intl.DateTimeFormat('en-US', { timeZone: tz as string })).not.toThrow();

    // Seeded value: school.timezone (database/schema.sql, NOT NULL IANA) for the selected school.
    const row = await db.get<{ timezone: string }>(`SELECT timezone FROM school WHERE id = ?`, [rcc.schoolId]);
    expect(row?.timezone).toBeTruthy();
    expect(tz).toBe(row!.timezone);

    // RCC helper fed the real response: date in that zone, open session enabled.
    const now = new Date('2026-10-26T04:30:00.000Z');
    const expectedDate = new Intl.DateTimeFormat('en-CA', { timeZone: tz as string, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
    const result = resolveSchoolDate(schoolTimezoneFromServer(me, rcc.schoolId), now);
    expect(result).toEqual({ ok: true, timeZone: tz, schoolDate: expectedDate });
    expect(canOpenSession({ offline: false, screenState: 'ready', schoolDate: result })).toBe(true);
  });
});

describe.runIf(RUN_B)('P2-096 (B) PRD-009.2 close 409 DISPOSITION_INCOMPLETE details (3e45faa) — Backend P2-094', () => {
  it('school_admin close with ≥2 non-terminal dismissals: closed details, complete sorted school-scoped list, RCC panel names everyone', async () => {
    const sessionId = await newSession();
    // P2-131b R2 provisioning (setup only): the seeded Jordan row is provisioned `expected`; settle it so the
    // non-terminal list is exactly the rows this test inserts. Rows inserted below replace provisioned ones.
    await settleProvisionedRoster(db, sessionId);
    // Test-local synthetic students chosen to exercise the order: case-insensitive name, then studentId.
    const S = {
      zed: '44444444-4444-4444-8444-000000009721', // 'Zed Synthetic'
      aaron: '44444444-4444-4444-8444-000000009722', // 'aaron Synthetic' (lowercase first)
      sameHi: '44444444-4444-4444-8444-000000009724', // 'Same Synthetic'
      sameLo: '44444444-4444-4444-8444-000000009723', // 'Same Synthetic'
      pine: '44444444-4444-4444-8444-000000009725', // other school, 'Aaa Other School'
    };
    await insertStudent(S.zed, IDS.schoolOak, 'Zed Synthetic');
    await insertStudent(S.aaron, IDS.schoolOak, 'aaron Synthetic');
    await insertStudent(S.sameHi, IDS.schoolOak, 'Same Synthetic');
    await insertStudent(S.sameLo, IDS.schoolOak, 'Same Synthetic');
    await insertStudent(S.pine, IDS.schoolPine, 'Aaa Other School');

    await insertDismissal(sessionId, IDS.schoolOak, S.zed, 'expected');
    await insertDismissal(sessionId, IDS.schoolOak, S.aaron, 'ready_for_pickup');
    await insertDismissal(sessionId, IDS.schoolOak, S.sameHi, 'staging_requested');
    await insertDismissal(sessionId, IDS.schoolOak, S.sameLo, 'release_authorized');
    await insertDismissal(sessionId, IDS.schoolOak, IDS.studentBob, 'staging_acknowledged');
    // Terminal rows: must not be listed.
    await insertDismissal(sessionId, IDS.schoolOak, IDS.studentAlice, 'absent');
    await insertDismissal(sessionId, IDS.schoolOak, IDS.studentRiley, 'dismissed_other_method');
    // Other-school rows: one on the same session id (scope must be by school), one in a Pine session.
    await insertDismissal(sessionId, IDS.schoolPine, S.pine, 'expected');
    await insertDismissal(sessionId, IDS.schoolPine, IDS.studentCarol, 'expected');

    const err = await attemptClose(sessionId);
    expect(err, 'close must be refused').not.toBeNull();
    expect([err!.status, err!.code]).toEqual([409, 'DISPOSITION_INCOMPLETE']);
    expect(err!.details, 'details (Backend P2-094)').toBeDefined();
    const details = err!.details as Record<string, unknown>;
    expect(Object.keys(details).sort()).toEqual(['remainingCount', 'remainingStudents']);
    const list = details.remainingStudents as Array<Record<string, unknown>>;
    expect(Array.isArray(list)).toBe(true);
    expect(details.remainingCount).toBe(list.length);
    expect(list.length).toBeGreaterThanOrEqual(2);

    for (const r of list) {
      expect(Object.keys(r).sort()).toEqual(['dismissalId', 'displayName', 'state', 'studentId']);
      expect(NON_TERMINAL).toContain(r.state);
    }

    // Complete and school-scoped: exactly this session's non-terminal Oak dismissals, from the DB.
    const truth = await db.all<{ dismissal_id: string; student_id: string; display_name: string; state: string }>(
      `SELECT d.id AS dismissal_id, d.student_id, s.display_name, d.state
       FROM student_dismissal d JOIN student s ON s.id = d.student_id
       WHERE d.session_id = ? AND d.school_id = ? AND d.tenant_id = ?`,
      [sessionId, IDS.schoolOak, IDS.tenant],
    );
    const expected = truth
      .filter((t) => NON_TERMINAL.includes(String(t.state)))
      .map((t) => ({ studentId: String(t.student_id), displayName: String(t.display_name), dismissalId: String(t.dismissal_id), state: String(t.state) }))
      .sort((a, b) => {
        const an = a.displayName.toLowerCase();
        const bn = b.displayName.toLowerCase();
        if (an !== bn) return an < bn ? -1 : 1;
        return a.studentId < b.studentId ? -1 : a.studentId > b.studentId ? 1 : 0;
      });
    expect(expected).toHaveLength(5);
    expect(list).toEqual(expected); // order: displayName case-insensitive, then studentId
    expect(list.map((r) => r.studentId)).toEqual([S.aaron, IDS.studentBob, S.sameLo, S.sameHi, S.zed]);
    const ids = list.map((r) => r.studentId);
    expect(ids).not.toContain(S.pine);
    expect(ids).not.toContain(IDS.studentCarol);
    expect(ids).not.toContain(IDS.studentAlice);
    expect(ids).not.toContain(IDS.studentRiley);

    // Generic message: no student names or ids (contract); the RCC never parses it anyway.
    for (const r of list) {
      expect(err!.message).not.toContain(String(r.displayName));
      expect(err!.message).not.toContain(String(r.studentId));
    }

    // RCC close panel (school_admin) renders every displayName from the real body.
    const remaining = remainingStudentsFromError(err!.code, err!.details);
    expect(remaining).not.toBeNull();
    const session = (await as(IDS.userOakAdmin).listSessions()).sessions.find((x) => x.sessionId === sessionId)!;
    const html = renderToStaticMarkup(
      createElement(SessionClosePanel, { roles: ['school_admin'], session, cases: [], remaining, result: null } as Parameters<typeof SessionClosePanel>[0]),
    );
    const rendered = [...html.matchAll(/<li data-testid="remaining-student" data-state="[^"]+">([^<:]*):/g)].map((m) => m[1]);
    expect(rendered).toEqual(list.map((r) => r.displayName));
    expect(html).toContain(`<p data-testid="remaining-count">${list.length} students still need a final disposition before close.</p>`);
    expect(html).not.toContain('Aaa Other School');
  });
});
