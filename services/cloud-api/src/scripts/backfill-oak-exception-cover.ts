import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openCloudDb } from '../db/client.js';

/**
 * P2-039: insert the P2-036b Oak exception-cover user on a sticky Postgres tenant.
 * Inserts only when the user/membership row is absent. Does not seed, wipe, or
 * grant exception_operator. Does not update userOakRcc.
 */
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../../../..');
const SQL_PATH = path.join(REPO_ROOT, 'database/backfill/p2_039_user_oak_exception_cover.sql');

const USER_ID = '33333333-3333-4333-8333-3333333333a6';
const MEMBERSHIP_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9';
const SCHOOL_OAK = '22222222-2222-4222-8222-222222222201';
const USER_OAK_RCC = '33333333-3333-4333-8333-333333333301';

function redactDatabaseUrl(url: string): string {
  return url.replace(/\/\/[^/?#]*@/, '//***@');
}

if (process.argv.includes('--force') || process.argv.includes('--reset')) {
  console.error('refusing --force/--reset. This backfill only inserts missing rows.');
  process.exit(1);
}

const url = process.env.CLOUD_DATABASE_URL ?? '';
const envDriver = process.env.CLOUD_DB_DRIVER?.toLowerCase();
const isPg =
  envDriver === 'pg' ||
  url.startsWith('postgresql://') ||
  url.startsWith('postgres://');
if (!isPg) {
  console.error(
    'backfill is Postgres-only. Set CLOUD_DATABASE_URL=postgresql://... (rideguard_cloud). Not applied.',
  );
  process.exit(1);
}

if (!fs.existsSync(SQL_PATH)) {
  console.error(`missing backfill SQL: ${SQL_PATH}`);
  process.exit(1);
}

const db = await openCloudDb({ migrate: false });
try {
  console.log(`Backfill driver: ${db.driver}`);
  console.log(`Backfill target: ${redactDatabaseUrl(url)}`);
  console.log(`SQL: ${SQL_PATH}`);
  if (db.driver !== 'pg') {
    throw new Error(`expected pg driver, got ${db.driver}`);
  }
  await db.exec(fs.readFileSync(SQL_PATH, 'utf8'));

  const cover = await db.get<{
    user_id: string;
    display_name: string;
    email: string | null;
    membership_id: string | null;
    version: number | null;
    roles: string[] | string | null;
  }>(
    `SELECT u.id AS user_id, u.display_name, u.email,
            m.id AS membership_id, m.version, m.roles
       FROM app_user u
       LEFT JOIN membership m
         ON m.user_id = u.id AND m.school_id = ?
      WHERE u.id = ?`,
    [SCHOOL_OAK, USER_ID],
  );
  const rcc = await db.get<{ roles: string[] | string }>(
    `SELECT roles FROM membership WHERE user_id = ? AND school_id = ?`,
    [USER_OAK_RCC, SCHOOL_OAK],
  );
  const roles = cover?.roles == null
    ? []
    : Array.isArray(cover.roles)
      ? cover.roles
      : String(cover.roles).replace(/[{}]/g, '').split(',').filter(Boolean);
  console.log(JSON.stringify({
    userId: cover?.user_id ?? null,
    displayName: cover?.display_name ?? null,
    email: cover?.email ?? null,
    membershipId: cover?.membership_id ?? null,
    expectedMembershipId: MEMBERSHIP_ID,
    version: cover?.version == null ? null : Number(cover.version),
    roles,
    exceptionOperator: roles.includes('exception_operator'),
    userOakRccRoles: rcc?.roles ?? null,
  }, null, 2));
  if (!cover?.membership_id) {
    console.error('backfill did not land a membership (tenant/school missing, or conflict on another row).');
    process.exit(1);
  }
  if (roles.includes('exception_operator')) {
    console.error('existing membership includes exception_operator. Backfill did not change it.');
    process.exit(2);
  }
  if (roles.length !== 1 || roles[0] !== 'pickup_staff') {
    console.error('membership roles are not exactly pickup_staff. Backfill did not change an existing row.');
    process.exit(2);
  }
  console.log('backfill ok: pickup_staff only, exception_operator not granted');
} finally {
  await db.close();
}
