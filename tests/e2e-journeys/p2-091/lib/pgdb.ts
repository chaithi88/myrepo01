/**
 * TASK-P2-091 (QA-owned): disposable database lifecycle on the THROWAWAY TCP Postgres.
 * Reuses the P2-049 guards (tests/acceptance/tcp-pg-harness.ts guardAdminUrl: loopback TCP only,
 * explicit non-5432 port, never rideguard_cloud). Migrates ONLY via the real infra/tcp-postgres/migrate.mjs
 * (lib/migrate.ts; strict, nothing swallowed). Seeds with the PRODUCT seedSyntheticFixture through the
 * product openCloudDb({driver:'pg'}) and refuses anything that did not resolve to driver=pg.
 * Synthetic data only. Every failure throws (fail loud); there is no fallback.
 */
import pg from 'pg';
import { guardAdminUrl, DEMO_DB } from '../../../acceptance/tcp-pg-harness.ts';
import { runMigrateMjs, assertFreshMigration, type MigrateResult } from './migrate.ts';
import { openCloudDb, type DbClient } from '../../../../services/cloud-api/src/db/client.js';
import { seedSyntheticFixture } from '../../../../services/cloud-api/src/db/seed.js';

export const DB_PREFIX = 'rg_qa_p2091_';

export interface PgInfo { version: string; host: string; port: number; adminUrlRedacted: string }

function redact(u: URL): string { const c = new URL(u.toString()); if (c.password) c.password = '***'; return c.toString(); }

/** Probe the admin URL: connect over TCP, return version/port. Throws loudly on any failure. */
export async function probePg(adminUrl: string | undefined): Promise<PgInfo> {
  const t = guardAdminUrl(adminUrl);
  const c = new pg.Client({ connectionString: t.adminUrl.toString(), connectionTimeoutMillis: 4000 });
  try {
    await c.connect();
  } catch (e) {
    const err = e as Error & { code?: string; errors?: Array<{ code?: string }> };
    const code = err.code ?? err.errors?.[0]?.code ?? '';
    throw new Error(`P2-091 SETUP FAILED: throwaway Postgres unreachable at ${t.host}:${t.port} (${code} ${err.message || ''}). No fallback to sql.js/PGlite.`);
  }
  try {
    const r = await c.query(`SELECT version() AS v, inet_server_addr()::text AS a, inet_server_port() AS p`);
    const row = r.rows[0];
    if (!row.a) throw new Error('P2-091 SETUP FAILED: inet_server_addr() is NULL (unix socket, not TCP)');
    if (Number(row.p) !== t.port) throw new Error(`P2-091 SETUP FAILED: server port ${row.p} != ${t.port}`);
    return { version: String(row.v), host: t.host, port: t.port, adminUrlRedacted: redact(t.adminUrl) };
  } finally { await c.end(); }
}

/** Create + migrate + seed a fresh rg_qa_p2091_* database. Returns its URL (contains password; never log raw). */
export async function createJourneyDb(adminUrl: string, name: string, opts: { repoRoot: string; migrateLog: string; beforeMigrate?: (url: string) => Promise<void>; seed?: boolean }): Promise<{ url: string; redacted: string; applied: number; migrate: MigrateResult }> {
  if (!name.startsWith(DB_PREFIX) || !/^[a-z0-9_]+$/.test(name) || name === DEMO_DB) throw new Error(`P2-091: db name ${name} refused`);
  const t = guardAdminUrl(adminUrl);
  const admin = new pg.Client({ connectionString: t.adminUrl.toString(), connectionTimeoutMillis: 4000 });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${name}`);
  } finally { await admin.end(); }
  const u = new URL(t.adminUrl.toString()); u.pathname = `/${name}`;
  if (opts.beforeMigrate) await opts.beforeMigrate(u.toString());
  const m = runMigrateMjs(opts.repoRoot, u.toString(), opts.migrateLog, name);
  assertFreshMigration(m);
  if (opts.seed !== false) {
    const db = await openCloudDb({ driver: 'pg', databaseUrl: u.toString(), seed: seedSyntheticFixture } as never);
    if (db.driver !== 'pg') { await db.close(); throw new Error(`P2-091 SETUP FAILED: expected pg store, got ${db.driver} (no fallback)`); }
    await db.close();
  }
  return { url: u.toString(), redacted: redact(u), applied: m.applied.length, migrate: m };
}

/** Open a fixture/observation connection on a journey DB (product PgStore; driver asserted). */
export async function openFixtureDb(url: string): Promise<DbClient> {
  const u = new URL(url);
  if (!u.pathname.startsWith(`/${DB_PREFIX}`) || u.port === '5432' || u.port === '') throw new Error('P2-091: fixture db refused');
  const db = await openCloudDb({ driver: 'pg', databaseUrl: url } as never);
  if (db.driver !== 'pg') { await db.close(); throw new Error(`P2-091: fixture store driver ${db.driver} (no fallback)`); }
  return db;
}

export async function dropJourneyDb(adminUrl: string, name: string): Promise<void> {
  if (!name.startsWith(DB_PREFIX)) throw new Error('refused');
  const t = guardAdminUrl(adminUrl);
  const admin = new pg.Client({ connectionString: t.adminUrl.toString(), connectionTimeoutMillis: 4000 });
  await admin.connect();
  try { await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`); } finally { await admin.end(); }
}
