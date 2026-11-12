/**
 * TASK-P2-049 (QA-owned, tests/ only): TCP PostgreSQL store for the acceptance harness.
 *
 * Uses the PRODUCT Postgres path only:
 *   - schema: Backend-owned database/schema.sql + additive database/migrations/*.sql, prepared
 *     and applied exactly as DevOps infra/tcp-postgres/migrate.mjs does (prepareSqlForTcp +
 *     listAdditiveMigrations, node-pg simple query; "already exists" = idempotent skip, logged).
 *   - store: cloud-api openCloudDb({ driver: 'pg', databaseUrl }) -> PgStore (pg.Pool over TCP),
 *     seeded with the product seedSyntheticFixture. No fake adapter.
 *
 * Opt-in: CLOUD_DB_DRIVER=pg plus RG_QA_PG_ADMIN_URL=postgresql://user:pw@127.0.0.1:<port>/postgres
 * (a disposable instance). A fresh database rg_qa_p2049_<uuid> is created per harness open.
 * CLOUD_DATABASE_URL is deliberately ignored so the demo default can never be picked up.
 *
 * Guards (throw before any test runs):
 *   - refuse port 5432 and database rideguard_cloud (shared demo) BEFORE any connection;
 *   - refuse non-loopback hosts and unix-socket hosts (must be TCP to 127.0.0.1/localhost/::1);
 *   - after open: db.driver === 'pg' AND db instanceof PgStore (not sql.js, not PGlite);
 *   - SELECT version() contains 'PostgreSQL'; inet_server_addr() is non-null (null means a
 *     unix socket, i.e. not TCP); inet_server_port() equals the URL port; current_database()
 *     equals the fresh disposable database.
 * Guard output is printed and appended (JSONL) to RG_QA_PG_GUARD_LOG when set.
 * Synthetic data only. Stage: simulated. G1 not claimed.
 */
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { openCloudDb, type DbClient } from '../../services/cloud-api/src/db/client.js';
import { PgStore } from '../../services/cloud-api/src/db/pg-store.js';
import { seedSyntheticFixture } from '../../services/cloud-api/src/db/seed.js';
// DevOps-owned TCP migrate helpers (same functions infra/tcp-postgres/migrate.mjs uses).
// @ts-ignore -- plain .mjs without type declarations
import { SCHEMA_SQL, listAdditiveMigrations } from '../../infra/tcp-postgres/paths.mjs';
// @ts-ignore -- plain .mjs without type declarations
import { prepareSqlForTcp } from '../../infra/tcp-postgres/sql-prep.mjs';

export const DEMO_PORT = 5432;
export const DEMO_DB = 'rideguard_cloud';
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

export type HarnessDriver = 'sqljs' | 'pg';

/** Resolve the requested harness driver. Unknown / pglite values are refused (no silent fallback). */
export function requestedHarnessDriver(): HarnessDriver {
  const raw = (process.env.CLOUD_DB_DRIVER ?? '').trim().toLowerCase();
  if (raw === '' || raw === 'sqljs') return 'sqljs';
  if (raw === 'pg') return 'pg';
  throw new Error(
    `P2-049 harness: CLOUD_DB_DRIVER=${raw} refused. Supported: unset|sqljs (default) or pg (TCP Postgres). ` +
      'PGlite is not accepted by this harness (it is in-process, not TCP).',
  );
}

export interface PgTarget {
  adminUrl: URL;
  host: string;
  port: number;
}

