/**
 * J5 — restriction added AFTER commit blocks handoff (403 AUTHORIZATION_INVALID) with history/audit kept;
 * J5R — concurrent handoff vs restriction write is consistent and fail-closed.
 * Oracles: OpenAPI authorizeHandoff P2-086a D3/NF-2 (committed party re-checked with guardianEligibility,
 * not eligible -> 403 AUTHORIZATION_INVALID, nothing written), Proposal D9a (committed reservation is not
 * voided), P2-083a RF-1 (restricted child omitted from Parent Today), specs/12 fail-closed.
 * Restriction is applied with a DB fixture: there is no product API that adds a restriction (limitation).
 */
import { ACT, IDS, auditActions, get, handoff, parentChild, post, rccDismissal, rccDismissalRow, restrictAveryJordan, teacherDismissal, verify } from '../lib/common.ts';
import { check, expectStatus, type StepDef } from '../lib/runner.ts';
import type { JourneyCtx, JourneyModule } from './types.ts';

const S = IDS.sessionOakEnhanced, V = IDS.visitOakEnhanced, D = IDS.dismissalJordanEnhanced, ST = IDS.studentJordan;

function setup(prefix: string, st: Record<string, any>): StepDef[] {
  return [
    { id: `${prefix}.01`, title: 'ARRIVAL (guardian Avery) -> 200', oracle: 'Proposal §2',
      fn: async (c) => { const r = c.note('arrival', await post(`/v1/visits/${V}/guardian-arrival`, ACT.pickup, { studentId: ST, guardianUserId: ACT.avery })); expectStatus(r, 200); } },
    { id: `${prefix}.02`, title: 'AUTHORIZATION: reserve (guardian) -> 200', oracle: 'Proposal §5',
      fn: async (c) => { const r = c.note('reserve', await post(`/v1/visits/${V}/students/${ST}/reserve-release`, ACT.pickup, { sessionId: S, edgeEpoch: 1 })); expectStatus(r, 200);
        check(r.body.partyType === 'guardian', `partyType ${r.body.partyType}`); st.reservationId = r.body.reservationId; } },
    { id: `${prefix}.03`, title: 'COMMIT -> 200 releaseCommitId', oracle: 'Proposal §6',
      fn: async (c) => { const r = c.note('commit', await post(`/v1/release-reservations/${st.reservationId}/commit-consumption`, ACT.pickup, {})); expectStatus(r, 200); st.releaseCommitId = r.body.releaseCommitId;
        st.d0 = await rccDismissalRow(S, D); } },
    { id: `${prefix}.04`, title: 'Driver verification AFTER the commit (product endpoint) -> 201', oracle: 'specs/05; TASK-P2-101 NF-10 order (commit party, then verify, then handoff)',
      fn: async (c) => { const r = c.note('verify', await verify(V, S, ACT.avery)); expectStatus(r, 201); st.verificationId = r.body.verificationId ?? r.body.id; } },
  ];
}

