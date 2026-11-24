/**
 * J2 — parent-created delegation -> delegate QR -> Teacher-side QR validate + staff verification ->
 * reserve/commit (delegate party) -> handoff -> physical -> consistent Parent/Teacher/RCC/Delegate reads.
 * Oracles: specs/05 (QR validate does not consume; consumption at commit; consumed QR invalid),
 * specs/09 (ParentView delegation lifecycle; Delegate web claim outcome), OpenAPI Delegation schema
 * (schoolDate format date; windowStart/windowEnd/createdAt format date-time), createDelegation,
 * validateQrPresentation, reserveVisitRelease (P2-088c party-neutral route), authorizeHandoff (P2-086a R-1).
 * J2.S repeats the flow for a sibling (Riley) staged through the public RCC/Teacher APIs. Riley has no seeded
 * authorized_driver row, so J2S first asserts the contracted refusal (P2-097b "Authorized-driver row (Enhanced, as
 * built)": missing -> 403 AUTHORIZATION_INVALID) and then creates the row by DB fixture (no API writes it).
 */
import { ACT, IDS, activeAuthorizedDrivers, delegateQr, ensureAuthorizedDriver, findAll, get, handoff, parentChild, physical, post, rccDismissal, rccDismissalRow, stageToReady, teacherDismissal, verify } from '../lib/common.ts';
import { http } from '../lib/http.ts';
import { check, expectStatus, ISO_DATE, ISO_DT, type StepDef } from '../lib/runner.ts';
import type { JourneyCtx, JourneyModule } from './types.ts';

const S = IDS.sessionOakEnhanced;


/** Stable JSON for refuse-only before/after row compares (Dates included). */
function rowSnap(v: unknown): string {
  return JSON.stringify(v, (_k, x) => (x instanceof Date ? x.toISOString() : x));
}

