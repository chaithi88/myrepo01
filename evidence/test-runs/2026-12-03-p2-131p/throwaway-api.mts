// P2-131p throwaway cloud-api: sql.js IN-MEMORY + synthetic seed, temp port only (never 3003/4000/5432).
import { openCloudDb } from '../../../services/cloud-api/src/db/client.ts';
import { seedSyntheticFixture } from '../../../services/cloud-api/src/db/seed.ts';
import { buildApp } from '../../../services/cloud-api/src/app.ts';
const port = Number(process.env.PORT);
if (!port || [3003, 4000, 5432].includes(port)) throw new Error('temp port required');
const db = await openCloudDb({ driver: 'sqljs', filePath: null, seed: seedSyntheticFixture });
const app = await buildApp(db);
await app.listen({ port, host: '127.0.0.1' });
console.log(JSON.stringify({ port, driver: 'sqljs-memory' }));
