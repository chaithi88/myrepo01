/**
 * J7 — contract negative: stageBatch with a schema-invalid body (no studentIds) must be a 4xx, never a 500, and must write nothing.
 * Oracles: OpenAPI stageBatch (requestBody required, StageBatchRequest required: [studentIds]; 400/409 documented, no 5xx);
 * specs/13 error model (client errors are 4xx with a code). Fresh DB per journey.
 */
import { ACT, IDS, LANE, post } from '../lib/common.ts';
import { check, expectStatus, type StepDef } from '../lib/runner.ts';
import type { JourneyModule } from './types.ts';

const S = IDS.sessionOakEnhanced;
export const J7: JourneyModule = {
  id: 'J7', title: 'Contract negative: stageBatch without studentIds -> 4xx (not 500), nothing written',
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
      { id: 'J7.02', title: 'stageBatch {expectedVersion} WITHOUT studentIds -> 4xx with an error code (contract: studentIds required); batch state/version unchanged', oracle: 'OpenAPI StageBatchRequest required [studentIds]; stageBatch responses 400/409 (no 5xx); specs/13 error model',
        fn: async (c) => { const r = c.note('stage no studentIds', await post(`/v1/batches/${st.batchId}/stage`, ACT.rcc, { expectedVersion: Number(st.before?.version) }, { label: 'J7 stage without studentIds' }));
          const after = await batchRow(st.batchId);
          check(JSON.stringify(after) === JSON.stringify(st.before), `batch changed ${JSON.stringify(st.before)} -> ${JSON.stringify(after)}`);
          check(r.status >= 400 && r.status < 500 && typeof r.body?.code === 'string', `stageBatch without studentIds -> ${r.status} ${r.text.slice(0, 200)}`); } },
    ];
    return steps;
  },
};
