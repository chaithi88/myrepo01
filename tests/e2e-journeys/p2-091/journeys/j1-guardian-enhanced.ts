/**
 * J1 — Guardian arrival -> Enhanced reserve/commit on the guardian (visit) route, NO delegation ->
 * staff verification + electronic handoff -> physical handoff -> consistent Parent/Teacher/RCC reads.
 * Oracles: ENHANCED_GUARDIAN_RESERVE_COMMIT_PROPOSAL.md (§2 arrival grants nothing, §5 reserve, §6 commit,
 * §7 races/replay, §8 audit), TASK-P2-088c (visit route, partyType guardian), OpenAPI authorizeHandoff
 * (P2-086a R-1 committed consumption) + confirmPhysicalHandoff, specs/03 (release_authorized -> handed_over
 * are distinct states), specs/08 + specs/09 (TeacherView / ParentView read the same dismissal truth).
 * P2-097b (OpenAPI authorizeHandoff, 909bdee): "Driver verification (Enhanced, both party types)" and
 * "Authorized-driver row (Enhanced, as built)" preconditions + their negative outcomes (J1.05, J1.07).
 */
import { ACT, IDS, OAK, activeAuthorizedDrivers, ensureAuthorizedDriver, setAuthorizedDriverStatus, findAll, get, handoff, parentChild, physical, post, rccDismissal, rccDismissalRow, teacherDismissal, verify, auditActions, visitRow } from '../lib/common.ts';
import { check, expectStatus, ISO_DT } from '../lib/runner.ts';
import type { JourneyModule } from './types.ts';

const S = IDS.sessionOakEnhanced, V = IDS.visitOakEnhanced, D = IDS.dismissalJordanEnhanced, ST = IDS.studentJordan;

