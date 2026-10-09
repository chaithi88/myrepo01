// P2-051 verification harness. Scratch DBs only; demo DBs are read with SELECT in READ ONLY txns.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire(path.resolve('infra/tcp-postgres/package.json'));
const pg = require('pg');

const E = 'evidence/test-runs/2026-10-09-p2-051-migrate-script';
const HOST = '127.0.0.1', PORT = 5432, USER = 'rideguard', PW = 'rideguard';
const url = (db) => `postgresql://${USER}:${PW}@${HOST}:${PORT}/${db}`;
const TS = process.env.P2051_TS;
const PREFIX = `rideguard_p2051_scratch_${TS}`;
const S = { cloud: `${PREFIX}_cloud`, edge: `${PREFIX}_edge`, partial: `${PREFIX}_partial` };
const DEMO = ['rideguard_cloud', 'rideguard_edge'];
const out = (f, s) => fs.writeFileSync(path.join(E, f), typeof s === 'string' ? s : JSON.stringify(s, null, 2) + '\n');
const log = [];
const say = (m) => { console.log(m); log.push(m); };
const assertScratch = (db) => { if (!db.startsWith('rideguard_p2051_scratch_') || DEMO.includes(db)) throw new Error(`refusing non-scratch db ${db}`); };

async function withClient(db, fn) {
  const c = new pg.Client({ connectionString: url(db) });
  await c.connect();
  try { return await fn(c); } finally { await c.end(); }
}

async function demoSnapshot(db) {
  return withClient(db, async (c) => {
    await c.query('BEGIN READ ONLY');
    const t = await c.query(`SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY 1`);
    const counts = {};
    for (const { table_name } of t.rows) counts[table_name] = (await c.query(`SELECT count(*)::int AS n FROM "${table_name}"`)).rows[0].n;
    const cols = (await c.query(`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema='public'`)).rows[0].n;
    await c.query('ROLLBACK');
    return { tables: t.rows.length, columns: cols, rowCounts: counts };
  });
}

async function schemaShape(db) {
  return withClient(db, async (c) => {
    const cols = await c.query(`SELECT table_name, column_name, data_type, is_nullable, column_default
      FROM information_schema.columns WHERE table_schema='public' ORDER BY table_name, ordinal_position`);
    const idx = await c.query(`SELECT indexname FROM pg_indexes WHERE schemaname='public' ORDER BY 1`);
    const tables = {};
    for (const r of cols.rows) (tables[r.table_name] ||= []).push(r.column_name);
    const rows = tables.tenant ? (await c.query('SELECT count(*)::int AS tenant FROM tenant')).rows[0] : { tenant: null };
    return {
      tableCount: Object.keys(tables).length,
      columnCount: cols.rows.length,
      indexCount: idx.rows.length,
      columnCountByTable: Object.fromEntries(Object.entries(tables).sort().map(([k, v]) => [k, v.length])),
      columns: Object.fromEntries(Object.entries(tables).sort().map(([k, v]) => [k, [...v].sort()])),
      indexes: idx.rows.map((r) => r.indexname),
      tenantRows: rows.tenant,
    };
  });
}

