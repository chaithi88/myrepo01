/**
 * J7 — contract negative: stageBatch with a schema-invalid body (no studentIds / empty studentIds) is 422 VALIDATION and writes nothing.
 * Oracles: Architect P2-097g contract 11e0899 (StageBatchRequest.studentIds required, minItems 1, uniqueItems; 422 VALIDATION with
 * ErrorBody; on main after 050d719, Backend P2-103 implements it); OpenAPI stageBatch;
 * specs/13 error model (client errors are 4xx with a code). Fresh DB per journey.
 */
import { ACT, IDS, LANE, post } from '../lib/common.ts';
import { check, expectStatus, type StepDef } from '../lib/runner.ts';
import type { JourneyModule } from './types.ts';

const S = IDS.sessionOakEnhanced;
export const J7: JourneyModule = {
  id: 'J7', title: 'Contract negative: stageBatch without / with empty studentIds -> 422 VALIDATION, nothing written',
  steps: (ctx) => {
    const st: Record<string, any> = {};
    const batchRow = async (id: string) => ctx.db.get<{ state: string; version: number }>(`SELECT state, version FROM batch WHERE id = ?`, [id]);
    const steps: StepDef[] = [
      { id: 'J7.01', title: 'RCC: visit (Riley) -> createBatch -> lockBatch -> 200 locked', oracle: 'OpenAPI createVisit/createBatch/lockBatch',
        fn: async (c) => { const v = c.note('visit', await post('/v1/visits', ACT.rcc, { sessionId: S, laneId: LANE, vehicleId: IDS.vehicleOak, studentIds: [IDS.studentRiley], queueImmediately: true }, { label: 'J7 visit' }));
          expectStatus(v, 201, undefined, 'createVisit'); const visitId = v.body.visitId ?? v.body.visit?.visitId;
          const b = c.note('batch', await post('/v1/batches', ACT.rcc, { sessionId: S, laneId: LANE, visitIds: [visitId] }, { label: 'J7 batch' }));
          check(b.status === 201 || b.status === 200, `createBatch ${b.status}`); st.batchId = b.body.batchId ?? b.body.batch?.batchId;
          const l = c.note('lock', await post(`/v1/batches/${st.batchId}/lock`, ACT.rcc, { expectedVersion: Number(b.body.version ?? b.body.batch?.version ?? 1), physicalOrderConfirmed: true }, { label: 'J7 lock' }));
          expectStatus(l, 200, undefined, 'lockBatch'); st.before = await batchRow(st.batchId); } },
      { id: 'J7.02', title: 'stageBatch {expectedVersion} WITHOUT studentIds -> 422 VALIDATION; batch state/version unchanged', oracle: 'P2-097g contract 11e0899 (studentIds required -> 422 VALIDATION, ErrorBody); OpenAPI StageBatchRequest; specs/13 error model',
        fn: async (c) => { const r = c.note('stage no studentIds', await post(`/v1/batches/${st.batchId}/stage`, ACT.rcc, { expectedVersion: Number(st.before?.version) }, { label: 'J7 stage without studentIds' }));
          const after = await batchRow(st.batchId);
          check(JSON.stringify(after) === JSON.stringify(st.before), `batch changed ${JSON.stringify(st.before)} -> ${JSON.stringify(after)}`);
          check(r.status === 422 && r.body?.code === 'VALIDATION', `stageBatch without studentIds -> ${r.status} ${r.text.slice(0, 200)} (want 422 VALIDATION)`); } },
      { id: 'J7.03', title: 'stageBatch {expectedVersion, studentIds: []} -> 422 VALIDATION (minItems 1); batch state/version unchanged', oracle: 'P2-097g contract 11e0899 (StageBatchRequest.studentIds minItems 1 -> 422 VALIDATION; "[] gives 200 with a write" is the documented server gap until P2-103)', independent: true,
        fn: async (c) => { check(st.batchId, 'no batch from J7.01'); st.before = await batchRow(st.batchId); const r = c.note('stage empty studentIds', await post(`/v1/batches/${st.batchId}/stage`, ACT.rcc, { expectedVersion: Number(st.before?.version), studentIds: [] }, { label: 'J7 stage empty studentIds' }));
          const after = await batchRow(st.batchId);
          check(JSON.stringify(after) === JSON.stringify(st.before), `batch changed ${JSON.stringify(st.before)} -> ${JSON.stringify(after)}`);
          check(r.status === 422 && r.body?.code === 'VALIDATION', `stageBatch with studentIds [] -> ${r.status} ${r.text.slice(0, 200)} (want 422 VALIDATION)`); } },
    ];
    return steps;
  },
};
