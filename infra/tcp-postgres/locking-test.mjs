#!/usr/bin/env node
/**
 * Multi-connection locking / isolation evidence for TCP Postgres.
 * Two clients: FOR UPDATE contention + READ COMMITTED visibility.
 * SEPARATE from any PGlite evidence.
 */
import pg from 'pg';
import {
  DB_CLOUD,
  connectionConfig,
  CLOUD_DATABASE_URL,
  PG_HOST,
  PG_PORT,
} from './paths.mjs';
import { statusCluster } from './pgctl.mjs';

const results = [];
function record(name, pass, detail) {
  results.push({ name, pass, detail });
  console.log(`[locking] ${pass ? 'PASS' : 'FAIL'} ${name}: ${detail}`);
}

const st = await statusCluster();
if (!st.running) {
  console.error('[locking] FAIL: cluster not running');
  process.exit(1);
}

console.log('[locking] TCP multi-connection test');
console.log(`  url=${CLOUD_DATABASE_URL}`);
console.log(`  host=${PG_HOST}:${PG_PORT}`);

const setup = new pg.Client(connectionConfig(DB_CLOUD));
await setup.connect();
await setup.query(`
  CREATE TABLE IF NOT EXISTS rg_lock_probe (
    id int PRIMARY KEY,
    val text NOT NULL
  )
`);
await setup.query(`DELETE FROM rg_lock_probe`);
await setup.query(`INSERT INTO rg_lock_probe (id, val) VALUES (1, 'initial')`);
await setup.end();

// Test 1: FOR UPDATE blocks second transaction until first commits
{
  const a = new pg.Client(connectionConfig(DB_CLOUD));
  const b = new pg.Client(connectionConfig(DB_CLOUD));
  await a.connect();
  await b.connect();
  await a.query('BEGIN');
  await a.query(`SELECT * FROM rg_lock_probe WHERE id = 1 FOR UPDATE`);
  await b.query('BEGIN');
  let unlocked = false;
  const blocked = b
    .query(`SELECT * FROM rg_lock_probe WHERE id = 1 FOR UPDATE`)
    .then(() => {
      unlocked = true;
    });
  await new Promise((r) => setTimeout(r, 400));
  const stillBlocked = !unlocked;
  await a.query(`UPDATE rg_lock_probe SET val = 'from-a' WHERE id = 1`);
  await a.query('COMMIT');
  const t0 = Date.now();
  await blocked;
  const waited = Date.now() - t0;
  const row = await b.query(`SELECT val FROM rg_lock_probe WHERE id = 1`);
  await b.query('COMMIT');
  await a.end();
  await b.end();
  const pass = stillBlocked && row.rows[0].val === 'from-a';
  record(
    'FOR_UPDATE_blocks_until_commit',
    pass,
    `stillBlocked=${stillBlocked} seen_val=${row.rows[0].val} post_wait_ms=${waited}`,
  );
}

// Test 2: READ COMMITTED — peer does not see uncommitted write
{
  const a = new pg.Client(connectionConfig(DB_CLOUD));
  const b = new pg.Client(connectionConfig(DB_CLOUD));
  await a.connect();
  await b.connect();
  await a.query('BEGIN');
  await a.query(`UPDATE rg_lock_probe SET val = 'uncommitted' WHERE id = 1`);
  const peer = await b.query(`SELECT val FROM rg_lock_probe WHERE id = 1`);
  const isolated = peer.rows[0].val !== 'uncommitted';
  await a.query('COMMIT');
  const after = await b.query(`SELECT val FROM rg_lock_probe WHERE id = 1`);
  await a.end();
  await b.end();
  const pass = isolated && after.rows[0].val === 'uncommitted';
  record(
    'READ_COMMITTED_isolation',
    pass,
    `peer_during=${peer.rows[0].val} peer_after=${after.rows[0].val}`,
  );
}

// Test 3: concurrent connections ≥ 2 confirmed
{
  const clients = [];
  for (let i = 0; i < 3; i++) {
    const c = new pg.Client(connectionConfig(DB_CLOUD));
    await c.connect();
    clients.push(c);
  }
  const counts = await Promise.all(
    clients.map((c) => c.query('SELECT count(*)::int AS n FROM rg_lock_probe')),
  );
  await Promise.all(clients.map((c) => c.end()));
  const pass = counts.every((r) => r.rows[0].n >= 1);
  record('three_concurrent_clients', pass, `clients=3 rows=${counts.map((r) => r.rows[0].n).join(',')}`);
}

const failed = results.filter((r) => !r.pass);
console.log('[locking] summary:', JSON.stringify(results, null, 2));
if (failed.length) {
  console.error(`[locking] FAILED (${failed.length}/${results.length})`);
  process.exit(1);
}
console.log(`[locking] PASSED (${results.length}/${results.length})`);
