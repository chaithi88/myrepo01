// @vitest-environment node
/**
 * TASK-P2-131r close-error precedence (P2-131a7 pin, main d07af09b): the real cloud-api refuses
 * POST /v1/sessions/{id}/close in the order DISPOSITION_INCOMPLETE, HELD_STAFF_REQUIRED,
 * RECONCILIATION_INCOMPLETE, then ACKNOWLEDGEMENT_INCOMPLETE (last). One session keeps an unowned
 * unresolved case throughout (so ACKNOWLEDGEMENT_INCOMPLETE would fire if nothing earlier did); each
 * step clears one earlier blocker. At each step the server code is asserted, and the RCC (the
 * SessionClosePanel planner fed from the live snapshot) must name the same earliest step and never
 * report ACKNOWLEDGEMENT_INCOMPLETE ahead of it. Hard assertions: this needs no pending route.
 *
 * In-process cloud-api, OS-assigned port (never 4000 / 5173 / 5432). Test rows are written directly
 * (setup only). Synthetic data. No server code is changed.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { openCloudDb } from '../../../services/cloud-api/src/db/client.js';
import { seedSyntheticFixture } from '../../../services/cloud-api/src/db/seed.js';
import { IDS } from '../../../services/cloud-api/src/db/ids.js';
import { buildApp } from '../../../services/cloud-api/src/app.js';
import { CloudApiClient, CloudApiError } from '../src/api/client.js';
import { planSessionClose } from '../src/lib/sessionClose.js';
import { CLOSE_PRECEDENCE, firstCloseBlocker, orderedCloseBlockers, summarizeReconciliation } from '../src/lib/reconciliation.js';
import { reconDetailsFromError } from '../src/lib/reconBlockers.js';
import { unusedSchoolDate } from './unusedSchoolDate.js';
import { settleProvisionedRoster } from './rosterSetup.js';

const db = await openCloudDb({ filePath: null, seed: seedSyntheticFixture });
const app = await buildApp(db);
await app.listen({ host: '127.0.0.1', port: 0 });
const port = (app.server.address() as AddressInfo).port;
if ([4000, 5173, 5432].includes(port)) throw new Error(`refusing reserved port ${port}`);
const baseUrl = `http://127.0.0.1:${port}`;
const as = (actorId: string) => new CloudApiClient({ baseUrl, actorId, schoolId: IDS.schoolOak });
const admin = as(IDS.userOakAdmin);
const RECON = '0f0f0f0f-0000-4000-8000-000000131a07';
const ADMIN_ROLES = ['school_admin'];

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

describe('P2-131r close error precedence (P2-131a7)', () => {
  it('contract order is the RCC order', () => {
    expect([...CLOSE_PRECEDENCE]).toEqual(['DISPOSITION_INCOMPLETE', 'HELD_STAFF_REQUIRED', 'RECONCILIATION_INCOMPLETE', 'ACKNOWLEDGEMENT_INCOMPLETE']);
  });

  it('server and RCC agree at every step: disposition, held staff, reconciliation, then acknowledgement last', async () => {
    const created = await admin.createSession({ schoolId: IDS.schoolOak, schoolDate: unusedSchoolDate(), mode: 'STANDARD', policyRevision: 1 });
    await admin.startSession(created.sessionId, created.version);
    const sid = created.sessionId;

    // Setup rows: a held row with no named staff, an open visit, and an unowned unresolved case.
    await settleProvisionedRoster(db, sid, [IDS.studentAlice]); // Alice stays `expected`; the rest are settled
    const aliceRow = await db.get<{ id: string }>(`SELECT id FROM student_dismissal WHERE session_id = ? AND student_id = ?`, [sid, IDS.studentAlice]);
    const bobRow = await db.get<{ id: string }>(`SELECT id FROM student_dismissal WHERE session_id = ? AND student_id = ?`, [sid, IDS.studentBob]);
    await db.run(`UPDATE student_dismissal SET state = 'held' WHERE id = ?`, [bobRow!.id]);
    const visitId = randomUUID();
    await db.run(
      `INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version)
       VALUES (?, ?, ?, ?, 'lane-1', ?, ?, 'queued', 1)`,
      [visitId, IDS.tenant, IDS.schoolOak, sid, IDS.vehicleOak, IDS.familyOak],
    );
    const caseId = randomUUID();
    const now = new Date().toISOString();
    await db.run(
      `INSERT INTO exception_case (
         id, tenant_id, school_id, session_id, exception_type, severity, owner_user_id, state, reason, version,
         prior_actions_json, allowed_resolutions_json, evidence_refs_json, secondary_reviewer_required,
         opened_at, created_at, actor_id, actor_role
       ) VALUES (?, ?, ?, ?, 'custody_restriction', 'high', NULL, 'open', 'Synthetic P2-131a7 case.', 1,
         '[]', '[]', '[]', 1, ?, ?, ?, 'exception_operator')`,
      [caseId, IDS.tenant, IDS.schoolOak, sid, now, now, IDS.userOakAdmin],
    );

    const step = async () => {
      const snap = await admin.getSessionSnapshot(sid);
      if (!snap) throw new Error('snapshot 304 without etag');
      const items = orderedCloseBlockers(summarizeReconciliation({ visits: snap.visits, batches: snap.batches, dismissals: snap.dismissals }), 1);
      const first = firstCloseBlocker(items);
      const earlier = first && first.code !== 'ACKNOWLEDGEMENT_INCOMPLETE' ? { code: first.code, words: `${first.count} item(s): ${first.words}` } : null;
      // The panel's planner with an incomplete acknowledgement form and the earliest loaded blocker.
      const plan = planSessionClose({
        roles: ADMIN_ROLES,
        sessionId: sid,
        sessionStatus: snap.session.status,
        serverVersion: snap.session.version,
        reconciliationReportId: RECON,
        unresolvedCaseIds: [caseId],
        acknowledgements: [],
        earlierBlocker: earlier,
      });
      // The server, asked directly (test-only), with no acknowledgements.
      const err = await apiError(
        admin.closeSession(sid, { expectedVersion: snap.session.version, reconciliationReportId: RECON, unresolvedCaseAcknowledgements: [] }),
      );
      return { plan, err, first };
    };

    // 1. Expected row + held-no-staff + open visit + unowned case: DISPOSITION_INCOMPLETE first.
    let r = await step();
    expect([r.err.status, r.err.code]).toEqual([409, 'DISPOSITION_INCOMPLETE']);
    expect(r.plan.send).toBe(false);
    expect(r.plan.code).toBe('DISPOSITION_INCOMPLETE');
    expect(r.plan.message).toMatch(/^DISPOSITION_INCOMPLETE: .*before ACKNOWLEDGEMENT_INCOMPLETE/);
    expect(r.first?.code).toBe('DISPOSITION_INCOMPLETE');

    // 2. Alice settled: HELD_STAFF_REQUIRED next (held row, no named staff).
    await db.run(`UPDATE student_dismissal SET state = 'absent' WHERE id = ?`, [aliceRow!.id]);
    r = await step();
    expect([r.err.status, r.err.code]).toEqual([409, 'HELD_STAFF_REQUIRED']);
    expect(r.plan.code).toBe('HELD_STAFF_REQUIRED');
    expect(r.first?.code).toBe('HELD_STAFF_REQUIRED');

    // 3. Held row settled: RECONCILIATION_INCOMPLETE next (open visit), details parse from the server body.
    await db.run(`UPDATE student_dismissal SET state = 'absent' WHERE id = ?`, [bobRow!.id]);
    r = await step();
    expect([r.err.status, r.err.code]).toEqual([409, 'RECONCILIATION_INCOMPLETE']);
    expect(r.plan.code).toBe('RECONCILIATION_INCOMPLETE');
    expect(r.first?.code).toBe('RECONCILIATION_INCOMPLETE');
    if (r.err.details !== undefined) {
      const d = reconDetailsFromError(r.err.code, r.err.details);
      expect(d).not.toBeNull();
      expect(d!.remainingVisits.map((v) => v.visitId)).toContain(visitId);
    }

    // 4. Visit cancelled: only now ACKNOWLEDGEMENT_INCOMPLETE, from the server and from the RCC form.
    await db.run(`UPDATE vehicle_visit SET state = 'cancelled' WHERE id = ?`, [visitId]);
    r = await step();
    expect([r.err.status, r.err.code]).toEqual([409, 'ACKNOWLEDGEMENT_INCOMPLETE']);
    expect(r.plan.send).toBe(false);
    expect(r.plan.code).toBe('ACKNOWLEDGEMENT_INCOMPLETE');
    expect(r.first?.code).toBe('ACKNOWLEDGEMENT_INCOMPLETE');
  });
});
