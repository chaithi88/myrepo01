/**
 * P2-108 (QA-owned): create ONE fresh database on the throwaway TCP PG and migrate it with the REAL
 * infra/tcp-postgres/migrate.mjs (CLOUD_DATABASE_URL = the new DB; EDGE unset). Fails loudly:
 * guardAdminUrl refuses 5432 / rideguard_cloud / non-loopback; any connect or migrate error exits non-zero.
 * Does NOT seed (cloud-api seeds the synthetic fixture on first open). Synthetic data only.
 * usage: RG_QA_PG_ADMIN_URL=... node --import tsx tests/acceptance/p2-108/make-migrated-db.ts <rg_qa_p2108_*>
 * prints CLOUD_DATABASE_URL=<url> (callers mask the password in evidence).
 */
import pg from 'pg';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { guardAdminUrl } from '../tcp-pg-harness.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
async function main() {
  const t = guardAdminUrl(process.env.RG_QA_PG_ADMIN_URL);
  const name = process.argv[2] ?? '';
  if (!/^rg_qa_p2108_[a-z0-9_]+$/.test(name)) throw new Error('db name must match ^rg_qa_p2108_[a-z0-9_]+$');
  const admin = new pg.Client({ connectionString: t.adminUrl.toString(), connectionTimeoutMillis: 5000 });
  await admin.connect(); // throws loudly if unreachable
  await admin.query(`DROP DATABASE IF EXISTS ${name}`);
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.end();
  const u = new URL(t.adminUrl.toString());
  u.pathname = `/${name}`;
  const env = { ...process.env, CLOUD_DATABASE_URL: u.toString() };
  delete (env as Record<string, string | undefined>).EDGE_DATABASE_URL;
  const r = spawnSync(process.execPath, [path.join(repoRoot, 'infra/tcp-postgres/migrate.mjs')], { env, encoding: 'utf8' });
  process.stderr.write((r.stdout ?? '') + (r.stderr ?? ''));
  if (r.status !== 0) throw new Error(`migrate.mjs exit ${r.status ?? r.signal} for ${name}`);
  console.log(`CLOUD_DATABASE_URL=${u.toString()}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