function runWrapper(env, label, args = []) {
  for (const k of ['CLOUD_DATABASE_URL', 'EDGE_DATABASE_URL']) if (env[k]) assertScratch(new URL(env[k]).pathname.slice(1));
  const e = { ...process.env, ...env };
  if (!env.CLOUD_DATABASE_URL) delete e.CLOUD_DATABASE_URL;
  if (!env.EDGE_DATABASE_URL) delete e.EDGE_DATABASE_URL;
  if (!e.CLOUD_DATABASE_URL && !e.EDGE_DATABASE_URL) throw new Error('refusing to run wrapper without explicit scratch targets');
  let stdout = '', code = 0;
  try { stdout = execFileSync('bash', ['infra/scripts/postgres-migrate-tcp.sh', ...args], { env: e, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); }
  catch (err) { code = err.status; stdout = (err.stdout || '') + (err.stderr || ''); }
  out(`${label}.log`, `$ infra/scripts/postgres-migrate-tcp.sh ${args.join(' ')}\nexit=${code}\n${stdout}`);
  say(`${label}: exit=${code}`);
  return { code, stdout };
}

function expectedFromFiles() {
  const files = ['database/schema.sql', ...fs.readdirSync('database/migrations').filter((f) => /^\d+_.*\.sql$/.test(f)).sort().map((f) => `database/migrations/${f}`)];
  const tables = new Set();
  for (const f of files) for (const m of fs.readFileSync(f, 'utf8').matchAll(/CREATE TABLE (?:IF NOT EXISTS )?(\w+)/gi)) tables.add(m[1]);
  return { files, tables: [...tables].sort() };
}

const diffShape = (a, b) => {
  const d = [];
  for (const t of new Set([...Object.keys(a.columns), ...Object.keys(b.columns)])) {
    const x = a.columns[t] || [], y = b.columns[t] || [];
    const onlyA = x.filter((c) => !y.includes(c)), onlyB = y.filter((c) => !x.includes(c));
    if (onlyA.length || onlyB.length) d.push({ table: t, onlyInFirst: onlyA, onlyInSecond: onlyB });
  }
  const ia = a.indexes.filter((i) => !b.indexes.includes(i)), ib = b.indexes.filter((i) => !a.indexes.includes(i));
  if (ia.length || ib.length) d.push({ indexesOnlyInFirst: ia, indexesOnlyInSecond: ib });
  return d;
};

const result = { scratchPrefix: PREFIX, scratch: S };
// 0. demo before (read-only)
result.demoBefore = Object.fromEntries(await Promise.all(DEMO.map(async (d) => [d, await demoSnapshot(d)])));
out('demo-readonly-before.json', result.demoBefore);
say(`demo before: ${DEMO.map((d) => `${d} tables=${result.demoBefore[d].tables} cols=${result.demoBefore[d].columns}`).join('; ')}`);

// 1. create scratch DBs
await withClient('postgres', async (c) => {
  for (const db of Object.values(S)) { assertScratch(db); await c.query(`CREATE DATABASE "${db}" OWNER ${USER}`); say(`created ${db}`); }
});

try {
  // 2. refusal of flags
  result.refuseReset = runWrapper({ CLOUD_DATABASE_URL: url(S.cloud) }, '00-refuse-reset-flag', ['--reset']).code;

  // 3. first run on empty scratch cloud+edge
  result.emptyBefore = await schemaShape(S.cloud);
  const r1 = runWrapper({ CLOUD_DATABASE_URL: url(S.cloud), EDGE_DATABASE_URL: url(S.edge) }, '01-first-run-empty');
  result.firstRunExit = r1.code;
  result.first = { cloud: await schemaShape(S.cloud), edge: await schemaShape(S.edge) };
  out('01-first-run-shape-cloud.json', result.first.cloud);
  out('01-first-run-shape-edge.json', result.first.edge);

  // 4. second run
  const r2 = runWrapper({ CLOUD_DATABASE_URL: url(S.cloud), EDGE_DATABASE_URL: url(S.edge) }, '02-second-run-idempotent');
  result.secondRunExit = r2.code;
  result.second = { cloud: await schemaShape(S.cloud), edge: await schemaShape(S.edge) };
  out('02-second-run-shape-cloud.json', result.second.cloud);
  result.secondVsFirstDiff = { cloud: diffShape(result.first.cloud, result.second.cloud), edge: diffShape(result.first.edge, result.second.edge) };

  // 5. partial state: pre-P2-002 schema.sql + 0002, then wrapper
  await withClient(S.partial, async (c) => {
    await c.query(fs.readFileSync(`${E}/partial-base-schema-9442825parent.sql`, 'utf8'));
    await c.query(fs.readFileSync(`${E}/partial-base-0002-9442825parent.sql`, 'utf8'));
  });
  result.partialBefore = await schemaShape(S.partial);
  out('03-partial-before-shape.json', result.partialBefore);
  const r3 = runWrapper({ CLOUD_DATABASE_URL: url(S.partial) }, '03-partial-run');
  result.partialRunExit = r3.code;
  result.partialAfter = await schemaShape(S.partial);
  out('03-partial-after-shape.json', result.partialAfter);
  result.partialVsFreshDiff = diffShape(result.first.cloud, result.partialAfter);
  const r4 = runWrapper({ CLOUD_DATABASE_URL: url(S.partial) }, '04-partial-second-run');
  result.partialSecondExit = r4.code;
  result.partialSecondDiff = diffShape(result.partialAfter, await schemaShape(S.partial));

  // 6. expected set
  result.expected = expectedFromFiles();
  const got = Object.keys(result.first.cloud.columns);
  result.expectedMissing = result.expected.tables.filter((t) => !got.includes(t));
  result.unexpectedExtra = got.filter((t) => !result.expected.tables.includes(t));
} finally {
  // 7. drop ONLY scratch DBs
  await withClient('postgres', async (c) => {
    for (const db of Object.values(S)) { assertScratch(db); await c.query(`DROP DATABASE IF EXISTS "${db}"`); say(`dropped ${db}`); }
    result.scratchRemaining = (await c.query(`SELECT datname FROM pg_database WHERE datname LIKE 'rideguard_p2051_scratch_%'`)).rows.map((r) => r.datname);
    result.allDatabasesAfter = (await c.query(`SELECT datname FROM pg_database ORDER BY 1`)).rows.map((r) => r.datname);
  });
}

// 8. demo after
result.demoAfter = Object.fromEntries(await Promise.all(DEMO.map(async (d) => [d, await demoSnapshot(d)])));
out('demo-readonly-after.json', result.demoAfter);
result.demoUnchanged = JSON.stringify(result.demoBefore) === JSON.stringify(result.demoAfter);
say(`demo unchanged: ${result.demoUnchanged}`);

const summary = {
  scratch: S, scratchRemaining: result.scratchRemaining, allDatabasesAfter: result.allDatabasesAfter,
  refuseResetExit: result.refuseReset,
  firstRun: { exit: result.firstRunExit, cloud: { tables: result.first.cloud.tableCount, columns: result.first.cloud.columnCount, indexes: result.first.cloud.indexCount }, edge: { tables: result.first.edge.tableCount, columns: result.first.edge.columnCount, indexes: result.first.edge.indexCount }, tenantRows: result.first.cloud.tenantRows },
  secondRun: { exit: result.secondRunExit, cloud: { tables: result.second.cloud.tableCount, columns: result.second.cloud.columnCount, indexes: result.second.cloud.indexCount }, edge: { tables: result.second.edge.tableCount, columns: result.second.edge.columnCount, indexes: result.second.edge.indexCount }, diffVsFirst: result.secondVsFirstDiff },
  partial: { before: { tables: result.partialBefore.tableCount, columns: result.partialBefore.columnCount, indexes: result.partialBefore.indexCount }, exit: result.partialRunExit, after: { tables: result.partialAfter.tableCount, columns: result.partialAfter.columnCount, indexes: result.partialAfter.indexCount }, diffVsFresh: result.partialVsFreshDiff, secondRunExit: result.partialSecondExit, secondRunDiff: result.partialSecondDiff },
  expected: { files: result.expected.files, tableCount: result.expected.tables.length, missing: result.expectedMissing, extra: result.unexpectedExtra },
  firstRunColumnCountByTable: result.first.cloud.columnCountByTable,
  demo: { unchanged: result.demoUnchanged, before: Object.fromEntries(DEMO.map((d) => [d, { tables: result.demoBefore[d].tables, columns: result.demoBefore[d].columns, totalRows: Object.values(result.demoBefore[d].rowCounts).reduce((a, b) => a + b, 0) }])), after: Object.fromEntries(DEMO.map((d) => [d, { tables: result.demoAfter[d].tables, columns: result.demoAfter[d].columns, totalRows: Object.values(result.demoAfter[d].rowCounts).reduce((a, b) => a + b, 0) }])) },
};
out('summary.json', summary);
out('verify-console.log', log.join('\n') + '\n');
console.log(JSON.stringify(summary, null, 2));
