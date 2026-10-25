/**
 * J3 — Cancelling a real PENDING pickup-plan change request leaves the live plan unchanged.
 * Oracles: OpenAPI cancelPickupPlanChangeRequest (P2-029: who/transitions/concurrency/audit),
 * createPickupPlanChangeRequest (bus or past cutoff -> pending_school_review, no silent mutate),
 * decidePickupPlanChangeRequest (loses to cancel with ALREADY_DECIDED), specs/09 ParentView plan.
 */
import { ACT, IDS, PINE, findAll, get, parentChild, post } from '../lib/common.ts';
import { check, expectStatus, ISO_DT } from '../lib/runner.ts';
import type { JourneyModule } from './types.ts';

const ST = IDS.studentJordan;
const planKey = (p: any) => JSON.stringify({ planId: p?.planId, method: p?.method, version: p?.version, windowStart: p?.windowStart ?? null, windowEnd: p?.windowEnd ?? null });

export const J3: JourneyModule = {
  id: 'J3', title: 'Cancel a real pending plan-change request; live pickup plan unchanged',
  steps: () => {
    const st: Record<string, any> = {};
    return [
      { id: 'J3.01', title: 'BEFORE reads: guardian plan detail + Parent Today pickup method + staff queue', oracle: 'OpenAPI getPickupPlan; specs/09',
        fn: async (c) => { const p = c.note('plan', await get(`/v1/pickup-plans/${ST}`, ACT.avery)); expectStatus(p, 200); check(p.body.plan, 'plan missing'); st.before = p.body.plan;
          const t = await parentChild(ACT.avery, ST); c.note('today', t.r); st.todayBefore = t.child; } },
      { id: 'J3.02', title: 'Create bus change request -> 201 pending_school_review; response plan unchanged', oracle: 'OpenAPI createPickupPlanChangeRequest (bus -> pending_school_review, live plan not mutated)',
        fn: async (c) => { const r = c.note('create', await post(`/v1/pickup-plans/${ST}/change-requests`, ACT.avery, { toMethod: 'bus', reason: 'P2-091 synthetic pending request' }, { label: 'create change request' }));
          expectStatus(r, 201); st.cr = r.body.changeRequest; check(st.cr.disposition === 'pending_school_review', `disposition ${st.cr.disposition}`);
          check(planKey(r.body.plan) === planKey(st.before), `plan mutated on create: ${planKey(r.body.plan)}`); } },
      { id: 'J3.03', title: 'During pending: plan detail still equals BEFORE; request listed for guardian and staff', oracle: 'OpenAPI listPickupPlanChangeRequests / listSchoolPickupPlanChangeRequests',
        fn: async (c) => { const p = c.note('plan', await get(`/v1/pickup-plans/${ST}`, ACT.avery)); check(planKey(p.body.plan) === planKey(st.before), 'plan changed while pending');
          const g = c.note('guardian list', await get(`/v1/pickup-plans/${ST}/change-requests`, ACT.avery)); expectStatus(g, 200);
          check(findAll(g.body, (o) => o.changeRequestId === st.cr.changeRequestId).length === 1, 'request not in guardian list');
          const s = c.note('staff list', await get(`/v1/pickup-plan-change-requests?studentId=${ST}`, ACT.rcc)); expectStatus(s, 200);
          check(findAll(s.body, (o) => o.changeRequestId === st.cr.changeRequestId).length === 1, 'request not in staff queue'); } },
      { id: 'J3.04', title: 'Boundaries: rcc_operator cancel 403 ROLE_DENIED; other (restricted) guardian 403 NOT_REQUEST_OWNER/RELATIONSHIP_REQUIRED/PERMISSION_DENIED or 409 PICKUP_RESTRICTED; Pine admin-school 404', oracle: 'OpenAPI cancel "Who" + 403/404 descriptions',
        fn: async (c) => { const id = st.cr.changeRequestId;
          const r1 = c.note('rcc', await post(`/v1/pickup-plan-change-requests/${id}/cancel`, ACT.rcc, { expectedVersion: st.cr.version })); expectStatus(r1, 403, 'ROLE_DENIED', 'rcc cancel');
          const r2 = c.note('casey', await post(`/v1/pickup-plan-change-requests/${id}/cancel`, ACT.casey, { expectedVersion: st.cr.version }));
          check((r2.status === 403 && ['NOT_REQUEST_OWNER', 'RELATIONSHIP_REQUIRED', 'PERMISSION_DENIED'].includes(r2.body?.code)) || (r2.status === 409 && r2.body?.code === 'PICKUP_RESTRICTED'), `other guardian cancel: ${r2.status} ${r2.body?.code}`);
          const r3 = c.note('pine', await post(`/v1/pickup-plan-change-requests/${id}/cancel`, ACT.pineRcc, { expectedVersion: st.cr.version }, { school: PINE }));
          check(r3.status === 404 || (r3.status === 403 && r3.body?.code === 'ROLE_DENIED'), `cross-school cancel ${r3.status} ${r3.body?.code}`); } },
      { id: 'J3.05', title: 'Stale expectedVersion -> 409 STALE_VERSION, nothing written', oracle: 'OpenAPI cancel concurrency (CAS on version)',
        fn: async (c) => { const r = c.note('stale', await post(`/v1/pickup-plan-change-requests/${st.cr.changeRequestId}/cancel`, ACT.avery, { expectedVersion: st.cr.version + 5 })); expectStatus(r, 409, 'STALE_VERSION'); } },
      { id: 'J3.06', title: 'Guardian cancels own pending request -> 200 cancelled; plan in response = BEFORE; reason kept, cancelReason stored, decidedBy = guardian', oracle: 'OpenAPI cancel transitions + audit fields',
        fn: async (c) => { st.cancelKey = `p2091-j3-cancel-${Date.now()}`; st.cancelBody = { expectedVersion: st.cr.version, reason: 'P2-091 synthetic withdraw' };
          const r = c.note('cancel', await post(`/v1/pickup-plan-change-requests/${st.cr.changeRequestId}/cancel`, ACT.avery, st.cancelBody, { idem: st.cancelKey, label: 'guardian cancel' }));
          expectStatus(r, 200); const cr = r.body.changeRequest; st.cancelled = cr;
          check(cr.disposition === 'cancelled', `disposition ${cr.disposition}`); check(planKey(r.body.plan) === planKey(st.before), `plan in response ${planKey(r.body.plan)}`);
          check(cr.reason === 'P2-091 synthetic pending request', 'original reason replaced'); check(cr.cancelReason === 'P2-091 synthetic withdraw', `cancelReason ${cr.cancelReason}`);
          check(cr.decidedByUserId === ACT.avery, `decidedByUserId ${cr.decidedByUserId}`); check(typeof r.body.policyNote === 'string', 'policyNote'); } },
      { id: 'J3.07', title: 'Idempotency: same key + same body -> 200 replay; same key + different body -> 409 IDEMPOTENCY_CONFLICT', oracle: 'OpenAPI cancel ("Same Idempotency-Key + same body replays 200"; reuse with different body IDEMPOTENCY_CONFLICT)',
        fn: async (c) => { const r1 = c.note('replay', await post(`/v1/pickup-plan-change-requests/${st.cr.changeRequestId}/cancel`, ACT.avery, st.cancelBody, { idem: st.cancelKey })); expectStatus(r1, 200);
          const r2 = c.note('conflict', await post(`/v1/pickup-plan-change-requests/${st.cr.changeRequestId}/cancel`, ACT.avery, { ...st.cancelBody, reason: 'different' }, { idem: st.cancelKey })); expectStatus(r2, 409, 'IDEMPOTENCY_CONFLICT'); } },
      { id: 'J3.08', title: 'Terminal: cancel again -> 409 ALREADY_DECIDED; admin decide(approve) after cancel -> 409 ALREADY_DECIDED, plan not applied', oracle: 'OpenAPI cancel/decide (first writer wins)',
        fn: async (c) => { const r1 = c.note('cancel again', await post(`/v1/pickup-plan-change-requests/${st.cr.changeRequestId}/cancel`, ACT.avery, { expectedVersion: st.cr.version + 1 })); expectStatus(r1, 409, 'ALREADY_DECIDED');
          const r2 = c.note('decide', await post(`/v1/pickup-plan-change-requests/${st.cr.changeRequestId}/decide`, ACT.admin, { decision: 'approve', expectedVersion: st.cr.version + 1 })); expectStatus(r2, 409, 'ALREADY_DECIDED'); } },
      { id: 'J3.09', title: 'AFTER reads: plan detail identical to BEFORE (planId, method, version, window); Parent Today method unchanged; staff history shows cancelled', oracle: 'OpenAPI cancel ("Live pickup_plan.method is unchanged ... never applied"); specs/09',
        fn: async (c) => { const p = c.note('plan', await get(`/v1/pickup-plans/${ST}`, ACT.avery)); check(planKey(p.body.plan) === planKey(st.before), `after ${planKey(p.body.plan)} before ${planKey(st.before)}`);
          const t = await parentChild(ACT.avery, ST); c.note('today', t.r);
          const m = (o: any) => o?.pickupMethod ?? o?.plan?.method ?? o?.method; check(m(t.child) === m(st.todayBefore), `Today method ${m(t.child)} vs ${m(st.todayBefore)}`);
          const s = c.note('staff list', await get(`/v1/pickup-plan-change-requests?studentId=${ST}`, ACT.admin));
          const row = findAll(s.body, (o) => o.changeRequestId === st.cr.changeRequestId)[0]; check(row?.disposition === 'cancelled', `staff history ${row?.disposition}`); } },
      { id: 'J3.10', title: 'Change-request DTO createdAt/decidedAt are ISO date-time', oracle: 'OpenAPI PickupPlanChangeRequest (createdAt/decidedAt format date-time, UTC)', independent: true,
        fn: async () => { const bad: string[] = [];
          if (!ISO_DT.test(String(st.cr?.createdAt))) bad.push(`create.createdAt=${st.cr?.createdAt}`);
          if (st.cancelled && !ISO_DT.test(String(st.cancelled.decidedAt))) bad.push(`cancel.decidedAt=${st.cancelled.decidedAt}`);
          if (st.cancelled && !ISO_DT.test(String(st.cancelled.createdAt))) bad.push(`cancel.createdAt=${st.cancelled.createdAt}`);
          check(bad.length === 0, bad.join('; ')); } },
    ];
  },
};
