// @vitest-environment node
/**
 * TASK-P2-070b real-API tests: close-session acknowledgement 500-character cap, against the
 * real cloud-api on main (Backend P2-065, 42c921b, enforces the cap in
 * sessionService.parseAcknowledgements with 422 VALIDATION; exactly 500 is accepted).
 *
 * In-process cloud-api (buildApp + in-memory sql.js + synthetic seed) listening on 127.0.0.1 with
 * an OS-assigned ephemeral port (never 4000 or 5173). The RCC CloudApiClient sends signed
 * synthetic Bearer tokens and X-School-Id.
 *
 * Where the RCC planner blocks a 501-character field (ACKNOWLEDGEMENT_TOO_LONG, nothing sent),
 * the server check is shown with a test-only raw call through CloudApiClient.request. The RCC
 * UI never sends that body. userOakRcc is never elevated. No guardian route is called.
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
  ACK_TEXT_MAX_LENGTH,
  ackTextLength,
  explainSessionError,
  planSessionClose,
  type SessionCloseAck,
} from '../src/lib/sessionClose.js';
import { unusedSchoolDate } from './unusedSchoolDate.js';
import { settleProvisionedRoster } from './rosterSetup.js';

const OP_CREATOR = '33333333-3333-4333-8333-333333337001'; // exception_operator (test-local)
const RECON = '0f0f0f0f-0000-4000-8000-000000007001';

let db: DbClient;
let app: Awaited<ReturnType<typeof buildApp>>;
let baseUrl = '';
let port = 0;

function as(actorId: string): CloudApiClient {
  return new CloudApiClient({ baseUrl, actorId, schoolId: IDS.schoolOak });
}

async function rolesOf(c: CloudApiClient): Promise<string[]> {
  const me = await c.me();
  return me.memberships.find((m) => m.schoolId === IDS.schoolOak)?.roles ?? [];
}

async function insertUser(id: string, name: string, roles: string[]) {
  await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`, [
    id,
    name,
    `${id.slice(-8)}@synthetic.invalid`,
  ]);
  await db.run(
    `INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`,
    [randomUUID(), IDS.tenant, IDS.schoolOak, id, JSON.stringify(roles)],
  );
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

async function reportCount(sessionId: string): Promise<number> {
  const row = await db.get<{ c: number }>(`SELECT COUNT(*) AS c FROM session_closure_report WHERE session_id = ?`, [
    sessionId,
  ]);
  return Number(row?.c ?? 0);
}

/** A started STANDARD session with one owned, unresolved case, so close needs one acknowledgement. */
async function sessionWithOpenCase(): Promise<{ sessionId: string; caseId: string }> {
  const schoolDate = unusedSchoolDate();
  const admin = as(IDS.userOakAdmin);
  const created = await admin.createSession({ schoolId: IDS.schoolOak, schoolDate, mode: 'STANDARD', policyRevision: 1 });
  await admin.startSession(created.sessionId, created.version);
  // P2-131b R2 provisioning (setup only): settle the provisioned roster so the closes under test is not stopped by DISPOSITION_INCOMPLETE.
  await settleProvisionedRoster(db, created.sessionId);
  const opened = await as(OP_CREATOR).createException({
    sessionId: created.sessionId,
    type: 'unknown_tag',
    severity: 'high',
    reason: 'Synthetic P2-070b case.',
  });
  // Owner set test-locally, as in the P2-044 / P2-042 tests.
  await db.run(`UPDATE exception_case SET owner_user_id = ?, state = 'in_progress' WHERE id = ?`, [OP_CREATOR, opened.exceptionId]);
  return { sessionId: created.sessionId, caseId: opened.exceptionId };
}

async function adminPlan(sessionId: string, ack: SessionCloseAck) {
  const admin = as(IDS.userOakAdmin);
  const s = await serverSession(admin, sessionId);
  return {
    s,
    plan: planSessionClose({
      roles: await rolesOf(admin),
      sessionId,
      sessionStatus: s.status,
      serverVersion: s.version,
      reconciliationReportId: RECON,
      unresolvedCaseIds: [ack.caseId],
      acknowledgements: [ack],
    }),
  };
}

const ascii = (n: number, prefix = 'Follow-up note ') => `${prefix}${'x'.repeat(n - prefix.length)}`;
const emoji = (n: number) => '\u{1F68C}'.repeat(n); // bus emoji, 1 code point, 2 UTF-16 units

beforeAll(async () => {
  db = await openCloudDb({ filePath: null, seed: seedSyntheticFixture });
  await insertUser(OP_CREATOR, 'P2-070b Operator', ['exception_operator']);
  app = await buildApp(db);
  await app.listen({ host: '127.0.0.1', port: 0 });
  port = (app.server.address() as AddressInfo).port;
  baseUrl = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await app?.close();
  await db?.close();
});

describe('P2-070b real cloud-api: harness', () => {
  it('uses an ephemeral port, not 4000 or 5173, and userOakRcc keeps its seeded roles', async () => {
    expect(port).toBeGreaterThan(0);
    expect([4000, 5173]).not.toContain(port);
    const roles = await rolesOf(as(IDS.userOakRcc));
    expect(roles).toContain('rcc_operator');
    expect(roles).not.toContain('school_admin');
    expect(roles).not.toContain('exception_operator');
    expect(ACK_TEXT_MAX_LENGTH).toBe(500);
  });
});

