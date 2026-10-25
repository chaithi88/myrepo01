/**
 * TASK-P2-091 (QA-owned) harness self-tests. Scratch rg_qa_p2091_selftest_* DBs only (throwaway PG), all dropped.
 *  F1  PG unreachable (closed port 55499): probePg throws "P2-091 SETUP FAILED"; main.ts exits 2, every step not-run.
 *  F2  cloud-api pointed at an unreachable DB: startApi throws "P2-091 SETUP FAILED" (no sql.js/PGlite fallback).
 *  M1  Fresh DB through the real infra/tcp-postgres/migrate.mjs: exit 0, zero skips, every 0002+ file applied.
 *  M2  Re-run migrate.mjs on the already-migrated DB: exit 0 and every 0002+ file (incl. 0018) applied again
 *      (P2-099 0018 idempotency). The database/schema.sql "idempotent skip" on re-run is migrate.mjs behaviour, recorded.
 *  M3  Pre-created conflicting object (table "tenant") in a scratch DB: harness setup (createJourneyDb) aborts loudly.
 *  M5  The strict fresh-DB check rejects an exit-0 migrate.mjs run that swallowed 'already exists' (M2 output).
 *  M4  Synthetic broken migration (9999_p2091_synthetic_broken.sql: bare CREATE TABLE tenant -> 'already exists') in a
 *      SCRATCH COPY of infra/tcp-postgres + database under /tmp: migrate.mjs exits non-zero and setup aborts.
 * Usage: RG_QA_PG_ADMIN_URL=... node --import tsx tests/e2e-journeys/p2-091/selftest.ts --out <dir>
 * Exit 0 only if every self-test behaves as required.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { probePg, createJourneyDb, dropJourneyDb } from './lib/pgdb.ts';
import { runMigrateMjs, assertFreshMigration } from './lib/migrate.ts';
import { startApi, portOpen, API_PORT } from './lib/stack.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../../..');
const outIdx = process.argv.indexOf('--out');
const out = path.resolve(outIdx > 0 ? process.argv[outIdx + 1] : `/tmp/p2091-selftest-${Date.now()}`);
fs.mkdirSync(path.join(out, 'logs'), { recursive: true });
const admin = process.env.RG_QA_PG_ADMIN_URL!;
const migLog = path.join(out, 'logs', 'selftest-migrate.txt');
const res: Array<{ id: string; title: string; status: 'passed' | 'failed'; detail: string }> = [];
const tag = Date.now().toString(36);
const dbs: string[] = [];
async function t(id: string, title: string, fn: () => Promise<string>) {
  try { const d = await fn(); res.push({ id, title, status: 'passed', detail: d }); console.log(`[passed] ${id} ${title}\n   ${d}`); }
  catch (e) { const d = (e as Error).message; res.push({ id, title, status: 'failed', detail: d }); console.log(`[FAILED] ${id} ${title}\n   ${d}`); }
}
const expectThrow = async (fn: () => Promise<unknown>, re: RegExp): Promise<string> => {
  try { await fn(); } catch (e) { const m = (e as Error).message; if (re.test(m)) return m.split('\n')[0]; throw new Error(`threw, but not as required (${re}): ${m.split('\n')[0]}`); }
  throw new Error('did NOT throw (setup would have continued)');
};
const closed = (() => { const u = new URL(admin); u.port = '55499'; return u.toString(); })();

await t('F1a', 'probePg against closed port 55499 throws P2-091 SETUP FAILED', async () => expectThrow(() => probePg(closed), /^P2-091 SETUP FAILED: throwaway Postgres unreachable.*No fallback/));
await t('F1b', 'main.ts with RG_QA_PG_ADMIN_URL on 55499 exits 2; all steps not-run; SUMMARY says SETUP FAILED', async () => {
  const o = path.join(out, 'f1b-main-unreachable');
  const r = spawnSync(process.execPath, ['--import', 'tsx', path.join(HERE, 'main.ts'), '--out', o, '--journeys', 'J1,J6'], { cwd: REPO, env: { ...process.env, RG_QA_PG_ADMIN_URL: closed }, encoding: 'utf8', timeout: 120000 });
  fs.writeFileSync(path.join(out, 'logs', 'f1b-main-unreachable.txt'), `${r.stdout}${r.stderr}`);
  const j = JSON.parse(fs.readFileSync(path.join(o, 'results.json'), 'utf8'));
  if (r.status !== 2) throw new Error(`exit ${r.status}`);
  if (j.totals.passed || j.totals.failed || !j.totals['not-run'] || j.totals['not-run'] !== j.totals.total - j.totals.skipped) throw new Error(`totals ${JSON.stringify(j.totals)}`);
  if (!/SETUP FAILED/.test(fs.readFileSync(path.join(o, 'SUMMARY.md'), 'utf8'))) throw new Error('SUMMARY lacks SETUP FAILED');
  return `exit 2; totals ${JSON.stringify(j.totals)}`;
});
await t('F2', 'startApi with CLOUD_DATABASE_URL on closed port 55499 throws P2-091 SETUP FAILED (no fallback); port freed', async () => {
  const u = new URL(closed); u.pathname = '/rg_qa_p2091_selftest_nodb';
  const m = await expectThrow(() => startApi({ repoRoot: REPO, databaseUrl: u.toString(), logFile: path.join(out, 'logs', 'f2-api.txt'), timeoutMs: 30000 }), /^P2-091 SETUP FAILED: cloud-api (exited|\/health)/);
  if (await portOpen(API_PORT)) throw new Error(`port ${API_PORT} still open`);
  return m;
});

const fresh = `rg_qa_p2091_selftest_fresh_${tag}`; dbs.push(fresh);
let freshUrl = ''; let m5 = '';
await t('M1', 'Fresh DB via real infra/tcp-postgres/migrate.mjs: exit 0, zero skips, every 0002+ migration applied (strict)', async () => {
  const d = await createJourneyDb(admin, fresh, { repoRoot: REPO, migrateLog: migLog, seed: false }); freshUrl = d.url;
  return `exit ${d.migrate.exitCode}; applied ${d.migrate.applied.length} (${d.migrate.applied[0]} .. ${d.migrate.applied.at(-1)}); skips ${d.migrate.skips.length}`;
});
await t('M2', 'Re-run migrate.mjs on the already-migrated DB: exit 0; every 0002+ file incl. 0018 applied again (P2-099 idempotency)', async () => {
  if (!freshUrl) throw new Error('M1 did not produce a DB');
  const m = runMigrateMjs(REPO, freshUrl, migLog, `${fresh} RE-RUN`);
  if (m.exitCode !== 0) throw new Error(`re-run exit ${m.exitCode}: ${m.log.split('\n').slice(-4).join(' | ')}`);
  const got = new Set(m.applied.map((a) => a.replace(/ \(empty\)$/, '')));
  const missing = m.expected.filter((f) => !got.has(f)); if (missing.length) throw new Error(`not applied on re-run: ${missing.join(', ')}`);
  const has18 = m.expected.find((f) => f.startsWith('0018_')); if (!has18 || !got.has(has18)) throw new Error('0018 not applied on re-run');
  const nonSchemaSkips = m.skips.filter((s) => !/database\/schema\.sql/.test(s)); if (nonSchemaSkips.length) throw new Error(`unexpected skips: ${nonSchemaSkips[0]}`);
  // M5 evidence: migrate.mjs exits 0 here while swallowing 'already exists' on schema.sql; the strict fresh-DB check must reject it.
  let rejected = '';
  try { assertFreshMigration(m); } catch (e) { rejected = (e as Error).message.split('\n')[0]; }
  m5 = rejected;
  return `exit 0; ${has18} applied on re-run; skips on re-run: ${m.skips.length ? m.skips.map((s) => s.replace(/^.*idempotent skip /, 'idempotent skip ').slice(0, 120)).join(' ; ') : 'none'}`;
});
await t('M5', "Strict check rejects an exit-0 migrate.mjs run that swallowed 'already exists' (no swallowing in the harness)", async () => { if (!/^P2-091 SETUP FAILED: migration reported a skipped/.test(m5)) throw new Error(`not rejected: '${m5}'`); return m5.slice(0, 200); });
const conflict = `rg_qa_p2091_selftest_conflict_${tag}`; dbs.push(conflict);
await t('M3', 'Pre-created conflicting object (table tenant) in a scratch DB: harness setup aborts with P2-091 SETUP FAILED', async () =>
  expectThrow(() => createJourneyDb(admin, conflict, { repoRoot: REPO, migrateLog: migLog, seed: false, beforeMigrate: async (url) => {
    const c = new pg.Client({ connectionString: url }); await c.connect(); try { await c.query('CREATE TABLE tenant (p2091_conflict integer)'); } finally { await c.end(); } } }), /^P2-091 SETUP FAILED: migration/));
const broken = `rg_qa_p2091_selftest_broken_${tag}`; dbs.push(broken);
await t('M4', 'Synthetic broken migration (scratch copy root): migrate.mjs exit non-zero AND harness setup aborts', async () => {
  const root = `/tmp/p2091-selftest-broken-root-${tag}`;
  fs.mkdirSync(path.join(root, 'infra/tcp-postgres'), { recursive: true });
  for (const f of fs.readdirSync(path.join(REPO, 'infra/tcp-postgres')).filter((f) => f.endsWith('.mjs') || f === 'package.json')) fs.copyFileSync(path.join(REPO, 'infra/tcp-postgres', f), path.join(root, 'infra/tcp-postgres', f));
  fs.symlinkSync(path.join(REPO, 'infra/tcp-postgres/node_modules'), path.join(root, 'infra/tcp-postgres/node_modules'));
  fs.cpSync(path.join(REPO, 'database'), path.join(root, 'database'), { recursive: true });
  fs.writeFileSync(path.join(root, 'database/migrations/9999_p2091_synthetic_broken.sql'), '-- P2-091 self-test ONLY (scratch copy, never in the repo): bare CREATE of an existing table\nCREATE TABLE tenant (id uuid);\n');
  try {
    const m = await expectThrow(() => createJourneyDb(admin, broken, { repoRoot: root, migrateLog: migLog, seed: false }), /^P2-091 SETUP FAILED: migration error \(migrate\.mjs exit [1-9]/);
    return m;
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

for (const d of dbs) { try { await dropJourneyDb(admin, d); } catch (e) { console.error(`drop ${d}: ${(e as Error).message}`); } }
const left = await (async () => { const c = new pg.Client({ connectionString: admin }); await c.connect(); try { return (await c.query(`SELECT datname FROM pg_database WHERE datname LIKE 'rg_qa_p2091_selftest%'`)).rows.map((r) => r.datname); } finally { await c.end(); } })();
const ok = res.every((r) => r.status === 'passed') && left.length === 0;
fs.writeFileSync(path.join(out, 'selftest-results.json'), JSON.stringify({ task: 'TASK-P2-091', kind: 'harness-selftest', repoHead: spawnSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).stdout.trim(), ok, leftoverScratchDbs: left, results: res }, null, 2));
fs.writeFileSync(path.join(out, 'SELFTEST.md'), [`# TASK-P2-091 harness self-tests`, '', `Overall: **${ok ? 'passed' : 'failed'}**; leftover scratch DBs: ${left.length ? left.join(', ') : 'none'}`, '', '| id | self-test | status | detail |', '|---|---|---|---|',
  ...res.map((r) => `| ${r.id} | ${r.title} | ${r.status} | ${r.detail.replace(/\|/g, '\\|').replace(/\n/g, ' ').slice(0, 300)} |`), '', 'Migration log: `logs/selftest-migrate.txt`.', ''].join('\n'));
console.log(`\nself-test ${ok ? 'PASSED' : 'FAILED'} (${out})`);
process.exit(ok ? 0 : 1);