export const J5: JourneyModule = {
  id: 'J5', title: 'Restriction after commit blocks handoff (403 AUTHORIZATION_INVALID); history and audit preserved',
  steps: (ctx: JourneyCtx) => {
    const st: Record<string, any> = {};
    return [
      ...setup('J5', st),
      { id: 'J5.05', title: 'Restriction added after commit (DB fixture: Avery->Jordan gets the seeded restriction shape)', oracle: 'fixture (no product API for restrictions)',
        fn: async () => { st.auditBefore = (await auditActions(`sessionId=${S}`)).rows.length; await restrictAveryJordan(ctx.db); } },
      { id: 'J5.06', title: 'HANDOFF after restriction -> 403 AUTHORIZATION_INVALID; dismissal unchanged', oracle: 'OpenAPI authorizeHandoff D3/NF-2',
        fn: async (c) => { const r = c.note('handoff', await handoff(S, D, { visitId: V, verificationId: st.verificationId })); expectStatus(r, 403, 'AUTHORIZATION_INVALID');
          check(!/restriction_ref|restrictionDetail|custody/i.test(r.text), 'refusal leaks restriction detail');
          const d = await rccDismissalRow(S, D); check(d.state === st.d0.state && d.version === st.d0.version, `dismissal changed ${d.state} v${d.version}`); } },
      { id: 'J5.07', title: 'History preserved: committed reservation not voided; reserve/commit audit rows still present (none removed)', oracle: 'Proposal D9a; specs/12 audit append-only',
        fn: async (c) => { const row = await ctx.db.get<{ c: string | null }>(`SELECT release_commit_id AS c FROM release_reservation WHERE id = ?`, [st.reservationId]);
          check(row?.c === st.releaseCommitId, `release_reservation.release_commit_id ${row?.c}`);
          const a = await auditActions(`sessionId=${S}`); c.note('audit', a.r); check(a.rows.length >= st.auditBefore, `audit rows shrank ${st.auditBefore} -> ${a.rows.length}`);
          const acts = new Set(a.rows.map((x) => x.action)); check(acts.has('release.commit') && acts.has('release.reserve'), 'reserve/commit audit missing'); } },
      { id: 'J5.08', title: 'Parent Today omits the now-restricted child for Avery (no restriction detail)', oracle: 'P2-083a RF-1',
        fn: async (c) => { const t = await parentChild(ACT.avery, ST); c.note('today', t.r); expectStatus(t.r, 200); check(!t.child, 'restricted child still shown in Today');
          check(!/restriction_ref|restrictionDetail/i.test(t.r.text), 'Today leaks restriction detail'); } },
      { id: 'J5.09', title: 'Teacher and RCC reads agree: Jordan still ready_for_pickup (not released)', oracle: 'specs/13 consistency; specs/12 fail-closed',
        fn: async (c) => { const t = await teacherDismissal(S, ST); const r = await rccDismissal(S, ST); c.note('teacher', t.r1); c.note('rcc', r.r);
          check(t.list?.state === 'ready_for_pickup' && t.snap?.state === 'ready_for_pickup' && r.snap?.state === 'ready_for_pickup', `teacher ${t.list?.state}/${t.snap?.state} rcc ${r.snap?.state}`); } },
      { id: 'J5.10', title: 'Handoff refusal writes a refusal audit row', oracle: 'Proposal §8', skip: 'Q-C (refusal audit rows) is open for Chandra' },
      { id: 'J5.11', title: 'Restricted creator reads/revokes own delegation by id', oracle: 'P2-084a/RF-5', skip: 'OPEN-A (awaiting Chandra Q2/Q3)' },
    ];
  },
};

export const J5R: JourneyModule = {
  id: 'J5R', title: 'Race: handoff vs restriction write (consistent, fail-closed)',
  steps: (ctx: JourneyCtx) => {
    const st: Record<string, any> = {};
    return [
      ...setup('J5R', st),
      { id: 'J5R.05', title: 'Concurrent: handoff HTTP and restriction write fired together -> outcome is 200 release_authorized or 403 AUTHORIZATION_INVALID, never 5xx', oracle: 'OpenAPI authorizeHandoff D3/NF-2; specs/12 fail-closed',
        fn: async (c) => { const d = await rccDismissalRow(S, D);
          const hp = post(`/v1/dismissals/${D}/handoff`, ACT.pickup, { expectedVersion: Number(d.version), visitId: V, verificationId: st.verificationId }, { label: 'race handoff' });
          const rp = new Promise((res) => setTimeout(res, Math.floor(Math.random() * 4))).then(() => restrictAveryJordan(ctx.db));
          const [h] = await Promise.all([hp, rp]); c.note('race handoff', h); st.race = h;
          check((h.status === 200 && (h.body.dismissal ?? h.body).state === 'release_authorized') || (h.status === 403 && h.body?.code === 'AUTHORIZATION_INVALID'), `race outcome ${h.status} ${h.body?.code ?? ''}`); } },
      { id: 'J5R.06', title: 'Post-race state matches the response on Teacher and RCC reads', oracle: 'specs/13 consistency',
        fn: async (c) => { const want = st.race.status === 200 ? 'release_authorized' : 'ready_for_pickup';
          const t = await teacherDismissal(S, ST); const r = await rccDismissal(S, ST); c.note('teacher', t.r1); c.note('rcc', r.r);
          check(t.list?.state === want && t.snap?.state === want && r.snap?.state === want, `want ${want}; teacher ${t.list?.state}/${t.snap?.state} rcc ${r.snap?.state}`); } },
      { id: 'J5R.07', title: 'Fail-closed after race: with the restriction in place a further handoff is refused and no new authorization can be reserved', oracle: 'OpenAPI authorizeHandoff; Proposal §5 (restricted guardian cannot reserve)',
        fn: async (c) => { const h = c.note('handoff again', await handoff(S, D, { visitId: V, verificationId: st.verificationId }));
          check(h.status >= 400 && h.status < 500, `second handoff ${h.status}`);
          const r = c.note('reserve again', await post(`/v1/visits/${V}/students/${ST}/reserve-release`, ACT.pickup, { sessionId: S, edgeEpoch: 1 }));
          check(!(r.status === 200 && r.body?.releaseCommitId == null && r.body?.replay === false), `restricted party got a fresh reservation: ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`); } },
    ];
  },
};