export const J1: JourneyModule = {
  id: 'J1', title: 'Guardian Enhanced reserve/commit (no delegation) -> handoff -> consistent surfaces',
  steps: (ctx) => {
    const st: Record<string, any> = {};
    return [
      { id: 'J1.00', title: 'Precondition: Enhanced session, Jordan ready_for_pickup on the seeded visit; fixture: ACTIVE authorized_driver row for Jordan; NO driver verification on the visit (seed row removed)', oracle: 'specs/03 dismissal states; seed fixture; OpenAPI authorizeHandoff P2-097b "Authorized-driver row (Enhanced, as built)" (seed-only row)',
        fn: async (c) => { const d = await rccDismissalRow(S, D); st.d0 = d; check(d.state === 'ready_for_pickup', `state ${d.state}`);
          const s = c.note('session', await get(`/v1/sessions`, ACT.rcc)); check(s.status === 200, `GET /v1/sessions ${s.status}`);
          const ses = findAll(s.body, (o) => o.sessionId === S)[0]; check(ses?.mode === 'ENHANCED_SECURITY', `session mode ${ses?.mode}`);
          st.adId = await ensureAuthorizedDriver(ctx.db, ST, 'p2091-j1-authorized-driver');
          const n = await activeAuthorizedDrivers(ctx.db, ST); check(n >= 1, `active authorized_driver rows ${n}`);
          // The product seed records a driver verification on the seeded visit; J1 must start WITHOUT one so the
          // P2-097b "no driver verification" negative (J1.05) is meaningful and J1.06 records it through the API.
          const seeded = await ctx.db.all<{ id: string }>(`SELECT id FROM driver_verification WHERE visit_id = ?`, [V]);
          await ctx.db.run(`DELETE FROM driver_verification WHERE visit_id = ?`, [V]);
          const left = await ctx.db.all(`SELECT id FROM driver_verification WHERE visit_id = ?`, [V]);
          c.note('fixture', { status: 0, body: { authorizedDriverActive: n, removedSeedVerifications: seeded.length } } as any);
          check(left.length === 0, `driver_verification rows remain on visit: ${left.length}`); } },
      { id: 'J1.01', title: 'ARRIVAL: pickup_staff confirms guardian arrival -> 200 visitParty, grants no authority', oracle: 'Proposal §2; OpenAPI confirmGuardianArrival (grantsPickupAuthority/confirmsHandoff/marksCollected false)',
        fn: async (c) => { const r = c.note('arrival', await post(`/v1/visits/${V}/guardian-arrival`, ACT.pickup, { studentId: ST, guardianUserId: ACT.avery }, { label: 'guardian arrival' }));
          expectStatus(r, 200, undefined, 'guardian-arrival');
          const p = r.body.visitParty ?? r.body; st.arrival = p;
          check(p.guardianUserId === ACT.avery, 'visitParty.guardianUserId'); check(p.delegationId == null, 'no delegation on guardian party');
          check(r.body.grantsPickupAuthority === false || p.grantsPickupAuthority === false, 'grantsPickupAuthority must be false');
          const d = await rccDismissalRow(S, D); check(d.state === 'ready_for_pickup' && d.version === st.d0.version, 'arrival must not move the dismissal'); } },
      { id: 'J1.02', title: 'AUTHORIZATION: reserve on the visit route -> 200 partyType guardian, delegationId null, not committed', oracle: 'Proposal §5; TASK-P2-088c; OpenAPI reserveVisitRelease',
        fn: async (c) => { const r = c.note('reserve', await post(`/v1/visits/${V}/students/${ST}/reserve-release`, ACT.pickup, { sessionId: S, edgeEpoch: 1 }, { label: 'reserve (guardian)' }));
          expectStatus(r, 200, undefined, 'reserve-release');
          check(r.body.partyType === 'guardian', `partyType ${r.body.partyType}`); check(r.body.delegationId == null, 'delegationId must be null');
          check(r.body.releaseCommitId == null, 'reserve must not commit'); check(r.body.replay === false, 'replay false');
          check(typeof r.body.expiresAt === 'string' && ISO_DT.test(r.body.expiresAt), `expiresAt not ISO date-time: ${r.body.expiresAt}`);
          st.reservationId = r.body.reservationId; check(st.reservationId, 'reservationId'); } },
      { id: 'J1.03', title: 'COMMIT: commit-consumption -> 200 releaseCommitId, delegationState null, no delegation consumed', oracle: 'Proposal §6 (guardian commit consumes no delegation); OpenAPI commitReservation',
        fn: async (c) => { const before = await get(`/v1/delegations?studentId=${ST}`, ACT.avery);
          st.commitKey = `p2091-j1-commit-${Date.now()}`;
          const r = c.note('commit', await post(`/v1/release-reservations/${st.reservationId}/commit-consumption`, ACT.pickup, {}, { idem: st.commitKey, label: 'commit (guardian)' }));
          expectStatus(r, 200, undefined, 'commit-consumption');
          check(typeof r.body.releaseCommitId === 'string', 'releaseCommitId'); check(r.body.delegationState == null, `delegationState ${r.body.delegationState}`);
          check(r.body.replay === false, 'replay false'); st.releaseCommitId = r.body.releaseCommitId;
          const after = await get(`/v1/delegations?studentId=${ST}`, ACT.avery);
          const pick = (b: any) => JSON.stringify(findAll(b, (o) => typeof o.delegationId === 'string' && 'state' in o).map((o) => [o.delegationId, o.state]).sort());
          check(pick(before.body) === pick(after.body), 'delegation states changed by a guardian commit');
          const d = await rccDismissalRow(S, D); check(d.state === 'ready_for_pickup' && d.version === st.d0.version, `commit must not move the dismissal: ${d.state} v${d.version}`); } },
      { id: 'J1.04', title: 'Commit replay (same key) -> 200 replay true, same releaseCommitId; new key -> 409 ALREADY_CONSUMED', oracle: 'Proposal §7 (idempotent replay; second commit loses with ALREADY_CONSUMED)',
        fn: async (c) => { const r1 = c.note('commit replay', await post(`/v1/release-reservations/${st.reservationId}/commit-consumption`, ACT.pickup, {}, { idem: st.commitKey, label: 'commit replay' }));
          expectStatus(r1, 200, undefined, 'replay'); check(r1.body.releaseCommitId === st.releaseCommitId, 'replay commit id differs');
          check(r1.body.replay === true, `replay flag ${r1.body.replay}`);
          const r2 = c.note('commit new key', await post(`/v1/release-reservations/${st.reservationId}/commit-consumption`, ACT.pickup, {}, { label: 'commit second key' }));
          expectStatus(r2, 409, 'ALREADY_CONSUMED', 'second commit'); } },
      { id: 'J1.05', title: 'NEGATIVE (no driver verification): committed guardian, NO verification on the visit, handoff w/o verificationId -> 403 DRIVER_VERIFICATION_REQUIRED, nothing written', oracle: 'OpenAPI authorizeHandoff P2-097b "Driver verification (Enhanced, both party types)": "Before the AUTHORIZATION_INVALID checks, Enhanced requires a recorded driver verification on visitId ... Otherwise 403 DRIVER_VERIFICATION_REQUIRED ... This applies to the guardian path too"',
        fn: async (c) => { const r = c.note('handoff no verification', await handoff(S, D, { visitId: V }));
          expectStatus(r, 403, 'DRIVER_VERIFICATION_REQUIRED', 'handoff without driver verification');
          const d = await rccDismissalRow(S, D); check(d.state === 'ready_for_pickup' && d.version === st.d0.version && !d.releaseCommitId, `dismissal changed: ${d.state} v${d.version}`); } },
      { id: 'J1.06', title: 'Staff driver verification on the visit (enhanced_verifier) -> 201', oracle: 'specs/05 Enhanced staff verification; OpenAPI recordDriverVerification ("Only enhanced_verifier can record one", P2-097b)',
        fn: async (c) => { const r = c.note('verify', await verify(V, S)); expectStatus(r, 201, undefined, 'driver-verifications'); st.verificationId = r.body.verificationId ?? r.body.id; check(st.verificationId, 'verificationId'); } },
      { id: 'J1.07', title: 'NEGATIVE (no active authorized_driver row): fixture sets Jordan\'s rows inactive; verified+committed handoff -> 403 AUTHORIZATION_INVALID, nothing written; row restored', oracle: 'OpenAPI authorizeHandoff P2-097b "Authorized-driver row (Enhanced, as built)": "requires an active authorized_driver row for the dismissal\'s student at this school ... Missing -> 403 AUTHORIZATION_INVALID"',
        fn: async (c) => { await setAuthorizedDriverStatus(ctx.db, ST, 'inactive');
          try { check(await activeAuthorizedDrivers(ctx.db, ST) === 0, 'fixture failed to deactivate authorized_driver');
            const r = c.note('handoff no authorized_driver', await handoff(S, D, { visitId: V, verificationId: st.verificationId }));
            expectStatus(r, 403, 'AUTHORIZATION_INVALID', 'handoff without active authorized_driver');
            const d = await rccDismissalRow(S, D); check(d.state === 'ready_for_pickup' && d.version === st.d0.version && !d.releaseCommitId, `dismissal changed: ${d.state} v${d.version}`);
          } finally { await setAuthorizedDriverStatus(ctx.db, ST, 'active'); }
          check(await activeAuthorizedDrivers(ctx.db, ST) >= 1, 'authorized_driver not restored'); } },
      { id: 'J1.08', title: 'HANDOFF (electronic authorize): -> 200 release_authorized with releaseCommitId = commit (separate from physical)', oracle: 'OpenAPI authorizeHandoff P2-086a R-1 + P2-097b preconditions satisfied; specs/03 release_authorized',
        fn: async (c) => { const r = c.note('handoff', await handoff(S, D, { visitId: V, verificationId: st.verificationId }));
          expectStatus(r, 200, undefined, 'handoff');
          const d = r.body.dismissal ?? r.body; check(d.state === 'release_authorized', `state ${d.state}`);
          check(d.releaseCommitId === st.releaseCommitId, `releaseCommitId ${d.releaseCommitId} != ${st.releaseCommitId}`); } },
      { id: 'J1.09', title: 'PHYSICAL HANDOFF: confirm-physical-handoff -> 200 handed_over', oracle: 'OpenAPI confirmPhysicalHandoff; specs/03 handed_over distinct from release_authorized',
        fn: async (c) => { const r = c.note('physical', await physical(S, D, st.releaseCommitId)); expectStatus(r, 200, undefined, 'confirm-physical-handoff');
          const d = await rccDismissalRow(S, D); check(d.state === 'handed_over', `state ${d.state}`); st.final = d; } },
      { id: 'J1.10', title: 'Parent surface read (GET /v1/parent/today as Avery): Jordan handed_over / completed', oracle: 'specs/09 ParentView Today reflects authoritative dismissal state',
        fn: async (c) => { const { child, r } = await parentChild(ACT.avery, ST); c.note('parent today', r); expectStatus(r, 200);
          check(child, 'Jordan missing from Parent Today'); check(child.dismissalState === 'handed_over', `dismissalState ${child.dismissalState}`);
          check(child.broadStatus === 'completed', `broadStatus ${child.broadStatus}`); st.parent = child; } },
      { id: 'J1.11', title: 'Teacher surface reads (classroom_staff: dismissals list + snapshot): handed_over, same releaseCommitId', oracle: 'specs/08 TeacherView reads authoritative dismissal; OpenAPI listDismissals/getSessionSnapshot',
        fn: async (c) => { const t = await teacherDismissal(S, ST); c.note('teacher list', t.r1); c.note('teacher snap', t.r2); expectStatus(t.r1, 200); expectStatus(t.r2, 200);
          check(t.list?.state === 'handed_over', `teacher list ${t.list?.state}`); check(t.snap?.state === 'handed_over', `teacher snapshot ${t.snap?.state}`);
          if (t.list && 'releaseCommitId' in t.list) check(t.list.releaseCommitId === st.releaseCommitId, 'teacher list releaseCommitId'); st.teacher = t; } },
      { id: 'J1.12', title: 'RCC surface read (rcc_operator snapshot + visits): handed_over, same version/releaseCommitId', oracle: 'specs/07 RCC reads the same session truth',
        fn: async (c) => { const r = await rccDismissal(S, ST); c.note('rcc snap', r.r); expectStatus(r.r, 200); expectStatus(r.visits, 200);
          check(r.snap?.state === 'handed_over', `rcc snapshot ${r.snap?.state}`); st.rcc = r.snap; } },
      { id: 'J1.13', title: 'Cross-surface consistency: Teacher list = Teacher snapshot = RCC snapshot (state, version, releaseCommitId) and Parent state', oracle: 'specs/13 cross-surface consistency; specs/08/09/07',
        fn: async () => { const pick = (d: any) => JSON.stringify({ state: d?.state, version: d?.version, releaseCommitId: d?.releaseCommitId ?? null });
          const a = pick(st.teacher.list), b = pick(st.teacher.snap), r = pick(st.rcc);
          check(a === b && b === r, `mismatch teacherList=${a} teacherSnap=${b} rccSnap=${r}`);
          check(st.parent.dismissalState === st.rcc.state, `parent ${st.parent.dismissalState} vs rcc ${st.rcc.state}`); } },
      { id: 'J1.14', title: 'Audit: guardian_arrival_confirm, release.reserve, release.commit recorded for this flow', oracle: 'Proposal §8 audit rows for arrival/reserve/commit',
        fn: async (c) => { const { r, rows } = await auditActions(`sessionId=${S}`); c.note('audit', r); expectStatus(r, 200);
          const acts = new Set(rows.map((x) => x.action));
          for (const a of ['guardian_arrival_confirm', 'release.reserve', 'release.commit']) check(acts.has(a), `audit action ${a} missing (have ${[...acts].join(',')})`); } },
      { id: 'J1.15', title: 'Handoff refusals (J1.05/J1.07) write an audit row', oracle: 'Proposal §8 refusal audit', skip: 'Q-C (refusal audit rows) is open for Chandra' },
    ];
  },
};
