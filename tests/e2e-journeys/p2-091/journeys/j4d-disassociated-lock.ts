/**
 * J4D — lockBatch on a batch holding a DISASSOCIATED visit (Backend P2-099, main c1ff2c8).
 * Oracles: evidence/handoffs/TASK-P2-099.md Part 2 ("lockBatch now calls the same assertBatchHasNoDisassociatedVisit
 * as stageBatch ... 409 VISIT_DISASSOCIATED ... Refusal writes nothing"); OpenAPI createBatch/stageBatch P2-041e
 * ("a visit that has a recorded disassociation is not batchable: 409 VISIT_DISASSOCIATED ... The visit state is not
 * changed"); OpenAPI resolveVisit P2-041b (unknown:true with no selectedVehicleId records a disassociation; response
 * disassociated:true). A batched visit cannot be resolved via the API (409 INVALID_TRANSITION), so the batch-holds-a-
 * disassociated-visit state is a DB fixture (documented limitation, same as the Backend P2-099 test). NOTE: OpenAPI lockBatch's 409 description does not (yet) list VISIT_DISASSOCIATED — reported
 * as contract drift (owner Architect), the step oracle is the P2-099 handoff + the P2-041e batching rule.
 */
import { ACT, IDS, LANE, findAll, get, post, randomUUID } from '../lib/common.ts';
import { check, expectStatus } from '../lib/runner.ts';
import type { JourneyModule } from './types.ts';

const S = IDS.sessionOakEnhanced;