/** Parse and guard the admin URL. Throws before any socket is opened. */
export function guardAdminUrl(raw: string | undefined): PgTarget {
  if (!raw) {
    throw new Error('P2-049 harness: CLOUD_DB_DRIVER=pg requires RG_QA_PG_ADMIN_URL=postgresql://...@127.0.0.1:<port>/postgres (disposable instance)');
  }
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new Error('P2-049 harness: RG_QA_PG_ADMIN_URL is not a valid URL');
  }
  if (u.protocol !== 'postgresql:' && u.protocol !== 'postgres:') {
    throw new Error(`P2-049 harness: RG_QA_PG_ADMIN_URL protocol ${u.protocol} refused (need postgresql://)`);
  }
  if (u.searchParams.has('host')) {
    throw new Error('P2-049 harness: ?host= override refused (could redirect to a unix socket or another server)');
  }
  const host = u.hostname;
  if (!host || host.startsWith('/') || !LOOPBACK.has(host)) {
    throw new Error(`P2-049 harness: host "${host}" refused (need TCP loopback 127.0.0.1/localhost/::1)`);
  }
  if (!u.port) {
    throw new Error('P2-049 harness: explicit port required (default 5432 is the shared demo)');
  }
  const port = Number(u.port);
  if (port === DEMO_PORT) {
    throw new Error('P2-049 harness: port 5432 refused (shared demo Postgres). Use a disposable instance.');
  }
  const dbName = decodeURIComponent(u.pathname.replace(/^\//, ''));
  if (dbName === DEMO_DB) {
    throw new Error('P2-049 harness: database rideguard_cloud refused (shared demo database name)');
  }
  return { adminUrl: u, host, port };
}

function redact(u: URL): string {
  const c = new URL(u.toString());
  if (c.password) c.password = '***';
  return c.toString();
}

export async function applyProductSchema(dbUrl: string): Promise<string[]> {
  // P2-126b opt-in: execute the actual DevOps CLI, never embedded fallback.
  if (process.env.RG_QA_PG_MIGRATE_CLI === '1') {
    guardAdminUrl(dbUrl);
    const env = { ...process.env, CLOUD_DATABASE_URL: dbUrl };
    delete env.EDGE_DATABASE_URL;
    const r = spawnSync(process.execPath, [path.resolve('infra/tcp-postgres/migrate.mjs')], { env, encoding: 'utf8' });
    const out = ((r.stdout ?? '') + (r.stderr ?? '')).replace(/(postgres(?:ql)?:\/\/[^:/@]+:)[^@]*@/gi, '$1***@');
    console.log(out);
    if (r.status !== 0) throw new Error(`migrate.mjs exit ${r.status ?? r.signal}: ${out}`);
    if (!out.includes('0019_p2_123d_session_release_recovery.sql')) throw new Error('0019 missing from migrate output');
    return ['actual infra/tcp-postgres/migrate.mjs CLI', '0019_p2_123d_session_release_recovery.sql'];
  }
  const client = new pg.Client({ connectionString: dbUrl, connectionTimeoutMillis: 5000 });
  await client.connect();
  const applied: string[] = [];
  try {
    const files: string[] = [SCHEMA_SQL, ...listAdditiveMigrations()];
    for (const f of files) {
      const label = f === SCHEMA_SQL ? 'database/schema.sql' : path.basename(f);
      const prep = prepareSqlForTcp(fs.readFileSync(f, 'utf8'), { sourceLabel: label }) as {
        sql: string;
        notes: string[];
      };
      const meaningful = prep.sql
        .split('\n')
        .filter((l) => l.trim() && !l.trim().startsWith('--'))
        .join('\n')
        .trim();
      if (!meaningful) {
        applied.push(`${label} (empty)`);
        continue;
      }
      try {
        await client.query(prep.sql);
        applied.push(label);
      } catch (e) {
        const msg = String((e as Error).message ?? e);
        // Same idempotent-skip rule as infra/tcp-postgres/migrate.mjs.
        if (/already exists/i.test(msg) || /duplicate column/i.test(msg)) {
          applied.push(`${label} (idempotent skip: ${msg.split('\n')[0]})`);
        } else {
          throw new Error(`P2-049 harness: migration ${label} failed: ${msg}`);
        }
      }
    }
  } finally {
    await client.end();
  }
  return applied;
}

export interface PgHarnessInfo {
  database: string;
  dropDatabase: () => Promise<void>;
}

/** Create a fresh disposable DB, apply product schema, open product PgStore + seed, and guard. */
export async function openTcpPgStore(): Promise<{ db: DbClient; info: PgHarnessInfo }> {
  const target = guardAdminUrl(process.env.RG_QA_PG_ADMIN_URL);
  // P2-054: optional prefix override (lowercase [a-z0-9_] only); default unchanged for P2-049.
  const prefix = /^[a-z][a-z0-9_]{0,30}$/.test(process.env.RG_QA_PG_DB_PREFIX ?? '') ? process.env.RG_QA_PG_DB_PREFIX! : 'rg_qa_p2049';
  const database = `${prefix}_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
  if (database === DEMO_DB) throw new Error('unreachable');

  const admin = new pg.Client({ connectionString: target.adminUrl.toString(), connectionTimeoutMillis: 5000 });
  await admin.connect();
  try {
    await admin.query(`CREATE DATABASE ${admin.escapeIdentifier(database)}`);
  } finally {
    await admin.end();
  }

  const dbUrl = new URL(target.adminUrl.toString());
  dbUrl.pathname = `/${database}`;
  const applied = await applyProductSchema(dbUrl.toString());

  const db = await openCloudDb({ driver: 'pg', databaseUrl: dbUrl.toString(), seed: seedSyntheticFixture });

  // ---- Post-open guard: must be the TCP Postgres driver over a real TCP connection ----
  const fail = async (why: string): Promise<never> => {
    try {
      await db.close();
    } catch {
      /* ignore */
    }
    throw new Error(`P2-049 harness guard FAILED: ${why}`);
  };
  if (db.driver !== 'pg') await fail(`driver=${db.driver} (expected pg; sql.js/PGlite refused)`);
  // Class-name check (tsx may load pg-store.ts as a separate module instance from openCloudDb's
  // dynamic import, so `instanceof` is unreliable); plus the live pg.Pool connection options.
  if (db.constructor.name !== PgStore.name) await fail(`store is ${db?.constructor?.name} (expected PgStore)`);
  const pool = (db as unknown as { pool?: { options?: { host?: string; port?: number | string; connectionString?: string } } }).pool;
  if (!pool || typeof (pool as { connect?: unknown }).connect !== 'function') await fail('store has no pg Pool');
  const poolCfg = new URL(String(pool!.options?.connectionString ?? ''));
  if (poolCfg.hostname !== target.host || Number(poolCfg.port) !== target.port) {
    await fail(`pg Pool target ${poolCfg.hostname}:${poolCfg.port} != ${target.host}:${target.port}`);
  }
  const row = await db.get<{
    version: string;
    server_addr: string | null;
    server_port: number | null;
    current_database: string;
    tenants: string | number;
  }>(
    `SELECT version() AS version, inet_server_addr()::text AS server_addr, inet_server_port() AS server_port,
            current_database() AS current_database, (SELECT count(*) FROM tenant) AS tenants`,
  );
  if (!row) await fail('guard query returned no row');
  if (!/PostgreSQL/.test(String(row!.version))) await fail(`version() = ${row!.version}`);
  if (!row!.server_addr) await fail('inet_server_addr() is NULL (unix socket, not TCP)');
  if (Number(row!.server_port) !== target.port) await fail(`inet_server_port()=${row!.server_port} != ${target.port}`);
  if (Number(row!.server_port) === DEMO_PORT) await fail('connected to port 5432 (demo)');
  if (row!.current_database !== database) await fail(`current_database()=${row!.current_database} != ${database}`);
  if (row!.current_database === DEMO_DB) await fail('connected to rideguard_cloud (demo)');
  if (Number(row!.tenants) < 1) await fail('seed did not create a tenant');

  const guard = {
    task: process.env.RG_QA_TASK ?? 'P2-049',
    file: process.argv[1] ?? null,
    requestedDriver: process.env.CLOUD_DB_DRIVER,
    resolvedDriver: db.driver,
    storeClass: db.constructor.name,
    poolHost: poolCfg.hostname,
    poolPort: Number(poolCfg.port),
    urlHost: target.host,
    urlPort: target.port,
    url: redact(dbUrl),
    version: row!.version,
    inet_server_addr: row!.server_addr,
    inet_server_port: Number(row!.server_port),
    current_database: row!.current_database,
    seededTenants: Number(row!.tenants),
    schemaApplied: applied,
    at: new Date().toISOString(),
  };
  console.log(`[P2-049 TCP-PG GUARD OK] ${JSON.stringify(guard)}`);
  if (process.env.RG_QA_PG_GUARD_LOG) {
    fs.mkdirSync(path.dirname(process.env.RG_QA_PG_GUARD_LOG), { recursive: true });
    fs.appendFileSync(process.env.RG_QA_PG_GUARD_LOG, JSON.stringify(guard) + '\n');
  }

  return {
    db,
    info: {
      database,
      dropDatabase: async () => {
        if (process.env.RG_QA_PG_KEEP_DB === '1') return;
        const a = new pg.Client({ connectionString: target.adminUrl.toString(), connectionTimeoutMillis: 5000 });
        await a.connect();
        try {
          await a.query(`DROP DATABASE IF EXISTS ${a.escapeIdentifier(database)}`);
        } finally {
          await a.end();
        }
      },
    },
  };
}
