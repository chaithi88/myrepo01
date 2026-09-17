import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openCloudDb, type DbClient } from '../db/client.js';
import { seedSyntheticFixture } from '../db/seed.js';
import { IDS } from '../db/ids.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../../../..');

const dbPath =
  process.env.CLOUD_SQLITE_PATH ??
  path.join(REPO_ROOT, 'services/cloud-api/data/rideguard-local.sqlite');

const db = await openCloudDb({
  filePath: dbPath,
  reset: true,
  seed: seedSyntheticFixture,
});

console.log('Seeded synthetic two-school fixture at', dbPath);
console.log(JSON.stringify(IDS, null, 2));
await db.close();
