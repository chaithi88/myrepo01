/**
 * P2-085 (QA-owned): create + migrate + seed one disposable database on the THROWAWAY PG for the live stack.
 * Refuses 5432 / rideguard_cloud via guardAdminUrl. Prints the CLOUD_DATABASE_URL (password masked in logs by caller).
 * usage: RG_QA_PG_ADMIN_URL=... node --import tsx tests/acceptance/p2-085/make-pg-stack-db.ts [dbName]
 */
import pg from 'pg';
import { guardAdminUrl, applyProductSchema } from '../tcp-pg-harness.ts';
import { openCloudDb } from '../../../services/cloud-api/src/db/client.js';
import { seedSyntheticFixture } from '../../../services/cloud-api/src/db/seed.js';
async function main() {
  const t = guardAdminUrl(process.env.RG_QA_PG_ADMIN_URL);
  const name = process.argv[2] ?? 'rg_qa_p2085_stack';
  if (!/^rg_qa_p2085_[a-z0-9_]+$/.test(name)) throw new Error('db name must start rg_qa_p2085_');
  const admin = new pg.Client({ connectionString: t.adminUrl.toString(), connectionTimeoutMillis: 5000 });
  await admin.connect(); // throws loudly if unreachable
  await admin.query(`DROP DATABASE IF EXISTS ${name}`); await admin.query(`CREATE DATABASE ${name}`); await admin.end();
  const u = new URL(t.adminUrl.toString()); u.pathname = `/${name}`;
  const applied = await applyProductSchema(u.toString());
  const db = await openCloudDb({ driver: 'pg', databaseUrl: u.toString(), seed: seedSyntheticFixture } as any);
  if (db.driver !== 'pg') throw new Error(`expected pg, got ${db.driver}`);
  await db.close();
  console.log(JSON.stringify({ db: name, applied: applied.length, last: applied.at(-1) }));
  console.log(`CLOUD_DATABASE_URL=${u.toString()}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
