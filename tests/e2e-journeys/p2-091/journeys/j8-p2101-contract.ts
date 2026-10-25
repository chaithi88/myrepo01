/**
 * J8 — P2-101 contract outcomes (NF-9 / NF-11), fresh DB. Assertions follow the contract text, not the implementation:
 *  - NF-11 / OpenAPI reserveDelegationRelease, commitDelegationConsumption + commitReservation idempotency ("Same Idempotency-Key + same body replays
 *    (replay:true); same key + different body is 409 IDEMPOTENCY_KEY_REUSE"). A replay must never return another
 *    reservation's ids (TASK-P2-091s NF-11).
 *  - NF-9 / TASK-P2-101: QR validate while a PENDING or COMMITTED guardian reservation owns the visit_party row is 409
 *    VISIT_PARTY_CONFLICT and writes nothing (frozen code, guardian-arrival contract).
 *  - Wrong-party handoff is only reachable through the unbound QR-replace path (Q3, OPEN for Chandra) -> skipped.
 *  The NF-10 stale/wrong-context verification refusals are asserted in J1.05/J1.05S, J2.06R/J2S.06R and J2B.05.
 */
import { ACT, IDS, delegateQr, get, post, rccDismissalRow, stageToReady } from '../lib/common.ts';
import { check, expectStatus, type StepDef } from '../lib/runner.ts';
import type { JourneyModule } from './types.ts';

const S = IDS.sessionOakEnhanced, V = IDS.visitOakEnhanced, D = IDS.dismissalJordanEnhanced, JO = IDS.studentJordan;

