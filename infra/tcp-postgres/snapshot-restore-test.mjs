#!/usr/bin/env node
/**
 * TASK-P2-094 Part 2 — automated, disposable check of the P2-071 snapshot-restore hardening
 * (pgctl.repairStoppedCluster + start.mjs wiring). P2-071 was verified by hand only.
 *
 * Safety: refuses unless RG_PG_PORT is set to a free loopback port that is not 5432 or a demo port,
 * and refuses if this worktree's infra/tcp-postgres/data already exists (never touches an existing
 * cluster). Creates a fresh cluster there, exercises the cases, then stops it and deletes data/.
 * Synthetic only: no product schema, no seed.
 */
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import assert from 'node:assert/strict';
import pg from 'pg';
import { CLUSTER_DATA, DATA_ROOT, PG_PORT, PG_USER, PG_PASSWORD } from './paths.mjs';
import { initCluster, startCluster, stopCluster, repairStoppedCluster, EMPTY_CLUSTER_DIRS } from './pgctl.mjs';

const FORBIDDEN = new Set([5432, 4000, 4100, 3002, 3003, 5173]);
if (!process.env.RG_PG_PORT || FORBIDDEN.has(PG_PORT)) {
  console.error(`refusing: set RG_PG_PORT to a throwaway port (got ${process.env.RG_PG_PORT ?? 'unset'})`);
  process.exit(2);
}
if (fs.existsSync(DATA_ROOT)) {
  console.error(`refusing: ${DATA_ROOT} already exists`);
  process.exit(2);
}
const portFree = (port) => new Promise((res) => {
  const s = net.createServer().once('error', () => res(false)).once('listening', () => s.close(() => res(true)));
  s.listen(port, '127.0.0.1');
});
assert.ok(await portFree(PG_PORT), `port ${PG_PORT} busy`);

let passed = 0; let failed = 0;
const check = async (name, fn) => {
  try { await fn(); console.log(`PASS ${name}`); passed += 1; } catch (e) { console.error(`FAIL ${name}: ${e.message}`); failed += 1; }
};
const select1 = async () => {
  const c = new pg.Client({ host: '127.0.0.1', port: PG_PORT, user: PG_USER, password: PG_PASSWORD, database: 'postgres' });
  await c.connect();
  try {
    await c.query('CREATE TABLE IF NOT EXISTS p2094_marker (id int primary key, note text)');
    await c.query(`INSERT INTO p2094_marker VALUES (1, 'synthetic') ON CONFLICT DO NOTHING`);
    return (await c.query('SELECT note FROM p2094_marker WHERE id = 1')).rows[0]?.note;
  } finally { await c.end(); }
};
const pidFile = path.join(CLUSTER_DATA, 'postmaster.pid');

try {
  await initCluster({ force: false });
  await startCluster();
  assert.equal(await select1(), 'synthetic');

  await check('running cluster: repair refuses while our live postmaster holds postmaster.pid', async () => {
    const before = fs.readFileSync(pidFile, 'utf8');
    assert.throws(() => repairStoppedCluster(), /live postgres pid/);
    assert.equal(fs.readFileSync(pidFile, 'utf8'), before, 'pid file untouched');
  });

  await stopCluster();

  await check('healthy stopped cluster: repair is a no-op', async () => {
    const r = repairStoppedCluster();
    assert.deepEqual(r.actions, []);
    assert.equal(r.initialised, true);
  });

  await check('simulated snapshot restore (empty dirs dropped, mode 0755, stale pid) → repaired, starts, data intact', async () => {
    const dropped = EMPTY_CLUSTER_DIRS.filter((d) => {
      const p = path.join(CLUSTER_DATA, d);
      if (!fs.existsSync(p) || fs.readdirSync(p).length > 0) return false;
      fs.rmdirSync(p);
      return true;
    });
    assert.ok(dropped.length >= 5, `dropped ${dropped.length}`);
    fs.chmodSync(CLUSTER_DATA, 0o755);
    fs.writeFileSync(pidFile, `${process.pid}\n${CLUSTER_DATA}\n`); // live pid, but not a postgres for this dir
    const r = repairStoppedCluster();
    for (const d of dropped) assert.ok(r.actions.includes(`created empty dir ${d}`), `recreated ${d}`);
    assert.ok(r.actions.some((a) => a.startsWith('chmod 0700')), 'chmod');
    assert.ok(r.actions.some((a) => a.startsWith('moved aside stale postmaster.pid')), 'pid');
    assert.equal(fs.statSync(CLUSTER_DATA).mode & 0o777, 0o700);
    await startCluster();
    assert.equal(await select1(), 'synthetic', 'pre-existing row survives');
    await stopCluster();
    assert.deepEqual(repairStoppedCluster().actions.filter((a) => !a.startsWith('moved aside')), [], 'idempotent');
  });

  await check('stale pid of a dead process is moved aside (not deleted)', async () => {
    fs.writeFileSync(pidFile, '999999\n');
    const r = repairStoppedCluster();
    assert.ok(r.actions.some((a) => a.includes('pid 999999')));
    assert.ok(!fs.existsSync(pidFile));
    assert.ok(fs.readdirSync(CLUSTER_DATA).some((f) => f.startsWith('postmaster.pid.stale-')));
  });

  for (const must of ['pg_wal', 'global/pg_control', 'base']) {
    await check(`real damage (${must} missing) → refuses, nothing recreated`, async () => {
      const p = path.join(CLUSTER_DATA, must);
      const aside = `${p}.p2094-aside`;
      fs.renameSync(p, aside);
      const victim = path.join(CLUSTER_DATA, 'pg_notify');
      fs.rmdirSync(victim);
      try {
        assert.throws(() => repairStoppedCluster(), /cluster is damaged/);
        assert.ok(!fs.existsSync(victim), 'must not recreate dirs when refusing');
      } finally {
        fs.renameSync(aside, p);
        fs.mkdirSync(victim, { mode: 0o700 });
      }
    });
  }

  await check('uninitialised data dir → no actions, initialised false', async () => {
    const pv = path.join(CLUSTER_DATA, 'PG_VERSION');
    fs.renameSync(pv, `${pv}.aside`);
    try { assert.deepEqual(repairStoppedCluster(), { actions: [], initialised: false }); } finally { fs.renameSync(`${pv}.aside`, pv); }
  });
} finally {
  try { await stopCluster(); } catch { /* already stopped */ }
  fs.rmSync(DATA_ROOT, { recursive: true, force: true });
  console.log(`teardown: removed ${DATA_ROOT}; port ${PG_PORT} free=${await portFree(PG_PORT)}`);
}
console.log(`---\npassed=${passed} failed=${failed}`);
process.exit(failed === 0 ? 0 : 1);
