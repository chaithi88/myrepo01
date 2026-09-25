#!/usr/bin/env node
import pg from 'pg';
import {
  DB_CLOUD,
  DB_EDGE,
  CLOUD_DATABASE_URL,
  EDGE_DATABASE_URL,
  PG_HOST,
  PG_PORT,
  connectionConfig,
} from './paths.mjs';
import { statusCluster } from './pgctl.mjs';

async function check(dbName) {
  const client = new pg.Client({ ...connectionConfig(dbName), connectionTimeoutMillis: 3000 });
  try {
    await client.connect();
    const v = await client.query('select version() as v');
    const tables = await client.query(`
      SELECT count(*)::int AS n
      FROM information_schema.tables
      WHERE table_schema = 'public'
    `);
    let tenantRows = -1;
    try {
      const t = await client.query(`SELECT count(*)::int AS n FROM tenant`);
      tenantRows = t.rows[0].n;
    } catch {
      /* schema not applied */
    }
    console.log(`[health] OK ${dbName}`);
    console.log(`  version: ${v.rows[0].v}`);
    console.log(`  public_tables: ${tables.rows[0].n}`);
    console.log(`  tenant_rows: ${tenantRows}`);
    return tables.rows[0].n > 0;
  } catch (e) {
    console.error(`[health] FAIL ${dbName}: ${e.message}`);
    return false;
  } finally {
    try {
      await client.end();
    } catch {
      /* ignore */
    }
  }
}

const st = await statusCluster();
console.log('[health] TCP Postgres (NOT PGlite)');
console.log(`  listen: ${PG_HOST}:${PG_PORT}`);
console.log(`  cluster_running: ${st.running}`);
console.log(`  CLOUD_DATABASE_URL=${CLOUD_DATABASE_URL}`);
console.log(`  EDGE_DATABASE_URL=${EDGE_DATABASE_URL}`);

if (!st.running) {
  console.error('[health] FAILED — cluster not running');
  process.exit(1);
}

const okCloud = await check(DB_CLOUD);
const okEdge = await check(DB_EDGE);

// Concurrent connection probe (≥2 clients)
const a = new pg.Client(connectionConfig(DB_CLOUD));
const b = new pg.Client(connectionConfig(DB_CLOUD));
await a.connect();
await b.connect();
const ra = await a.query('select 1 as n');
const rb = await b.query('select 1 as n');
await a.end();
await b.end();
const multiOk = ra.rows[0].n === 1 && rb.rows[0].n === 1;
console.log(`[health] multi_connection_probe: ${multiOk ? 'PASS' : 'FAIL'}`);

if (!okCloud || !okEdge || !multiOk) {
  console.error('[health] FAILED');
  process.exit(1);
}
console.log('[health] PASSED');