export const J8: JourneyModule = {
  id: 'J8', title: 'P2-101 contract outcomes: delegation-route IDEMPOTENCY_KEY_REUSE, commit replay invariant, VISIT_PARTY_CONFLICT (pending + committed guardian reservation)',
  steps: (ctx) => {
    const st: Record<string, any> = {};
    const K = `p2091-j8-reserve-${Date.now()}`, C = `p2091-j8-commit-${Date.now()}`;
    const reservations = async (student: string) => (await ctx.db.all(`SELECT id, release_commit_id FROM release_reservation WHERE student_id = ? ORDER BY id`, [student])) as any[];
    const party = async () => (await ctx.db.all(`SELECT guardian_user_id, delegation_id FROM visit_party WHERE visit_id = ? AND student_id = ?`, [V, JO])) as any[];
    const rbody = (ttlMs: number) => ({ studentId: IDS.studentRiley, sessionId: S, visitId: st.visitId, authorizationRevision: st.authRev, edgeEpoch: 1, ttlMs });
    const steps: StepDef[] = [
      { id: 'J8.01', title: 'Setup: stage Riley to ready_for_pickup; Avery delegates Riley; delegate QR validate on Riley\'s visit -> 200 valid (delegate party recorded)', oracle: 'specs/09; OpenAPI createVisit/batches/ready, createDelegation, validateQrPresentation',
        fn: async (c) => { Object.assign(st, await stageToReady(S, IDS.studentRiley)); const q = await delegateQr(IDS.studentRiley); c.note('create delegation', q.create); st.q = q;
          const v = c.note('validate', await post('/v1/qr-presentations/validate', ACT.verifier, { opaqueToken: q.opaqueToken, visitId: st.visitId }, { label: 'J8 validate Riley' }));
          expectStatus(v, 200); check(v.body.valid === true, `valid ${v.body.valid} ${v.body.reasonCode ?? ''}`); st.authRev = Number(v.body.authorizationRevision ?? 1); } },
      { id: 'J8.02', title: 'Delegation route reserve-release with Idempotency-Key K -> 200 reservation', oracle: 'OpenAPI reserveDelegationRelease ("Idempotent on Idempotency-Key"; ReserveReleaseRequest)',
        fn: async (c) => { const r = c.note('reserve K', await post(`/v1/delegations/${st.q.delegationId}/reserve-release`, ACT.pickup, rbody(60000), { idem: K, label: 'J8 reserve K' }));
          expectStatus(r, 200); check(r.body.delegationId === st.q.delegationId && r.body.reservationId, `reserve body ${JSON.stringify(r.body).slice(0, 200)}`); st.reservationId = r.body.reservationId;
          st.rows0 = await reservations(IDS.studentRiley); } },
      { id: 'J8.03', title: 'Same key K + same body -> 200 replay:true, same reservationId; no new reservation row', oracle: 'OpenAPI reserveDelegationRelease / commitReservation: "Same Idempotency-Key + same body replays (replay:true)"; ReserveReleaseResponse.replay',
        fn: async (c) => { const r = c.note('reserve K replay', await post(`/v1/delegations/${st.q.delegationId}/reserve-release`, ACT.pickup, rbody(60000), { idem: K, label: 'J8 reserve K replay' }));
          expectStatus(r, 200); check(r.body.reservationId === st.reservationId, `replay reservationId ${r.body.reservationId} != ${st.reservationId}`); check(r.body.replay === true, `replay=${r.body.replay}`);
          check(JSON.stringify(await reservations(IDS.studentRiley)) === JSON.stringify(st.rows0), 'reservation rows changed on replay'); } },
      { id: 'J8.04', title: 'Same key K + DIFFERENT body (ttlMs) -> 409 IDEMPOTENCY_KEY_REUSE; nothing written', oracle: 'OpenAPI: "same key + different body is 409 IDEMPOTENCY_KEY_REUSE"; TASK-P2-101 NF-11',
        fn: async (c) => { const r = c.note('reserve K different body', await post(`/v1/delegations/${st.q.delegationId}/reserve-release`, ACT.pickup, rbody(90000), { idem: K, label: 'J8 reserve K mismatch' }));
          expectStatus(r, 409, 'IDEMPOTENCY_KEY_REUSE', 'delegation reserve key reuse');
          check(!JSON.stringify(r.body).includes(st.reservationId), 'mismatch response leaks the original reservationId');
          check(JSON.stringify(await reservations(IDS.studentRiley)) === JSON.stringify(st.rows0), 'reservation rows changed on key reuse'); } },
      { id: 'J8.05', title: 'Delegation route commit-consumption {reservationId} with Idempotency-Key C -> 200 releaseCommitId; same key C + same body -> 200 same releaseCommitId (lost-ack replay)', oracle: 'OpenAPI commitDelegationConsumption ("Lost-ack: same Idempotency-Key returns one releaseCommitId"; CommitConsumptionRequest required [reservationId])',
        fn: async (c) => { const path = `/v1/delegations/${st.q.delegationId}/commit-consumption`;
          const a = c.note('commit C', await post(path, ACT.pickup, { reservationId: st.reservationId }, { idem: C, label: 'J8 delegation commit C' }));
          expectStatus(a, 200); check(a.body.releaseCommitId, 'no releaseCommitId'); st.rc = a.body.releaseCommitId;
          const b = c.note('commit C replay', await post(path, ACT.pickup, { reservationId: st.reservationId }, { idem: C, label: 'J8 delegation commit C replay' }));
          expectStatus(b, 200); check(b.body.releaseCommitId === st.rc, `replay releaseCommitId ${b.body.releaseCommitId} != ${st.rc}`); } },
      { id: 'J8.05b', title: 'Delegation route commit: same key C + DIFFERENT body (another reservationId) -> 409 IDEMPOTENCY_KEY_REUSE, no foreign ids, nothing written', oracle: 'TASK-P2-101 NF-11 ("replay requires the same delegation and reservation; otherwise 409 IDEMPOTENCY_KEY_REUSE, no foreign ids"); OpenAPI idempotency rule (same key + different body -> 409 IDEMPOTENCY_KEY_REUSE)',
        fn: async (c) => { const rows = await reservations(IDS.studentRiley);
          const r = c.note('commit C other reservation', await post(`/v1/delegations/${st.q.delegationId}/commit-consumption`, ACT.pickup, { reservationId: '00000000-0000-4000-8000-000000002091' }, { idem: C, label: 'J8 delegation commit C mismatch' }));
          expectStatus(r, 409, 'IDEMPOTENCY_KEY_REUSE', 'delegation commit key reuse');
          check(!JSON.stringify(r.body ?? {}).includes(st.rc) && !JSON.stringify(r.body ?? {}).includes(st.reservationId), `mismatch leaks ids: ${r.text.slice(0, 200)}`);
          check(JSON.stringify(await reservations(IDS.studentRiley)) === JSON.stringify(rows), 'reservation rows changed'); } },
      { id: 'J8.06', title: 'VISIT_PARTY_CONFLICT (pending): guardian arrival (Avery) + guardian reserve for Jordan (pending); Avery delegates Jordan; delegate QR validate on the visit -> 409 VISIT_PARTY_CONFLICT; party row, reservation rows, dismissal and delegation unchanged', oracle: 'TASK-P2-101 NF-9 ("pending (unexpired) or committed reservation ... 409 VISIT_PARTY_CONFLICT, nothing written"); guardian-arrival contract (frozen code VISIT_PARTY_CONFLICT)',
        fn: async (c) => { const a = c.note('arrival', await post(`/v1/visits/${V}/guardian-arrival`, ACT.pickup, { studentId: JO, guardianUserId: ACT.avery })); expectStatus(a, 200);
          const r = c.note('guardian reserve', await post(`/v1/visits/${V}/students/${JO}/reserve-release`, ACT.pickup, { sessionId: S, edgeEpoch: 1 })); expectStatus(r, 200);
          check(r.body.partyType === 'guardian', `partyType ${r.body.partyType}`); st.gRes = r.body.reservationId;
          const q = await delegateQr(JO); c.note('create delegation Jordan', q.create); st.qj = q;
          st.p0 = await party(); st.jr0 = await reservations(JO); st.d0 = await rccDismissalRow(S, D);
          const v = c.note('validate while pending guardian reservation', await post('/v1/qr-presentations/validate', ACT.verifier, { opaqueToken: q.opaqueToken, visitId: V }, { label: 'J8 validate pending conflict' }));
          expectStatus(v, 409, 'VISIT_PARTY_CONFLICT', 'QR validate over a pending guardian reservation');
          check(JSON.stringify(await party()) === JSON.stringify(st.p0) && st.p0.length === 1 && st.p0[0].guardian_user_id, `visit_party changed or not guardian: ${JSON.stringify(await party())}`);
          const g = c.note('guardians', await get(`/v1/visits/${V}/students/${JO}/guardians`, ACT.pickup)); check(g.status === 200 && g.body.partyRecorded === 'guardian', `partyRecorded=${g.body?.partyRecorded} (${g.status})`);
          check(JSON.stringify(await reservations(JO)) === JSON.stringify(st.jr0), 'reservation rows changed');
          const d = await rccDismissalRow(S, D); check(d.state === st.d0.state && d.version === st.d0.version, `dismissal changed ${d.state} v${d.version}`);
          const dl = await get(`/v1/delegations/${q.delegationId}`, ACT.avery); check(dl.body?.state === 'active', `delegation ${dl.body?.state}`); } },
      { id: 'J8.07', title: 'Party-neutral commit of the guardian reservation reusing raw Idempotency-Key C (used for the delegation-route commit in J8.05) -> never a replay of the delegate commit: either 200 with a NEW releaseCommitId for Jordan\'s reservation, or 409 IDEMPOTENCY_KEY_REUSE without the delegate ids', oracle: 'OpenAPI commitReservation idempotency ("same key + different body 409 IDEMPOTENCY_KEY_REUSE"; CommitReservationRequest empty body); TASK-P2-091s NF-11 (no foreign ids on replay); key scoping across reservations is not contracted -> invariant only',
        fn: async (c) => { const r = c.note('commit guardian with key C', await post(`/v1/release-reservations/${st.gRes}/commit-consumption`, ACT.pickup, {}, { idem: C, label: 'J8 commit guardian key C' }));
          check(!JSON.stringify(r.body ?? {}).includes(st.rc) && !JSON.stringify(r.body ?? {}).includes(st.reservationId), `response carries the delegate commit/reservation ids: ${r.text.slice(0, 200)}`);
          if (r.status === 200) { check(r.body.releaseCommitId && r.body.releaseCommitId !== st.rc, `releaseCommitId ${r.body.releaseCommitId}`); st.gRc = r.body.releaseCommitId; }
          else { expectStatus(r, 409, 'IDEMPOTENCY_KEY_REUSE', 'cross-reservation key reuse');
            const f = c.note('commit guardian fresh key', await post(`/v1/release-reservations/${st.gRes}/commit-consumption`, ACT.pickup, {}, { label: 'J8 commit guardian fresh key' }));
            expectStatus(f, 200); st.gRc = f.body.releaseCommitId; }
          const row = (await reservations(JO)).find((x) => x.id === st.gRes); check(row?.release_commit_id === st.gRc, `guardian reservation commit ${row?.release_commit_id} != ${st.gRc}`); } },
      { id: 'J8.08', title: 'VISIT_PARTY_CONFLICT (committed): delegate QR validate again after the guardian commit -> 409 VISIT_PARTY_CONFLICT; party row and dismissal unchanged; delegation still active', oracle: 'TASK-P2-101 NF-9 (committed reservation owns the party row); guardian-arrival contract',
        fn: async (c) => { st.d1 = await rccDismissalRow(S, D);
          const v = c.note('validate after guardian commit', await post('/v1/qr-presentations/validate', ACT.verifier, { opaqueToken: st.qj.opaqueToken, visitId: V }, { label: 'J8 validate committed conflict' }));
          expectStatus(v, 409, 'VISIT_PARTY_CONFLICT', 'QR validate over a committed guardian reservation');
          check(JSON.stringify(await party()) === JSON.stringify(st.p0), `visit_party changed: ${JSON.stringify(await party())}`);
          const d = await rccDismissalRow(S, D); check(d.state === st.d1.state && d.version === st.d1.version, `dismissal changed ${d.state} v${d.version}`);
          const dl = await get(`/v1/delegations/${st.qj.delegationId}`, ACT.avery); check(dl.body?.state === 'active', `delegation ${dl.body?.state}`); } },
      { id: 'J8.09', title: 'Handoff naming a verification recorded for a DIFFERENT (replaced) party -> 403 DRIVER_VERIFICATION_REQUIRED', oracle: 'TASK-P2-101 NF-10 (visit_party names the committed party)', skip: 'Q3 (bare guardian-arrival -> QR replace of an unbound party row) is OPEN for Chandra; the wrong-party state is only reachable through it. Stale/wrong-context refusals are covered by J1.05S, J2.06R, J2S.06R, J2B.05' },
    ];
    return steps;
  },
};
