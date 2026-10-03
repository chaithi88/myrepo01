import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openCloudDb } from '../db/client.js';
import { resetSyntheticData, seedSyntheticFixture } from '../db/seed.js';
import { IDS } from '../db/ids.js';
import { mintSyntheticToken } from '../auth/syntheticToken.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../../../..');
const force = process.argv.includes('--force');

const dbPath =
  process.env.CLOUD_SQLITE_PATH ??
  path.join(REPO_ROOT, 'services/cloud-api/data/rideguard-local.sqlite');

const pgliteDataDir = path.join(REPO_ROOT, 'infra/pglite/data/rideguard_cloud');

/** Redact user:pass in a postgres URL → `***` (local operator logs). */
function redactDatabaseUrl(url: string): string {
  return url.replace(/\/\/[^/?#]*@/, '//***@');
}

function inferCliDriver(): 'sqljs' | 'pglite' | 'pg' {
  const envDriver = process.env.CLOUD_DB_DRIVER?.toLowerCase();
  if (envDriver === 'pglite' || envDriver === 'sqljs' || envDriver === 'pg') {
    return envDriver;
  }
  const url = process.env.CLOUD_DATABASE_URL ?? '';
  if (url.startsWith('postgresql://') || url.startsWith('postgres://')) return 'pg';
  if (url.startsWith('pglite://')) return 'pglite';
  return 'sqljs';
}

const inferred = inferCliDriver();

// Honors CLOUD_DB_DRIVER / CLOUD_DATABASE_URL / CLOUD_SQLITE_PATH (same as index.ts).
// Default sql.js CLI path: recreate the sqlite file so seed always lands (legacy).
// pg / pglite: never drop schema here; use --force + resetSyntheticData for sticky TCP reseeds.
const db = await openCloudDb({
  filePath: dbPath,
  reset: inferred === 'sqljs',
});

console.log(`Seed driver: ${db.driver}`);
if (db.driver === 'sqljs') {
  console.log(`Seed target (sqljs file): ${dbPath}`);
} else if (db.driver === 'pg') {
  const raw = process.env.CLOUD_DATABASE_URL ?? '';
  console.log(`Seed target (pg URL): ${redactDatabaseUrl(raw)}`);
} else if (db.driver === 'pglite') {
  console.log(`Seed target (pglite data dir): ${pgliteDataDir}`);
}

if (force) {
  if (db.driver === 'sqljs') {
    // File already wiped via reset:true above.
    console.log('`--force`: sqljs file reset (schema reapplied; ready to seed)');
  } else {
    console.log('`--force`: wiping synthetic rows (truncate/delete; schema kept)');
    await resetSyntheticData(db);
  }
}

const seeded = await seedSyntheticFixture(db);
if (!seeded) {
  console.log('seed skipped: tenant already present (pass --force to reseed)');
} else {
  console.log('Seeded synthetic two-school fixture');
}

console.log(JSON.stringify(IDS, null, 2));
console.log('\n--- Signed synthetic demo tokens (AUTH_MODE=signed-synthetic; LOCAL ONLY) ---');
const sampleUsers = [
  ['userOakRcc', IDS.userOakRcc],
  ['userOakGuardianAvery', IDS.userOakGuardianAvery],
  ['userOakAdmin', IDS.userOakAdmin],
  ['userOakExceptionCover', IDS.userOakExceptionCover],
];
for (const [label, id] of sampleUsers) {
  if (!id) continue;
  const token = mintSyntheticToken(id);
  console.log(`${label}: Bearer ${token.slice(0, 48)}...`);
}
console.log('Full mint: npm run mint-token -w @rideguard/cloud-api -- --sub <app_user_id>');
console.log('INSECURE default HMAC used unless SYNTHETIC_AUTH_HMAC_SECRET is set.');
await db.close();
