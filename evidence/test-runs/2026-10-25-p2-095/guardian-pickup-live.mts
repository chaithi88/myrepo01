/**
 * P2-095(3) live check — throwaway in-process cloud-api (sql.js in-memory, synthetic seed; no port,
 * no demo DB). Guardian Enhanced pickup with no delegation (partyType guardian), then the Parent
 * view-model is computed from the real GET /v1/parent/today + GET /v1/delegations payloads.
 * Also: an Avery-created active same-day delegation for Jordan is left unused.
 * Run: cd services/cloud-api && npx tsx ../../evidence/test-runs/2026-10-25-p2-095/guardian-pickup-live.mts
 */
import { randomUUID } from 'node:crypto';
import { openCloudDb } from '../../../services/cloud-api/src/db/client.ts';
import { seedSyntheticFixture, SEED_SCHOOL_DATE } from '../../../services/cloud-api/src/db/seed.ts';
import { IDS } from '../../../services/cloud-api/src/db/ids.ts';
import { buildApp } from '../../../services/cloud-api/src/app.ts';
import { mintSyntheticToken } from '../../../services/cloud-api/src/auth/syntheticToken.ts';
import { mapParentTodayToSnapshot } from '../../../apps/parent-web/src/api/mapParentToday.ts';
import { resolveTodayContent } from '../../../apps/parent-web/src/lib/todayViewModel.ts';
import { delegationChip } from '../../../apps/parent-web/src/lib/delegationChips.ts';
import { delegationOutcomeNote, pickupParty } from '../../../apps/parent-web/src/lib/pickupOutcome.ts';

const db = await openCloudDb({ driver: 'sqljs', filePath: null, seed: seedSyntheticFixture });
const app = await buildApp(db);
await app.ready();
const hdr = (actor: string, idem = randomUUID()) => ({
  authorization: `Bearer ${mintSyntheticToken(actor)}`,
  'x-school-id': IDS.schoolOak,
  'content-type': 'application/json',
  'idempotency-key': idem,
});
const post = (url: string, actor: string, payload: object) => app.inject({ method: 'POST', url, headers: hdr(actor), payload });
const get = (url: string, actor: string) => app.inject({ method: 'GET', url, headers: hdr(actor) });
const isSqlite = db.driver === 'sqljs';

// Seeded synthetic guardian Avery (linked to Jordan, has school membership)
const g = IDS.userOakGuardianAvery;
// Unused same-day delegation created by this guardian (to prove it is NOT shown as used)
const del = randomUUID();
await db.run(
  `INSERT INTO delegation (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date, window_start, window_end, creator_user_id, authorization_revision, state, version)
   VALUES (?, ?, ?, ?, 'P2095 Delegate (synthetic)', '+15555550950', ?, ?, ?, ?, 1, 'active', 1)`,
  [del, IDS.tenant, IDS.schoolOak, IDS.studentJordan, SEED_SCHOOL_DATE, new Date(Date.now() - 3600e3).toISOString(), new Date(Date.now() + 86400e3).toISOString(), g],
);
// Fresh Enhanced visit + dismissal
const visit = randomUUID();
await db.run(`INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version) VALUES (?, ?, ?, ?, 'L1', NULL, NULL, 'queued', 1)`, [visit, IDS.tenant, IDS.schoolOak, IDS.sessionOakEnhanced]);
await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [visit, IDS.studentJordan]);
await db.run(`DELETE FROM student_dismissal WHERE session_id = ? AND student_id = ?`, [IDS.sessionOakEnhanced, IDS.studentJordan]);
const dis = randomUUID();
await db.run(`INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version) VALUES (?, ?, ?, ?, ?, ?, 'ready_for_pickup', 1)`, [dis, IDS.tenant, IDS.schoolOak, IDS.sessionOakEnhanced, IDS.studentJordan, visit]);

const steps: Record<string, unknown> = {};
const a = await post(`/v1/visits/${visit}/guardian-arrival`, IDS.userOakRcc, { studentId: IDS.studentJordan, guardianUserId: g });
steps.arrival = a.statusCode;
await db.run(`INSERT INTO driver_verification (id, visit_id, verifier_user_id, method, person_ref, authorization_revision) VALUES (?, ?, ?, 'staff_visual_id', 'driver-p2095', 1)`, [randomUUID(), visit, IDS.userOakVerifier]);
const r = await post(`/v1/visits/${visit}/students/${IDS.studentJordan}/reserve-release`, IDS.userOakRcc, { sessionId: IDS.sessionOakEnhanced, edgeEpoch: 1 });
steps.reserve = { status: r.statusCode, partyType: r.json().partyType, delegationId: r.json().delegationId };
const c = await post(`/v1/release-reservations/${r.json().reservationId}/commit-consumption`, IDS.userOakRcc, {});
steps.commit = { status: c.statusCode, partyType: c.json().partyType, delegationId: c.json().delegationId, delegationState: c.json().delegationState };

const views: Record<string, unknown> = {};
async function parentView(label: string) {
  const t = await get(`/v1/parent/today?schoolDate=${SEED_SCHOOL_DATE}`, g);
  const d = await get(`/v1/delegations?schoolDate=${SEED_SCHOOL_DATE}`, g);
  const today = t.json();
  const dels = d.json().delegations ?? [];
  const snap = mapParentTodayToSnapshot(today);
  const child = snap.children.find((x) => x.studentId === IDS.studentJordan)!;
  views[label] = {
    todayHttp: t.statusCode,
    delegationsHttp: d.statusCode,
    rawChild: today.children.find((x: { studentId: string }) => x.studentId === IDS.studentJordan),
    rawTodayHasPartyFields: /partyType|guardianUserId|releaseCommit/.test(JSON.stringify(today.children)),
    timezone: today.timezone,
    parent: {
      broadStatus: child.broadStatus,
      dismissalLabel: child.dismissalLabel,
      content: resolveTodayContent({ screenState: 'normal' as never, snapshot: snap }),
      party: pickupParty(child, dels, SEED_SCHOOL_DATE),
      delegations: dels.map((x: never) => ({
        state: (x as { state: string }).state,
        parentStatus: (x as { parentStatus?: string }).parentStatus,
        chip: delegationChip(x).label,
        note: delegationOutcomeNote(x, snap.children, SEED_SCHOOL_DATE),
      })),
    },
  };
}
await parentView('afterCommit');
const h = await post(`/v1/dismissals/${dis}/handoff`, IDS.userOakRcc, { expectedVersion: 1, visitId: visit });
steps.handoff = { status: h.statusCode, state: h.json().state };
await parentView('afterHandoff');
const p = await post(`/v1/dismissals/${dis}/confirm-physical-handoff`, IDS.userOakRcc, { expectedVersion: 2, releaseCommitId: c.json().releaseCommitId });
steps.confirm = { status: p.statusCode, state: p.json().state };
await parentView('afterConfirmPhysicalHandoff');
steps.delegationRowAfter = await db.get(`SELECT state, version, consumption_release_commit_id FROM delegation WHERE id = ?`, [del]);
console.log(JSON.stringify({ steps, views }, null, 2));
await app.close();
await db.close();
