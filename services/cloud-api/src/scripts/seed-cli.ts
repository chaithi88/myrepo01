import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openCloudDb, type DbClient } from '../db/client.js';
import { seedSyntheticFixture } from '../db/seed.js';
import { IDS } from '../db/ids.js';
import { mintSyntheticToken } from '../auth/syntheticToken.js';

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
console.log('\n--- Signed synthetic demo tokens (AUTH_MODE=signed-synthetic; LOCAL ONLY) ---');
const sampleUsers = [
  ['userOakRcc', IDS.userOakRcc],
  ['userOakGuardianAvery', IDS.userOakGuardianAvery],
  ['userOakAdmin', IDS.userOakAdmin],
];
for (const [label, id] of sampleUsers) {
  if (!id) continue;
  const token = mintSyntheticToken(id);
  console.log(`${label}: Bearer ${token.slice(0, 48)}...`);
}
console.log('Full mint: npm run mint-token -w @rideguard/cloud-api -- --sub <app_user_id>');
console.log('INSECURE default HMAC used unless SYNTHETIC_AUTH_HMAC_SECRET is set.');
await db.close();