export function delegateFlow(prefix: string, student: () => { visitId: string; dismissalId: string; studentId: string }, opts: { personRef: string; state?: Record<string, any>; db: JourneyCtx['db'] }): StepDef[] {
  const st: Record<string, any> = opts.state ?? {};
  const X = () => student();
  return [
    { id: `${prefix}.01`, title: 'Parent creates delegation (guardian Avery) -> 201 active with claim link', oracle: 'specs/09 parent delegation; OpenAPI createDelegation',
      fn: async (c) => { const q = await delegateQr(X().studentId); c.note('create delegation', q.create); Object.assign(st, q);
        check(['active', 'pending', 'scheduled'].includes(q.create.body.state), `state ${q.create.body.state}`); st.created = q.create.body; } },
    { id: `${prefix}.02`, title: 'Delegation DTO date formats match OpenAPI (schoolDate=date; windowStart/windowEnd/createdAt=date-time)', oracle: 'OpenAPI Delegation schema formats', independent: true,
      fn: async () => { const b = st.created; check(b, 'no delegation body'); const bad: string[] = [];
        if (!ISO_DATE.test(String(b.schoolDate))) bad.push(`schoolDate=${b.schoolDate}`);
        for (const k of ['windowStart', 'windowEnd', 'createdAt']) if (b[k] != null && !ISO_DT.test(String(b[k]))) bad.push(`${k}=${b[k]}`);
        check(bad.length === 0, `non-contract formats: ${bad.join('; ')}`); } },
    { id: `${prefix}.03`, title: 'Delegate claim resolves (public) -> eligible; presentation issued after approve-access', oracle: 'specs/09 Delegate web claim; OpenAPI getClaim',
      fn: async (c) => { const r = c.note('claim', await http('GET', `/v1/claims/${st.claimToken}`, { label: 'claim resolve' })); expectStatus(r, 200);
        check(r.body.outcome === 'eligible', `outcome ${r.body.outcome}`); } },
    { id: `${prefix}.04`, title: 'Teacher-side QR validate (enhanced_verifier) -> 200 valid, NOT consumed', oracle: 'specs/05 validate is read-only; OpenAPI validateQrPresentation',
      fn: async (c) => { const r = c.note('validate', await post('/v1/qr-presentations/validate', ACT.verifier, { opaqueToken: st.opaqueToken, visitId: X().visitId }, { label: 'QR validate' }));
        expectStatus(r, 200); check(r.body.valid === true, `valid ${r.body.valid} ${r.body.reason ?? ''}`); check(r.body.consumed === false, 'consumed must be false'); st.authRev = Number(r.body.authorizationRevision ?? 1);
        if (r.body.delegationId) check(r.body.delegationId === st.delegationId, 'validate delegationId');
        const d = await get(`/v1/delegations/${st.delegationId}`, ACT.avery); check(d.body?.state === 'active', `delegation state after validate ${d.body?.state}`); } },
    { id: `${prefix}.05`, title: 'AUTHORIZATION: reserve on visit route -> 200 partyType delegate with this delegationId', oracle: 'TASK-P2-088c party-neutral reserve; Proposal §5',
      fn: async (c) => { const r = c.note('reserve', await post(`/v1/visits/${X().visitId}/students/${X().studentId}/reserve-release`, ACT.pickup, { sessionId: S, edgeEpoch: 1 }, { label: 'reserve (delegate)' }));
        expectStatus(r, 200); check(r.body.partyType === 'delegate', `partyType ${r.body.partyType}`); check(r.body.delegationId === st.delegationId, `delegationId ${r.body.delegationId}`);
        st.reservationId = r.body.reservationId; } },
    { id: `${prefix}.06`, title: 'COMMIT: -> 200 delegationState consumed; delegation now consumed', oracle: 'specs/05 consumption at commit; Proposal §6',
      fn: async (c) => { const r = c.note('commit', await post(`/v1/release-reservations/${st.reservationId}/commit-consumption`, ACT.pickup, {}, { label: 'commit (delegate)' }));
        expectStatus(r, 200); check(r.body.delegationState === 'consumed', `delegationState ${r.body.delegationState}`); st.releaseCommitId = r.body.releaseCommitId; } },
    { id: `${prefix}.06R`, title: 'NEGATIVE (wrong authorizationRevision on recordDriverVerification): after commit, POST /v1/visits/{visitId}/driver-verifications with authorizationRevision != the grant\'s current authorization_revision -> 409 STALE_AUTHORIZATION; 0 new driver_verification rows; student_dismissal row unchanged', oracle: 'ADR-013 (docs/architecture/DECISIONS.md:181) + P2-120f (ecca0663, OpenAPI recordDriverVerification): a sent authorizationRevision that is not the matched delegate grant\'s current authorization_revision -> 409 STALE_AUTHORIZATION ("Authorization revision mismatch"); nothing written; checked last after AUTHORIZATION_INVALID. Supersedes the prior TASK-P2-101 NF-10 / P2-091s expectation that the write returned 201 and a later handoff naming that row returned 403 DRIVER_VERIFICATION_REQUIRED.',
      fn: async (c) => {
        const visitId = X().visitId, dismissalId = X().dismissalId;
        const beforeVer = await opts.db.all(`SELECT * FROM driver_verification WHERE visit_id = ? ORDER BY id`, [visitId]);
        const beforeDis = await opts.db.get(`SELECT * FROM student_dismissal WHERE id = ?`, [dismissalId]);
        check(beforeDis, `student_dismissal ${dismissalId} missing before refuse`);
        const v = c.note('verify wrong revision', await verify(visitId, S, st.delegationId, (st.authRev ?? 1) + 97));
        expectStatus(v, 409, 'STALE_AUTHORIZATION', 'driver-verifications (wrong revision)');
        const afterVer = await opts.db.all(`SELECT * FROM driver_verification WHERE visit_id = ? ORDER BY id`, [visitId]);
        check(afterVer.length === beforeVer.length, `driver_verification count ${beforeVer.length} -> ${afterVer.length}`);
        check(rowSnap(afterVer) === rowSnap(beforeVer), 'driver_verification rows changed after STALE_AUTHORIZATION refuse');
        const afterDis = await opts.db.get(`SELECT * FROM student_dismissal WHERE id = ?`, [dismissalId]);
        check(rowSnap(afterDis) === rowSnap(beforeDis), 'student_dismissal row changed after STALE_AUTHORIZATION refuse');
      } },
    { id: `${prefix}.07`, title: 'Teacher verification AFTER the commit (enhanced_verifier, product endpoint, authorizationRevision from validate) -> 201', oracle: 'specs/05; OpenAPI recordDriverVerification; TASK-P2-101 NF-10 order (commit party, then verify, then handoff)',
      fn: async (c) => { const r = c.note('verify', await verify(X().visitId, S, st.delegationId, st.authRev ?? 1)); expectStatus(r, 201); st.verificationId = r.body.verificationId ?? r.body.id; } },
    { id: `${prefix}.08`, title: 'HANDOFF (electronic) with delegationId -> 200 release_authorized', oracle: 'OpenAPI authorizeHandoff P2-086a R-1 (committed delegate consumption for student+visit is sufficient)',
      fn: async (c) => { const r = c.note('handoff', await handoff(S, X().dismissalId, { visitId: X().visitId, verificationId: st.verificationId, delegationId: st.delegationId }));
        expectStatus(r, 200); const d = r.body.dismissal ?? r.body; check(d.state === 'release_authorized', `state ${d.state}`);
        check(d.releaseCommitId === st.releaseCommitId, 'releaseCommitId mismatch'); } },
    { id: `${prefix}.09`, title: 'PHYSICAL HANDOFF -> 200 handed_over', oracle: 'OpenAPI confirmPhysicalHandoff',
      fn: async (c) => { const r = c.note('physical', await physical(S, X().dismissalId, st.releaseCommitId)); expectStatus(r, 200);
        const d = await rccDismissalRow(S, X().dismissalId); check(d.state === 'handed_over', `state ${d.state}`); } },
    { id: `${prefix}.10`, title: 'Parent reads: delegation consumed (list) + Today handed_over', oracle: 'specs/09 ParentView',
      fn: async (c) => { const l = c.note('delegations', await get(`/v1/delegations?studentId=${X().studentId}`, ACT.avery)); expectStatus(l, 200);
        const row = findAll(l.body, (o) => o.delegationId === st.delegationId)[0]; check(row?.state === 'consumed', `delegation list state ${row?.state}`);
        const { child, r } = await parentChild(ACT.avery, X().studentId); c.note('today', r); check(child?.dismissalState === 'handed_over', `parent dismissalState ${child?.dismissalState}`); st.parent = child; } },
    { id: `${prefix}.11`, title: 'Delegate surface: claim outcome consumed; consumed QR no longer validates', oracle: 'specs/05 single-use QR; specs/09 Delegate web',
      fn: async (c) => { const r = c.note('claim', await http('GET', `/v1/claims/${st.claimToken}`, { label: 'claim after consume' })); expectStatus(r, 200);
        check(r.body.outcome === 'consumed', `claim outcome ${r.body.outcome}`);
        const v = c.note('validate', await post('/v1/qr-presentations/validate', ACT.verifier, { opaqueToken: st.opaqueToken, visitId: X().visitId }, { label: 'QR validate after consume' }));
        check(!(v.status === 200 && v.body?.valid === true), `consumed QR still valid: ${v.status} ${JSON.stringify(v.body).slice(0, 200)}`); } },
    { id: `${prefix}.12`, title: 'Teacher + RCC reads agree with Parent (state, version, releaseCommitId)', oracle: 'specs/13 cross-surface consistency',
      fn: async (c) => { const t = await teacherDismissal(S, X().studentId); const r = await rccDismissal(S, X().studentId); c.note('teacher', t.r1); c.note('rcc', r.r);
        const pick = (d: any) => JSON.stringify({ state: d?.state, version: d?.version, releaseCommitId: d?.releaseCommitId ?? null });
        check(pick(t.list) === pick(t.snap) && pick(t.snap) === pick(r.snap), `teacherList=${pick(t.list)} teacherSnap=${pick(t.snap)} rcc=${pick(r.snap)}`);
        check(r.snap?.state === 'handed_over' && st.parent?.dismissalState === r.snap?.state, 'parent/rcc state mismatch'); } },
  ];
}