describe('P2-070b real cloud-api: POST /v1/sessions/{id}/close acknowledgement cap', () => {
  it('exactly 500 characters in both fields: the RCC plan sends and the server accepts and stores them untruncated', async () => {
    const { sessionId, caseId } = await sessionWithOpenCase();
    const reason = ascii(500, 'Remains open pending office review ');
    const next = ascii(500, 'Call family tomorrow morning ');
    expect(reason.length).toBe(500);
    expect(next.length).toBe(500);
    const { plan } = await adminPlan(sessionId, { caseId, reasonForRemainingOpen: reason, nextFollowUp: next });
    expect(plan.send).toBe(true);
    if (!plan.send) throw new Error(plan.message);
    expect(plan.body.unresolvedCaseAcknowledgements[0]).toEqual({ caseId, reasonForRemainingOpen: reason, nextFollowUp: next });

    const closed = await as(IDS.userOakAdmin).closeSession(sessionId, plan.body);
    expect(closed.session.status).toBe('closed');
    const ack = closed.closureReport.acknowledgements.find((a) => a.caseId === caseId)!;
    expect(ack.reasonForRemainingOpen).toBe(reason);
    expect(ack.nextFollowUp).toBe(next);
    expect(ack.resolvesCase).toBe(false);
    const stored = await db.get<{ report_json: string }>(`SELECT report_json FROM session_closure_report WHERE session_id = ?`, [
      sessionId,
    ]);
    const report = JSON.parse(String(stored?.report_json));
    expect(report.acknowledgements[0].reasonForRemainingOpen).toBe(reason);
    expect(report.acknowledgements[0].nextFollowUp).toBe(next);
    const stillOpen = await as(IDS.userOakAdmin).getException(caseId);
    expect(stillOpen.status).not.toBe('resolved');
  });

  it('exactly 500 emoji (code points, 1000 UTF-16 units) in both fields: planned, sent and accepted', async () => {
    const { sessionId, caseId } = await sessionWithOpenCase();
    const text = emoji(500);
    expect(text.length).toBe(1000);
    expect(ackTextLength(text)).toBe(500);
    const { plan } = await adminPlan(sessionId, { caseId, reasonForRemainingOpen: text, nextFollowUp: text });
    if (!plan.send) throw new Error(plan.message);
    const closed = await as(IDS.userOakAdmin).closeSession(sessionId, plan.body);
    expect(closed.session.status).toBe('closed');
    expect(closed.closureReport.acknowledgements[0]!.reasonForRemainingOpen).toBe(text);
    expect(closed.closureReport.acknowledgements[0]!.nextFollowUp).toBe(text);
  });

  for (const field of ['reasonForRemainingOpen', 'nextFollowUp'] as const) {
    for (const [label, tooLong] of [
      ['501 ASCII', ascii(501)],
      ['501 emoji', emoji(501)],
    ] as const) {
      it(`${field} at ${label}: the RCC blocks it (nothing sent); a test-only raw call gets 422 VALIDATION and nothing is written`, async () => {
        const { sessionId, caseId } = await sessionWithOpenCase();
        const ok = ascii(40, 'Office follows up ');
        const ack: SessionCloseAck = {
          caseId,
          reasonForRemainingOpen: field === 'reasonForRemainingOpen' ? tooLong : ok,
          nextFollowUp: field === 'nextFollowUp' ? tooLong : ok,
        };
        expect(ackTextLength(ack[field])).toBe(501);

        // UI planner: blocked locally, so the RCC sends nothing.
        const { s, plan } = await adminPlan(sessionId, ack);
        expect(plan.send).toBe(false);
        if (!plan.send) {
          expect(plan.code).toBe('ACKNOWLEDGEMENT_TOO_LONG');
          expect(plan.message).toContain('501 characters; the limit is 500');
        }

        // Test-only raw call with the body the UI refuses to send: the server is authoritative.
        const body = { expectedVersion: s.version, reconciliationReportId: RECON, unresolvedCaseAcknowledgements: [ack] };
        const err = await apiError(
          as(IDS.userOakAdmin).request('POST', `/v1/sessions/${encodeURIComponent(sessionId)}/close`, {
            body,
            idempotencyKey: `test-only-${randomUUID()}`,
          }),
        );
        expect(err.status).toBe(422);
        expect(err.code).toBe('VALIDATION');
        expect(err.message).toContain(field);
        expect(explainSessionError(err.code, err.message)).toMatch(/^VALIDATION: /);

        // Nothing written: session still open at the same version, no closure report.
        const after = await serverSession(as(IDS.userOakAdmin), sessionId);
        expect(after.status).not.toBe('closed');
        expect(after.version).toBe(s.version);
        expect(await reportCount(sessionId)).toBe(0);

        // Correcting the field to exactly 500 then closes through the normal RCC path.
        const fixed: SessionCloseAck = { ...ack, [field]: ascii(500) };
        const retry = await adminPlan(sessionId, fixed);
        if (!retry.plan.send) throw new Error(retry.plan.message);
        const closed = await as(IDS.userOakAdmin).closeSession(sessionId, retry.plan.body);
        expect(closed.session.status).toBe('closed');
        expect(closed.closureReport.acknowledgements[0]![field]).toBe(ascii(500));
      });
    }
  }
});
