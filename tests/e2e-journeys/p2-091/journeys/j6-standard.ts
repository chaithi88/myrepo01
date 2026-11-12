/**
 * J6 — Standard Mode regression: staging through public RCC/Teacher APIs, recorded-party eligibility handoff,
 * physical handoff, consistent Parent/Teacher/RCC reads.
 * Oracles: specs/03 (Standard dismissal states), specs/08 TeacherView Standard mode, OpenAPI authorizeHandoff
 * ("Standard mode: association only"; 409 NOT_ASSOCIATED), confirmPhysicalHandoff, specs/09 ParentView.
 */
import { ACT, IDS, OAK, ctDate, findAll, get, parentChild, post, rccDismissal, rccDismissalRow, stageToReady, teacherDismissal } from '../lib/common.ts';
import { check, expectStatus } from '../lib/runner.ts';
import type { JourneyModule } from './types.ts';

export const J6: JourneyModule = {
  id: 'J6', title: 'Standard Mode regression',
  steps: () => {
    const st: Record<string, any> = {};
    return [
      { id: 'J6.01', title: 'school_admin creates + starts a STANDARD session (next CT day)', oracle: 'OpenAPI createSession/startSession',
        fn: async (c) => { st.date = ctDate(1); const r = c.note('create', await post('/v1/sessions', ACT.admin, { schoolId: OAK, schoolDate: st.date, mode: 'STANDARD', policyRevision: 1 })); expectStatus(r, 201);
          st.S = r.body.sessionId; const s = c.note('start', await post(`/v1/sessions/${st.S}/start`, ACT.admin, { expectedVersion: r.body.version })); expectStatus(s, 200); } },
      { id: 'J6.02', title: 'Stage Jordan (visit -> batch lock/stage -> Teacher acknowledge -> ready_for_pickup)', oracle: 'specs/03; OpenAPI createVisit/batches/acknowledge-staging/ready',
        fn: async () => { Object.assign(st, { j: await stageToReady(st.S, IDS.studentJordan) }); } },
      { id: 'J6.03', title: 'Stage Riley on a second visit (for association check)', oracle: 'specs/03',
        fn: async () => { st.r = await stageToReady(st.S, IDS.studentRiley); } },
      { id: 'J6.04', title: 'Handoff Jordan under Riley\'s visit -> 409 NOT_ASSOCIATED, nothing written', oracle: 'OpenAPI authorizeHandoff P2-086a R-2',
        fn: async (c) => { const d = await rccDismissalRow(st.S, st.j.dismissalId);
          const r = c.note('wrong visit', await post(`/v1/dismissals/${st.j.dismissalId}/handoff`, ACT.pickup, { expectedVersion: Number(d.version), visitId: st.r.visitId })); expectStatus(r, 409, 'NOT_ASSOCIATED');
          const d2 = await rccDismissalRow(st.S, st.j.dismissalId); check(d2.version === d.version && d2.state === d.state, 'dismissal changed'); } },
      { id: 'J6.05', title: 'HANDOFF (Standard, eligible recorded guardian, no verification/reservation) -> 200 release_authorized', oracle: 'OpenAPI authorizeHandoff (Standard current recorded-party checks, no mandatory ID/QR); specs/03',
        fn: async (c) => { const arrival=await post(`/v1/visits/${st.j.visitId}/guardian-arrival`,ACT.pickup,{studentId:IDS.studentJordan,guardianUserId:ACT.avery});expectStatus(arrival,200); const d = await rccDismissalRow(st.S, st.j.dismissalId);
          const r = c.note('handoff', await post(`/v1/dismissals/${st.j.dismissalId}/handoff`, ACT.pickup, { expectedVersion: Number(d.version), visitId: st.j.visitId })); expectStatus(r, 200);
          const b = r.body.dismissal ?? r.body; check(b.state === 'release_authorized', `state ${b.state}`); st.releaseCommitId = b.releaseCommitId ?? null; } },
      { id: 'J6.06', title: 'PHYSICAL HANDOFF -> 200 handed_over', oracle: 'OpenAPI confirmPhysicalHandoff',
        fn: async (c) => { const d = await rccDismissalRow(st.S, st.j.dismissalId); const body: any = { expectedVersion: Number(d.version) }; if (st.releaseCommitId) body.releaseCommitId = st.releaseCommitId;
          const r = c.note('physical', await post(`/v1/dismissals/${st.j.dismissalId}/confirm-physical-handoff`, ACT.pickup, body)); expectStatus(r, 200);
          const d2 = await rccDismissalRow(st.S, st.j.dismissalId); check(d2.state === 'handed_over', `state ${d2.state}`); } },
      { id: 'J6.07', title: 'Consistent reads: Parent Today (schoolDate) handed_over; Teacher list/snapshot = RCC snapshot; Riley still ready', oracle: 'specs/08/09/07/13',
        fn: async (c) => { const p = await parentChild(ACT.avery, IDS.studentJordan, st.date); c.note('parent', p.r); expectStatus(p.r, 200); check(p.child?.dismissalState === 'handed_over', `parent ${p.child?.dismissalState}`);
          const t = await teacherDismissal(st.S, IDS.studentJordan); const r = await rccDismissal(st.S, IDS.studentJordan); c.note('teacher', t.r1); c.note('rcc', r.r);
          const pick = (d: any) => JSON.stringify({ state: d?.state, version: d?.version });
          check(pick(t.list) === pick(t.snap) && pick(t.snap) === pick(r.snap) && r.snap?.state === 'handed_over', `teacher ${pick(t.list)}/${pick(t.snap)} rcc ${pick(r.snap)}`);
          const riley = await rccDismissal(st.S, IDS.studentRiley); check(riley.snap?.state === 'ready_for_pickup', `Riley ${riley.snap?.state}`); } },
      { id: 'J6.08', title: 'Standard session exposes no Enhanced reservation: reserve-release on Standard -> 409 MODE_NOT_ENHANCED', oracle: 'OpenAPI reserveVisitRelease 409 MODE_NOT_ENHANCED; Proposal scope (Enhanced only)', independent: true,
        fn: async (c) => { const r = c.note('reserve std', await post(`/v1/visits/${st.r.visitId}/students/${IDS.studentRiley}/reserve-release`, ACT.pickup, { sessionId: st.S, edgeEpoch: 1 }));
          expectStatus(r, 409, 'MODE_NOT_ENHANCED'); } },
    ];
  },
};