export const J2: JourneyModule = {
  id: 'J2', title: 'Parent delegation -> delegate QR -> Teacher verification -> reserve/commit/handoff (Jordan, seeded visit)',
  steps: (ctx) => delegateFlow('J2', () => ({ visitId: IDS.visitOakEnhanced, dismissalId: IDS.dismissalJordanEnhanced, studentId: IDS.studentJordan }), { personRef: 'p2091-synthetic-delegate', db: ctx.db }),
};

export const J2S: JourneyModule = {
  id: 'J2S', title: 'Delegate journey for a sibling (Riley) staged through public RCC/Teacher APIs',
  steps: (ctx) => {
    const x: Record<string, string> = {};
    const pre: StepDef[] = [
      { id: 'J2S.00', title: 'Stage Riley: RCC visit -> batch lock/stage -> Teacher acknowledge -> ready_for_pickup', oracle: 'specs/03 Standard/Enhanced staging states; OpenAPI createVisit/batches/acknowledge-staging/ready',
        fn: async () => { const r = await stageToReady(S, IDS.studentRiley); Object.assign(x, r, { studentId: IDS.studentRiley }); } },
      { id: 'J2S.00b', title: 'Teacher (classroom_staff) cannot record a driver verification -> 403 ROLE_DENIED', oracle: 'specs/18 role matrix (enhanced_verifier only)',
        fn: async (c) => { const r = c.note('teacher verify', await post(`/v1/visits/${x.visitId}/driver-verifications`, ACT.teacher, { expectedVersion: 1, driverPersonId: 'p2091-x', approvedMethod: 'staff_visual_id_check', authorizationRevision: 1 }));
          expectStatus(r, 403, 'ROLE_DENIED'); } },
    ];
    const st: Record<string, any> = {};
    const flow = delegateFlow('J2S', () => x as any, { personRef: 'p2091-synthetic-delegate-riley', state: st, db: ctx.db });
    const at = flow.findIndex((f) => f.id === 'J2S.07') + 1;
    const neg: StepDef[] = [
      { id: 'J2S.07b', title: 'NEGATIVE (no active authorized_driver row for Riley): verified + committed delegate handoff -> 403 AUTHORIZATION_INVALID, nothing written', oracle: 'OpenAPI authorizeHandoff P2-097b "Authorized-driver row (Enhanced, as built)": "requires an active authorized_driver row for the dismissal\'s student at this school ... Missing -> 403 AUTHORIZATION_INVALID"',
        fn: async (c) => { check(await activeAuthorizedDrivers(ctx.db, IDS.studentRiley) === 0, 'precondition: Riley must have no active authorized_driver row');
          const before = await rccDismissalRow(S, x.dismissalId);
          const r = c.note('handoff no authorized_driver', await handoff(S, x.dismissalId, { visitId: x.visitId, verificationId: st.verificationId, delegationId: st.delegationId }));
          expectStatus(r, 403, 'AUTHORIZATION_INVALID', 'handoff without authorized_driver');
          const d = await rccDismissalRow(S, x.dismissalId); check(d.state === before.state && d.version === before.version && !d.releaseCommitId, `dismissal changed: ${d.state} v${d.version}`); } },
      { id: 'J2S.07c', title: 'Fixture: create an ACTIVE authorized_driver row for Riley (no API writes it)', oracle: 'OpenAPI authorizeHandoff P2-097b ("no API writes it (seed only)") — documented harness fixture',
        fn: async () => { await ensureAuthorizedDriver(ctx.db, IDS.studentRiley, 'p2091-synthetic-delegate-riley'); check(await activeAuthorizedDrivers(ctx.db, IDS.studentRiley) === 1, 'Riley authorized_driver row not active'); } },
    ];
    flow.splice(at, 0, ...neg);
    return [...pre, ...flow];
  },
};