export const J4D: JourneyModule = {
  id: 'J4D', title: 'lockBatch refuses a batch holding a disassociated visit (P2-099): 409 VISIT_DISASSOCIATED, nothing written',
  steps: (ctx) => {
    const st: Record<string, any> = {};
    const batchRow = async (id: string) => ctx.db.get<{ state: string; version: number }>(`SELECT state, version FROM batch WHERE id = ?`, [id]);
    const counts = async () => {
      const q = async (sql: string, p: unknown[]) => Number((await ctx.db.get<{ n: string | number }>(sql, p as never))?.n ?? 0);
      return { batchVisits: await q(`SELECT COUNT(*) AS n FROM batch_visit WHERE batch_id = ?`, [st.batchId]),
        audit: await q(`SELECT COUNT(*) AS n FROM audit_event WHERE school_id = ?`, [IDS.schoolOak]) };
    };
    return [
      { id: 'J4D.01', title: 'RCC creates a queued visit (Riley, vehicle) and a forming batch holding it -> 201/201', oracle: 'OpenAPI createVisit / createBatch',
        fn: async (c) => { const v = c.note('create visit', await post('/v1/visits', ACT.rcc, { sessionId: S, laneId: LANE, vehicleId: IDS.vehicleOak, studentIds: [IDS.studentRiley], queueImmediately: true }, { label: 'J4D create visit' }));
          expectStatus(v, 201, undefined, 'POST /v1/visits'); st.visitId = v.body.visitId ?? v.body.visit?.visitId; st.visitVersion = Number(v.body.version ?? v.body.visit?.version);
          const b = c.note('create batch', await post('/v1/batches', ACT.rcc, { sessionId: S, laneId: LANE, visitIds: [st.visitId] }, { label: 'J4D create batch' }));
          check(b.status === 201 || b.status === 200, `POST /v1/batches ${b.status} ${b.text.slice(0, 200)}`); st.batchId = b.body.batchId ?? b.body.batch?.batchId;
          const row = await batchRow(st.batchId); check(row, 'batch row'); st.b0 = row; } },
      { id: 'J4D.02', title: 'Fixture: record a disassociation for the batched visit (DB; the public resolve route refuses a batched visit with 409 INVALID_TRANSITION, so this state predates the record exactly as in the P2-099 test)', oracle: 'TASK-P2-099 Part 2 ("a forming batch with a disassociated visit ... predates the record"); OpenAPI resolveVisit P2-041b (what a disassociation record is)',
        fn: async () => { const v = await ctx.db.get<{ version: number; vehicle_id: string | null }>(`SELECT version, vehicle_id FROM vehicle_visit WHERE id = ?`, [st.visitId]); check(v, 'visit row');
          await ctx.db.run(`INSERT INTO visit_disassociation (id, tenant_id, school_id, session_id, visit_id, actor_id, prior_vehicle_id, prior_family_id, visit_version) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
            [randomUUID(), IDS.tenant, IDS.schoolOak, S, st.visitId, ACT.rcc, v!.vehicle_id, Number(v!.version)]);
          st.c0 = await counts(); st.b1 = await batchRow(st.batchId); check(st.b1?.state === st.b0.state, 'batch moved'); } },
      { id: 'J4D.03', title: 'LOCK the batch -> 409 VISIT_DISASSOCIATED; batch state/version, batch_visit and audit unchanged', oracle: 'TASK-P2-099 Part 2 (lockBatch disassociation check; "Refusal writes nothing"); OpenAPI P2-041e batching rule',
        fn: async (c) => { st.lockKey = `p2091-j4d-lock-${randomUUID()}`;
          const r = c.note('lock', await post(`/v1/batches/${st.batchId}/lock`, ACT.rcc, { expectedVersion: Number(st.b1.version), physicalOrderConfirmed: true }, { idem: st.lockKey, label: 'J4D lock (disassociated)' }));
          expectStatus(r, 409, 'VISIT_DISASSOCIATED', 'lockBatch');
          const b = await batchRow(st.batchId); check(b?.state === st.b1.state && Number(b?.version) === Number(st.b1.version), `batch changed: ${JSON.stringify(st.b1)} -> ${JSON.stringify(b)}`);
          const n = await counts(); check(JSON.stringify(n) === JSON.stringify(st.c0), `writes on refusal: ${JSON.stringify(st.c0)} -> ${JSON.stringify(n)}`); } },
      { id: 'J4D.04', title: 'Same Idempotency-Key retry -> still 409 VISIT_DISASSOCIATED, nothing written', oracle: 'TASK-P2-099 Part 2 ("same-key retry still 409")',
        fn: async (c) => { const r = c.note('lock retry', await post(`/v1/batches/${st.batchId}/lock`, ACT.rcc, { expectedVersion: Number(st.b1.version), physicalOrderConfirmed: true }, { idem: st.lockKey, label: 'J4D lock retry' }));
          expectStatus(r, 409, 'VISIT_DISASSOCIATED', 'lockBatch retry');
          const b = await batchRow(st.batchId); check(b?.state === st.b1.state && Number(b?.version) === Number(st.b1.version), 'batch changed on retry');
          check(JSON.stringify(await counts()) === JSON.stringify(st.c0), 'writes on retry'); } },
      { id: 'J4D.05', title: 'Stale expectedVersion on the same batch -> still 409 VISIT_DISASSOCIATED (disassociation check precedes version/transition)', oracle: 'TASK-P2-099 Part 2 order: scoped lookup -> disassociation -> session/version/transition', independent: true,
        fn: async (c) => { const r = c.note('lock stale', await post(`/v1/batches/${st.batchId}/lock`, ACT.rcc, { expectedVersion: Number(st.b1.version) + 7, physicalOrderConfirmed: true }, { label: 'J4D lock stale version' }));
          expectStatus(r, 409, 'VISIT_DISASSOCIATED', 'lockBatch stale version'); } },
      { id: 'J4D.06', title: 'Public-API disassociation: un-queued (detected/needs_resolution, specs 03 l.5) visit -> resolve unknown:true -> 200 disassociated:true; createBatch with it -> 409 VISIT_DISASSOCIATED, visit state unchanged', oracle: 'OpenAPI resolveVisit P2-041b; createBatch P2-041e ("not batchable: 409 VISIT_DISASSOCIATED ... The visit state is not changed")', independent: true,
        fn: async (c) => { const v = c.note('create visit B', await post('/v1/visits', ACT.rcc, { sessionId: S, laneId: LANE, vehicleId: IDS.vehicleOak, studentIds: [IDS.studentBob], queueImmediately: false }, { label: 'J4D create visit B' }));
          expectStatus(v, 201, undefined, 'POST /v1/visits B'); const vb = v.body.visitId ?? v.body.visit?.visitId;
          const row = await ctx.db.get<{ version: number }>(`SELECT version FROM vehicle_visit WHERE id = ?`, [vb]);
          const r = c.note('resolve unknown', await post(`/v1/visits/${vb}/resolve`, ACT.rcc, { expectedVersion: Number(row?.version), unknown: true, reason: 'P2-091 synthetic false observation' }, { label: 'J4D resolve unknown' }));
          expectStatus(r, 200, undefined, 'resolveVisit'); check(r.body.disassociated === true && r.body.disassociation, `disassociated=${r.body.disassociation}`);
          const before = await ctx.db.get<{ state: string; version: number }>(`SELECT state, version FROM vehicle_visit WHERE id = ?`, [vb]);
          const b = c.note('create batch B', await post('/v1/batches', ACT.rcc, { sessionId: S, laneId: LANE, visitIds: [vb] }, { label: 'J4D create batch (disassociated)' }));
          expectStatus(b, 409, 'VISIT_DISASSOCIATED', 'createBatch');
          const after = await ctx.db.get<{ state: string; version: number }>(`SELECT state, version FROM vehicle_visit WHERE id = ?`, [vb]);
          check(JSON.stringify(before) === JSON.stringify(after), `visit changed ${JSON.stringify(before)} -> ${JSON.stringify(after)}`); } },
    ];
  },
};
