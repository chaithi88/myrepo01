/**
 * TASK-P2-054 (QA-owned, tests/ only): one fresh disposable TCP Postgres database per test FILE, for
 * running existing cloud-api test files that select their store from env (openCloudDb() with no
 * explicit driver -> CLOUD_DB_DRIVER=pg + CLOUD_DATABASE_URL). Same guards as the P2-049 harness:
 * guardAdminUrl() refuses 5432 / rideguard_cloud / non-loopback / unix-socket BEFORE connecting.
 *
 *   create <label>  -> CREATE DATABASE rg_qa_p2054f_<rand>, apply product schema + migrations (no seed),
 *                      check SELECT version() / inet_server_addr / inet_server_port / current_database,
 *                      write the URL to $RG_QA_PG_URL_FILE (0600, outside evidence), append a redacted
 *                      guard row to $RG_QA_PG_GUARD_LOG.
 *   verify <label>  -> proves the file actually used THIS database (the test's own seed created the tenant;
 *                      create did not seed) and reports row counts; appends to the guard log.
 *   drop <label>    -> DROP DATABASE.
 */
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { guardAdminUrl, applyProductSchema, DEMO_DB, DEMO_PORT } from '../tcp-pg-harness.ts';

const [cmd, label = 'unlabeled'] = process.argv.slice(2);
const target = guardAdminUrl(process.env.RG_QA_PG_ADMIN_URL);
const urlFile = process.env.RG_QA_PG_URL_FILE;
if (!urlFile) throw new Error('RG_QA_PG_URL_FILE required');
const guardLog = process.env.RG_QA_PG_GUARD_LOG;
const log = (row: Record<string, unknown>) => {
  const line = JSON.stringify({ task: 'P2-054', mode: 'per-file', label, ...row, at: new Date().toISOString() });
  console.log(`[P2-054 PG-FILE ${cmd}] ${line}`);
  if (guardLog) {
    fs.mkdirSync(path.dirname(guardLog), { recursive: true });
    fs.appendFileSync(guardLog, line + '\n');
  }
};
const redact = (u: URL) => { const c = new URL(u.toString()); if (c.password) c.password = '***'; return c.toString(); };

async function q(url: string, sql: string) {
  const c = new pg.Client({ connectionString: url, connectionTimeoutMillis: 5000 });
  await c.connect();
  try { return (await c.query(sql)).rows; } finally { await c.end(); }
}

async function main() {
  if (cmd === 'create') {
    const database = `rg_qa_p2054f_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
    await q(target.adminUrl.toString(), `CREATE DATABASE ${database}`);
    const u = new URL(target.adminUrl.toString());
    u.pathname = `/${database}`;
    const applied = await applyProductSchema(u.toString());
    const [g] = await q(u.toString(), `SELECT version() AS version, inet_server_addr()::text AS addr, inet_server_port() AS port, current_database() AS db, (SELECT count(*) FROM tenant) AS tenants`);
    if (!/PostgreSQL/.test(g.version) || !g.addr || Number(g.port) !== target.port || Number(g.port) === DEMO_PORT || g.db !== database || g.db === DEMO_DB || Number(g.tenants) !== 0) {
      throw new Error(`guard failed: ${JSON.stringify(g)}`);
    }
    fs.writeFileSync(urlFile, u.toString(), { mode: 0o600 });
    log({ database, url: redact(u), version: g.version, inet_server_addr: g.addr, inet_server_port: Number(g.port), current_database: g.db, tenantsBeforeTest: Number(g.tenants), schemaApplied: applied.length });
  } else if (cmd === 'verify' || cmd === 'drop') {
    const u = new URL(fs.readFileSync(urlFile, 'utf8'));
    const g2 = guardAdminUrl(u.toString());
    const database = u.pathname.slice(1);
    if (!database.startsWith('rg_qa_p2054f_') || g2.port !== target.port) throw new Error('refusing: not a P2-054 per-file database');
    if (cmd === 'verify') {
      const [r] = await q(u.toString(), `SELECT inet_server_port() AS port, current_database() AS db, (SELECT count(*) FROM tenant) AS tenants, (SELECT count(*) FROM app_user) AS users, (SELECT count(*) FROM dismissal_session) AS sessions, (SELECT count(*) FROM audit_event) AS audits`);
      const used = Number(r.tenants) > 0;
      log({ database, usedByTestFile: used, inet_server_port: Number(r.port), current_database: r.db, tenants: Number(r.tenants), users: Number(r.users), sessions: Number(r.sessions), audits: Number(r.audits) });
      if (!used) process.exitCode = 3;
    } else {
      await q(target.adminUrl.toString(), `DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
      fs.rmSync(urlFile, { force: true });
      log({ database, dropped: true });
    }
  } else throw new Error(`unknown command ${cmd}`);
}
main().catch((e) => { console.error(String(e?.message ?? e)); process.exit(1); });
