/**
 * J4 — session close/reopen, secondary review, exception ownership, permission boundaries.
 * Oracles: OpenAPI closeSession/reopenSession (P2-041/41c/41d), assignExceptionOwner + eligible-owners
 * (P2-059a: only school_admin / exception_operator; pickup_staff and userOakRcc -> 422 OWNER_NOT_ELIGIBLE;
 * any ownership change invalidates still-valid secondary approvals), resolution-proposals /
 * secondary-approvals / secondary-review (B1 SELF_APPROVAL_FORBIDDEN; authorizesResolution false),
 * createMembership (VERSION_REQUIRED pattern), specs/18 role matrix, AMB-3 / P2-088c cross-school 404,
 * specs/12 cross-school isolation (CROSS_SCHOOL_DENIED).
 */
import { ACT, IDS, OAK, PINE, ctDate, findAll, get, post, randomUUID } from '../lib/common.ts';
import { check, expectStatus } from '../lib/runner.ts';
import type { JourneyModule } from './types.ts';

export const J4: JourneyModule = {
  id: 'J4', title: 'Session close/reopen, secondary review, exception ownership, permission boundaries',
  steps: () => {
    const st: Record<string, any> = {};
    const ex = (path = '') => `/v1/exceptions/${st.exceptionId}${path}`;
    const exVersion = async () => { const r = await get(ex(), ACT.admin); expectStatus(r, 200); return Number(r.body.version); };
    const sesVersion = async () => { const r = await get('/v1/sessions', ACT.admin); const s = findAll(r.body, (o) => o.sessionId === st.sessionId)[0]; check(s, 'session not listed'); return s; };
    const ack = () => [{ caseId: st.exceptionId, reasonForRemainingOpen: 'P2-091 synthetic follow-up pending', nextFollowUp: 'P2-091 synthetic next school day' }];
    return [
      { id: 'J4.01', title: 'school_admin creates + starts a Standard session (next CT day) -> 201 draft, then started', oracle: 'OpenAPI createSession/startSession',
        fn: async (c) => { st.date = ctDate(1); const r = c.note('create', await post('/v1/sessions', ACT.admin, { schoolId: OAK, schoolDate: st.date, mode: 'STANDARD', policyRevision: 1 }));
          expectStatus(r, 201); st.sessionId = r.body.sessionId; check(r.body.status === 'draft', `status ${r.body.status}`);
          const s = c.note('start', await post(`/v1/sessions/${st.sessionId}/start`, ACT.admin, { expectedVersion: r.body.version })); expectStatus(s, 200); } },
      { id: 'J4.02', title: 'RCC opens an exception on that session (no owner) -> 201 open, secondaryReviewerRequired', oracle: 'OpenAPI createException; P2-059a',
        fn: async (c) => { const r = c.note('create ex', await post('/v1/exceptions', ACT.rcc, { sessionId: st.sessionId, type: 'staff_disagreement', severity: 'high', reason: 'P2-091 synthetic staff disagreement' }));
          expectStatus(r, 201); st.exceptionId = r.body.exceptionId; check(r.body.ownerUserId == null, 'owner should be null'); check(r.body.status === 'open', `status ${r.body.status}`); } },
      { id: 'J4.03', title: 'eligible-owners lists only school_admin/exception_operator holders (not pickup-only, not userOakRcc)', oracle: 'P2-059a eligible owners',
        fn: async (c) => { const r = c.note('eligible', await get(ex('/eligible-owners'), ACT.admin)); expectStatus(r, 200);
          const owners = r.body.eligibleOwners ?? []; check(owners.length >= 1, 'no eligible owners');
          for (const o of owners) check((o.roles ?? []).some((x: string) => x === 'school_admin' || x === 'exception_operator'), `ineligible listed ${o.userId}`);
          const ids = owners.map((o: any) => o.userId); check(!ids.includes(ACT.pickup) && !ids.includes(ACT.rcc), 'pickup_staff/userOakRcc listed'); } },
      { id: 'J4.04', title: 'Owner -> pickup_staff user -> 422 OWNER_NOT_ELIGIBLE; userOakRcc -> 422 OWNER_NOT_ELIGIBLE; case unchanged', oracle: 'P2-059a (OWNER_NOT_ELIGIBLE; userOakRcc not eligible)',
        fn: async (c) => { const v = await exVersion();
          const r1 = c.note('owner pickup', await post(ex('/owner'), ACT.admin, { expectedVersion: v, ownerUserId: ACT.pickup, reason: 'P2-091 synthetic' })); expectStatus(r1, 422, 'OWNER_NOT_ELIGIBLE');
          const r2 = c.note('owner rcc', await post(ex('/owner'), ACT.admin, { expectedVersion: v, ownerUserId: ACT.rcc, reason: 'P2-091 synthetic' })); expectStatus(r2, 422, 'OWNER_NOT_ELIGIBLE');
          const g = await get(ex(), ACT.admin); check(g.body.version === v && g.body.ownerUserId == null, 'case changed by refused owner change'); } },
      { id: 'J4.05', title: 'Owner route by rcc_operator -> 403 ROLE_DENIED (owner change is admin/exception_operator only)', oracle: 'P2-059a owner route roles',
        fn: async (c) => { const r = c.note('rcc owner', await post(ex('/owner'), ACT.rcc, { expectedVersion: await exVersion(), ownerUserId: ACT.admin, reason: 'P2-091 synthetic' })); expectStatus(r, 403, 'ROLE_DENIED'); } },
      { id: 'J4.06', title: 'school_admin grants exception_operator to the verifier via POST /v1/memberships (throwaway DB) -> 200; eligible-owners now lists them', oracle: 'OpenAPI createMembership (VERSION_REQUIRED pattern); P2-059a',
        fn: async (c) => { const body = { userId: ACT.verifier, role: 'exception_operator', reason: 'P2-091 synthetic grant (throwaway DB)' };
          const r0 = c.note('no version', await post('/v1/memberships', ACT.admin, body)); expectStatus(r0, 409, 'VERSION_REQUIRED');
          const r = c.note('grant', await post('/v1/memberships', ACT.admin, { ...body, expectedVersion: 1 })); expectStatus(r, 200);
          check(JSON.stringify(r.body).includes('exception_operator'), 'role not granted');
          const e = await get(ex('/eligible-owners'), ACT.admin); check((e.body.eligibleOwners ?? []).some((o: any) => o.userId === ACT.verifier), 'verifier not eligible after grant'); } },
      { id: 'J4.07', title: 'Admin assigns owner = exception_operator -> 200 (grants nothing); same owner again -> 409 OWNER_UNCHANGED', oracle: 'P2-059a (grantsRoles/grantsReleaseAuthority false; OWNER_UNCHANGED)',
        fn: async (c) => { const r = c.note('assign', await post(ex('/owner'), ACT.admin, { expectedVersion: await exVersion(), ownerUserId: ACT.verifier, reason: 'P2-091 assign' })); expectStatus(r, 200);
          const flat = JSON.stringify(r.body); check(!/"grantsRoles":true|"grantsReleaseAuthority":true/.test(flat), 'ownership granted something');
          const r2 = c.note('same', await post(ex('/owner'), ACT.admin, { expectedVersion: await exVersion(), ownerUserId: ACT.verifier, reason: 'P2-091 again' })); expectStatus(r2, 409, 'OWNER_UNCHANGED'); } },
      { id: 'J4.08', title: 'Secondary review: proposal (owner/exception_operator) 201 authorizesResolution false; self-approval 403 SELF_APPROVAL_FORBIDDEN; classroom_staff 403 ROLE_DENIED', oracle: 'OpenAPI resolution-proposals / secondary-approvals (B1)',
        fn: async (c) => { const p = c.note('propose', await post(ex('/resolution-proposals'), ACT.verifier, { expectedVersion: await exVersion(), proposedResolution: 'retain_missing_student' }));
          expectStatus(p, 201); st.proposalId = p.body.proposal.proposalId; check(p.body.proposal.authorizesResolution === false, 'proposal authorizes resolution');
          const v = await exVersion();
          const s = c.note('self', await post(ex('/secondary-approvals'), ACT.verifier, { expectedVersion: v, proposalId: st.proposalId })); expectStatus(s, 403, 'SELF_APPROVAL_FORBIDDEN');
          const t = c.note('teacher', await post(ex('/secondary-approvals'), ACT.teacher, { expectedVersion: v, proposalId: st.proposalId })); expectStatus(t, 403, 'ROLE_DENIED'); } },
      { id: 'J4.09', title: 'Independent approval by school_admin -> 201 valid; secondary-review approvedForCurrentRevision true, authorizesResolution false', oracle: 'OpenAPI secondary-approvals/secondary-review',
        fn: async (c) => { const a = c.note('approve', await post(ex('/secondary-approvals'), ACT.admin, { expectedVersion: await exVersion(), proposalId: st.proposalId })); expectStatus(a, 201);
          const r = c.note('review', await get(ex('/secondary-review'), ACT.rcc)); expectStatus(r, 200);
          check(r.body.approvedForCurrentRevision === true, `approvedForCurrentRevision ${r.body.approvedForCurrentRevision}`); check(r.body.authorizesResolution === false, 'authorizesResolution'); } },
      { id: 'J4.10', title: 'Ownership change invalidates the approval (row kept, valid false)', oracle: 'P2-059a "Any ownership change invalidates ... approvals ... stay in history as invalidated"',
        fn: async (c) => { const r = c.note('reassign', await post(ex('/owner'), ACT.admin, { expectedVersion: await exVersion(), ownerUserId: ACT.admin, reason: 'P2-091 reassign' })); expectStatus(r, 200);
          const s = c.note('review', await get(ex('/secondary-review'), ACT.rcc)); expectStatus(s, 200);
          check(s.body.approvedForCurrentRevision === false, `approvedForCurrentRevision ${s.body.approvedForCurrentRevision}`);
          const approvals = findAll(s.body, (o) => typeof o.approvalId === 'string'); check(approvals.length >= 1 && approvals.every((x) => x.valid === false), 'approval not kept as invalidated'); } },
      { id: 'J4.11', title: 'Close refusals: rcc_operator 403 ROLE_DENIED; no expectedVersion 409 VERSION_REQUIRED; no ack 409 ACKNOWLEDGEMENT_INCOMPLETE; session unchanged', oracle: 'OpenAPI closeSession (role, version, acknowledgements)',
        fn: async (c) => {
          // P2-131a7 handoff §14.6 item 1: settle the provisioned roster (ADR-014 R2) through product routes so the
          // "no ack" refusal reaches step 6 ACKNOWLEDGEMENT_INCOMPLETE instead of step 3 DISPOSITION_INCOMPLETE.
          const dl = await get(`/v1/dismissals?sessionId=${st.sessionId}`, ACT.teacher, OAK, 'teacher dismissals'); expectStatus(dl, 200);
          const rows = findAll(dl.body, (o) => typeof o.studentId === 'string' && typeof o.state === 'string' && ('dismissalId' in o || 'id' in o));
          check(rows.length >= 1, 'no provisioned dismissal rows listed');
          let settled = 0;
          for (const row of rows) {
            if (row.state !== 'expected') continue;
            const m = c.note(`mark-absent ${row.studentId}`, await post(`/v1/dismissals/${row.dismissalId ?? row.id}/mark-absent`, ACT.teacher, { expectedVersion: Number(row.version) }));
            expectStatus(m, 200); settled++;
          }
          const s0 = await sesVersion(); const rep = randomUUID(); st.rep = rep;
          const r1 = c.note('rcc close', await post(`/v1/sessions/${st.sessionId}/close`, ACT.rcc, { expectedVersion: s0.version, reconciliationReportId: rep, unresolvedCaseAcknowledgements: ack() })); expectStatus(r1, 403, 'ROLE_DENIED');
          const r2 = c.note('no version', await post(`/v1/sessions/${st.sessionId}/close`, ACT.admin, { reconciliationReportId: rep, unresolvedCaseAcknowledgements: ack() })); expectStatus(r2, 409, 'VERSION_REQUIRED');
          const r3 = c.note('no ack', await post(`/v1/sessions/${st.sessionId}/close`, ACT.admin, { expectedVersion: s0.version, reconciliationReportId: rep, unresolvedCaseAcknowledgements: [] })); expectStatus(r3, 409, 'ACKNOWLEDGEMENT_INCOMPLETE');
          const s1 = await sesVersion(); check(s1.status === s0.status && s1.version === s0.version, 'session changed by refused close'); } },
      { id: 'J4.12', title: 'Close with acknowledgement -> 200 closed; immutable report; case stays open; holds not cleared', oracle: 'OpenAPI closeSession (acknowledgement effects; result)',
        fn: async (c) => { const s0 = await sesVersion();
          const r = c.note('close', await post(`/v1/sessions/${st.sessionId}/close`, ACT.admin, { expectedVersion: s0.version, reconciliationReportId: st.rep, unresolvedCaseAcknowledgements: ack() }));
          expectStatus(r, 200); check(r.body.session.status === 'closed', `status ${r.body.session.status}`); st.report1 = r.body.closureReport.closureReportId;
          check(r.body.closureReport.immutable === true && r.body.closureReport.clearsHolds === false && r.body.closureReport.marksCollected === false, 'closure report flags');
          const e = await get(ex(), ACT.admin); check(['open', 'in_progress', 'pending_secondary', 'deferred'].includes(e.body.status), `case status after close ${e.body.status}`); } },
      { id: 'J4.13', title: 'After close: owner change 409 SESSION_CLOSED; second close 409 ALREADY_CLOSED', oracle: 'P2-059a SESSION_CLOSED; OpenAPI closeSession ALREADY_CLOSED',
        fn: async (c) => { const r = c.note('owner closed', await post(ex('/owner'), ACT.admin, { expectedVersion: await exVersion(), ownerUserId: ACT.verifier, reason: 'P2-091' })); expectStatus(r, 409, 'SESSION_CLOSED');
          const s = await sesVersion(); const r2 = c.note('close again', await post(`/v1/sessions/${st.sessionId}/close`, ACT.admin, { expectedVersion: s.version, reconciliationReportId: st.rep, unresolvedCaseAcknowledgements: ack() })); expectStatus(r2, 409, 'ALREADY_CLOSED'); } },
      { id: 'J4.14', title: 'Reopen: rcc 403 ROLE_DENIED; admin 200 reopened with consts (no replay/restore/handoff change; report unchanged)', oracle: 'OpenAPI reopenSession consts',
        fn: async (c) => { const s = await sesVersion();
          const r1 = c.note('rcc reopen', await post(`/v1/sessions/${st.sessionId}/reopen`, ACT.rcc, { expectedVersion: s.version, reason: 'P2-091' })); expectStatus(r1, 403, 'ROLE_DENIED');
          const r = c.note('reopen', await post(`/v1/sessions/${st.sessionId}/reopen`, ACT.admin, { expectedVersion: s.version, reason: 'Reconciliation found a late correction' })); expectStatus(r, 200);
          const b = r.body; const flat = { ...b, ...(b.session ?? {}) };
          check(b.replaysCommands === false && b.restoresConsumedAuthorizations === false && b.changesHandoffStatus === false && b.closureReportUnchanged === true, `consts ${JSON.stringify(b).slice(0, 300)}`);
          check((b.session?.status ?? flat.status) === 'reopened', 'status reopened'); check((b.closureReportId ?? b.session?.closureReportId) === st.report1, 'closureReportId should be the report being reopened'); } },
      { id: 'J4.15', title: 'Reopen again -> 409 NOT_CLOSED; second close -> 200 with a NEW closureReportId', oracle: 'OpenAPI reopen NOT_CLOSED; close of reopened session inserts another report',
        fn: async (c) => { let s = await sesVersion();
          const r1 = c.note('reopen again', await post(`/v1/sessions/${st.sessionId}/reopen`, ACT.admin, { expectedVersion: s.version, reason: 'Reconciliation found a late correction' })); expectStatus(r1, 409, 'NOT_CLOSED');
          s = await sesVersion(); const r = c.note('close 2', await post(`/v1/sessions/${st.sessionId}/close`, ACT.admin, { expectedVersion: s.version, reconciliationReportId: st.rep, unresolvedCaseAcknowledgements: ack() }));
          expectStatus(r, 200); check(r.body.closureReport.closureReportId !== st.report1, 'second close reused closureReportId'); } },
      { id: 'J4.16', title: 'Enhanced session with a ready student cannot close -> 409 DISPOSITION_INCOMPLETE|RECONCILIATION_INCOMPLETE; unchanged', oracle: 'OpenAPI closeSession preconditions', independent: true,
        fn: async (c) => { const r0 = await get('/v1/sessions', ACT.admin); const s = findAll(r0.body, (o) => o.sessionId === IDS.sessionOakEnhanced)[0];
          const r = c.note('close enhanced', await post(`/v1/sessions/${IDS.sessionOakEnhanced}/close`, ACT.admin, { expectedVersion: s.version, reconciliationReportId: randomUUID(), unresolvedCaseAcknowledgements: [] }));
          expectStatus(r, 409, ['DISPOSITION_INCOMPLETE', 'RECONCILIATION_INCOMPLETE']);
          const r1 = await get('/v1/sessions', ACT.admin); const s1 = findAll(r1.body, (o) => o.sessionId === IDS.sessionOakEnhanced)[0]; check(s1.version === s.version && s1.status === s.status, 'enhanced session changed'); } },
      { id: 'J4.17', title: 'Cross-school: Pine RCC with X-School-Id Oak -> 403 CROSS_SCHOOL_DENIED; with Pine header on Oak session snapshot -> 404; Oak visit reserve -> 404 NOT_FOUND', oracle: 'specs/12 tenant isolation; AMB-3/P2-088c cross-school reserve 404', independent: true,
        fn: async (c) => { const r1 = c.note('pine->oak header', await get(`/v1/sessions/${IDS.sessionOakEnhanced}/snapshot`, ACT.pineRcc, OAK)); expectStatus(r1, 403, 'CROSS_SCHOOL_DENIED');
          const r2 = c.note('pine header oak session', await get(`/v1/sessions/${IDS.sessionOakEnhanced}/snapshot`, ACT.pineRcc, PINE)); check(r2.status === 404, `snapshot cross-school ${r2.status} ${r2.body?.code}`);
          const r3 = c.note('pine reserve', await post(`/v1/visits/${IDS.visitOakEnhanced}/students/${IDS.studentJordan}/reserve-release`, ACT.pineRcc, { sessionId: IDS.sessionOakEnhanced, edgeEpoch: 1 }, { school: PINE }));
          expectStatus(r3, 404, 'NOT_FOUND'); } },
      { id: 'J4.18', title: 'Role boundaries: guardian snapshot 403; classroom_staff reserve 403 ROLE_DENIED; guardian handoff 403; pickup_staff audit-events 403', oracle: 'specs/18 role matrix; OpenAPI ROLE_DENIED', independent: true,
        fn: async (c) => { const r1 = c.note('guardian snap', await get(`/v1/sessions/${IDS.sessionOakEnhanced}/snapshot`, ACT.avery)); check(r1.status === 403, `guardian snapshot ${r1.status}`);
          const r2 = c.note('teacher reserve', await post(`/v1/visits/${IDS.visitOakEnhanced}/students/${IDS.studentJordan}/reserve-release`, ACT.teacher, { sessionId: IDS.sessionOakEnhanced, edgeEpoch: 1 })); expectStatus(r2, 403, 'ROLE_DENIED');
          const r3 = c.note('guardian handoff', await post(`/v1/dismissals/${IDS.dismissalJordanEnhanced}/handoff`, ACT.avery, { expectedVersion: 1, visitId: IDS.visitOakEnhanced })); check(r3.status === 403, `guardian handoff ${r3.status}`);
          const r4 = c.note('pickup audit', await get('/v1/audit-events', ACT.pickup)); check(r4.status === 403, `pickup_staff audit ${r4.status}`); } },
      { id: 'J4.19', title: 'Pickup-only actor retains a HELD student', oracle: 'specs/08 Hold/Retain', skip: 'OPEN-RETAIN-HELD (awaiting Chandra)' },
    ];
  },
};
