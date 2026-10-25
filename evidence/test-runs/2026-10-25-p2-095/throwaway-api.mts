/**
 * P2-095 throwaway cloud-api (built from this worktree's services/cloud-api at base f720621).
 * sql.js IN-MEMORY, synthetic seed only; optional SCHOOL_TZ override for the Oakridge (synthetic)
 * school row. Never the demo DB. Run from services/cloud-api:
 *   PORT=4195 [SCHOOL_TZ=America/New_York] npx tsx ../../evidence/test-runs/2026-10-25-p2-095/throwaway-api.mts
 */
import { openCloudDb } from '../../../services/cloud-api/src/db/client.ts';
import { seedSyntheticFixture } from '../../../services/cloud-api/src/db/seed.ts';
import { IDS } from '../../../services/cloud-api/src/db/ids.ts';
import { buildApp } from '../../../services/cloud-api/src/app.ts';

const port = Number(process.env.PORT);
if (!port || port === 4000 || port === 3003) throw new Error('temp port required');
const db = await openCloudDb({ driver: 'sqljs', filePath: null, seed: seedSyntheticFixture });
if (process.env.SCHOOL_TZ) {
  await db.run(`UPDATE school SET timezone = ? WHERE id = ?`, [process.env.SCHOOL_TZ, IDS.schoolOak]);
}
const app = await buildApp(db);
await app.listen({ port, host: '127.0.0.1' });
console.log(`throwaway cloud-api :${port} (sqljs in-memory) school tz=${process.env.SCHOOL_TZ ?? '(seed)'}`);
