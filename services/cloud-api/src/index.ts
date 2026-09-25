import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openCloudDb, type DbClient } from './db/client.js';
import { seedSyntheticFixture } from './db/seed.js';
import { buildApp } from './app.js';
import { getAuthMode, getSyntheticAudience } from './auth/syntheticToken.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../../..');

async function main() {
  const port = Number(process.env.PORT ?? 4000);
  const host = process.env.HOST ?? '127.0.0.1';
  const dbPath =
    process.env.CLOUD_SQLITE_PATH ??
    path.join(REPO_ROOT, 'services/cloud-api/data/rideguard-local.sqlite');

  const db = await openCloudDb({
    filePath: dbPath,
    seed: seedSyntheticFixture,
  });

  const app = await buildApp(db);
  await app.listen({ port, host });
  console.log(`RideGuard cloud-api listening on http://${host}:${port}`);
  console.log(`Persistence driver: ${db.driver}`);
  if (db.driver === 'sqljs') console.log(`SQLite file: ${dbPath}`);
  console.log(`Synthetic auth mode: ${getAuthMode()} (AUD=${getSyntheticAudience()})`);
  console.log('Mint tokens: npm run mint-token -w @rideguard/cloud-api -- --sub <app_user_id>');
  console.log('Header: Authorization: Bearer <signed-synthetic-jwt> + X-School-Id');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
