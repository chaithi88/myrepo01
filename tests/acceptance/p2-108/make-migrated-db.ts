/**
 * P2-108 (QA-owned): create ONE fresh database on the throwaway TCP PG and migrate it with the REAL
 * infra/tcp-postgres/migrate.mjs (CLOUD_DATABASE_URL = the new DB; EDGE unset). Fails loudly:
 * guardAdminUrl refuses 5432 / rideguard_cloud / non-loopback; any connect or migrate error throws / exits non-zero.
 * Does NOT seed (callers seed via the product openCloudDb on first open). Synthetic data only.
 * CLI: RG_QA_PG_ADMIN_URL=... node --import tsx tests/acceptance/p2-108/make-migrated-db.ts <rg_qa_p2108_*>
 * prints CLOUD_DATABASE_URL=<url> (callers mask the password in evidence).
 */
import pg from 'pg';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { guardAdminUrl } from '../tcp-pg-harness.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

export async function createMigratedDb(name: string, adminUrlRaw = process.env.RG_QA_PG_ADMIN_URL): Promise<{ url: string; migrateOutput: string }> {
  const t = guardAdminUrl(adminUrlRaw);
  if (!/^rg_qa_p2108_[a-z0-9_]+$/.test(name)) throw new Error('db name must match ^rg_qa_p2108_[a-z0-9_]+$');
  const admin = new pg.Client({ connectionString: t.adminUrl.toString(), connectionTimeoutMillis: 5000 });
  await admin.connect(); // throws loudly if unreachable
  try {
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${name}`);
  } finally { await admin.end(); }
  const u = new URL(t.adminUrl.toString());
  u.pathname = `/${name}`;
  const env: NodeJS.ProcessEnv = { ...process.env, CLOUD_DATABASE_URL: u.toString() };
  delete env.EDGE_DATABASE_URL;
  const r = spawnSync(process.execPath, [path.join(repoRoot, 'infra/tcp-postgres/migrate.mjs')], { env, encoding: 'utf8' });
  const out = (r.stdout ?? '') + (r.stderr ?? '');
  if (r.status !== 0) throw new Error(`migrate.mjs exit ${r.status ?? r.signal} for ${name}\n${out}`);
  return { url: u.toString(), migrateOutput: out };
}

export async function dropDb(name: string, adminUrlRaw = process.env.RG_QA_PG_ADMIN_URL): Promise<void> {
  const t = guardAdminUrl(adminUrlRaw);
  if (!/^rg_qa_p2108_[a-z0-9_]+$/.test(name)) throw new Error('refused');
  const admin = new pg.Client({ connectionString: t.adminUrl.toString(), connectionTimeoutMillis: 5000 });
  await admin.connect();
  try { await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`); } finally { await admin.end(); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  createMigratedDb(process.argv[2] ?? '')
    .then(({ url, migrateOutput }) => { process.stderr.write(migrateOutput); console.log(`CLOUD_DATABASE_URL=${url}`); })
    .catch((e) => { console.error(e); process.exit(1); });
}
