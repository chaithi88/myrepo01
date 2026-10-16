#!/usr/bin/env node
/**
 * Start disposable TCP PostgreSQL (embedded binaries) for cloud + edge DBs.
 * Preserves data by default. Wipe only with --reset or RESET=1.
 *
 * SEPARATE from infra/pglite — this path listens on localhost TCP.
 */
import fs from 'node:fs';
import net from 'node:net';
import pg from 'pg';
import {
  CLUSTER_DATA,
  DATA_ROOT,
  DB_CLOUD,
  DB_EDGE,
  LOG_FILE,
  PG_HOST,
  PG_PORT,
  PG_USER,
  STATE_FILE,
  CLOUD_DATABASE_URL,
  EDGE_DATABASE_URL,
  wantReset,
  connectionConfig,
  bins,
} from './paths.mjs';
import {
  initCluster,
  repairStoppedCluster,
  startCluster,
  statusCluster,
  stopCluster,
} from './pgctl.mjs';

async function portFree(port, host) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once('error', () => resolve(false));
    s.once('listening', () => s.close(() => resolve(true)));
    s.listen(port, host);
  });
}

async function ensureDb(name) {
  const client = new pg.Client(connectionConfig('postgres'));
  await client.connect();
  try {
    const r = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    if (r.rowCount === 0) {
      await client.query(`CREATE DATABASE ${client.escapeIdentifier(name)}`);
      console.log(`[start] created database ${name}`);
    } else {
      console.log(`[start] database exists: ${name}`);
    }
  } finally {
    await client.end();
  }
}

async function waitReady(attempts = 40) {
  for (let i = 0; i < attempts; i++) {
    try {
      const c = new pg.Client(connectionConfig('postgres'));
      await c.connect();
      const v = await c.query('select version() as v');
      await c.end();
      return v.rows[0].v;
    } catch {
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  throw new Error(`Postgres not accepting connections on ${PG_HOST}:${PG_PORT}`);
}

const reset = wantReset();
console.log('[start] RideGuard TCP Postgres (embedded-postgres binaries via pg_ctl)');
console.log(`[start] cluster: ${CLUSTER_DATA}`);
console.log(`[start] listen:  ${PG_HOST}:${PG_PORT} user=${PG_USER}`);
console.log(`[start] reset:   ${reset ? 'YES (wipe)' : 'no (preserve data)'}`);

const b = bins();
if (!fs.existsSync(b.pg_ctl)) {
  console.error(`[start] FAIL: pg_ctl missing at ${b.pg_ctl}. Run: cd infra/tcp-postgres && npm install`);
  process.exit(1);
}

if (reset) {
  const st = await statusCluster();
  if (st.running) {
    console.log('[start] stopping existing cluster before reset...');
    await stopCluster();
  }
  if (fs.existsSync(DATA_ROOT)) {
    fs.rmSync(DATA_ROOT, { recursive: true, force: true });
    console.log('[start] wiped data root');
  }
}

fs.mkdirSync(DATA_ROOT, { recursive: true });

const already = await statusCluster();
if (already.running) {
  console.log('[start] cluster already running — preserving data');
  console.log(`  ${already.detail}`);
} else {
  // Port collision check (only when we need to bind)
  const free = await portFree(PG_PORT, PG_HOST);
  if (!free) {
    console.error(
      `[start] FAIL: ${PG_HOST}:${PG_PORT} is busy and our cluster is not running.\n` +
        `  Set RG_PG_PORT to an alternate free port (update CLOUD/EDGE_DATABASE_URL accordingly).`,
    );
    process.exit(1);
  }
  // P2-071: after a box snapshot restore, empty cluster dirs are dropped, the
  // data-dir mode may be loosened and postmaster.pid is stale. Repair (no data
  // touched) before pg_ctl start; refuses on real damage (missing pg_wal etc).
  const repair = repairStoppedCluster();
  for (const a of repair.actions) console.log(`[start] snapshot-restore repair: ${a}`);
  await initCluster({ force: false });
  await startCluster();
}

const version = await waitReady();
await ensureDb(DB_CLOUD);
await ensureDb(DB_EDGE);

const state = {
  startedAt: new Date().toISOString(),
  engine: 'embedded-postgres + pg_ctl (TCP)',
  version,
  host: PG_HOST,
  port: PG_PORT,
  user: PG_USER,
  clusterData: CLUSTER_DATA,
  logFile: LOG_FILE,
  databases: [DB_CLOUD, DB_EDGE],
  urls: {
    CLOUD_DATABASE_URL,
    EDGE_DATABASE_URL,
  },
  note: 'SEPARATE from infra/pglite (WASM in-process). Preserve data unless --reset / RESET=1.',
};
fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2) + '\n');
console.log(`[start] version: ${version}`);
console.log(`[start] CLOUD_DATABASE_URL=${CLOUD_DATABASE_URL}`);
console.log(`[start] EDGE_DATABASE_URL=${EDGE_DATABASE_URL}`);
console.log(`[start] state: ${STATE_FILE}`);
console.log('[start] OK — postmaster detached; use npm run stop to shut down');
