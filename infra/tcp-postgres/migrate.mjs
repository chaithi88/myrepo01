#!/usr/bin/env node
/**
 * Apply Backend-owned database/schema.sql + additive migrations to TCP DBs.
 * Uses node-pg (embedded package has no psql binary). Does not rewrite Backend files.
 */
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import {
  SCHEMA_SQL,
  listAdditiveMigrations,
  DB_CLOUD,
  DB_EDGE,
  DATA_ROOT,
  connectionConfig,
  CLOUD_DATABASE_URL,
  EDGE_DATABASE_URL,
} from './paths.mjs';
import { prepareSqlForTcp } from './sql-prep.mjs';
import { statusCluster } from './pgctl.mjs';

async function applySql(client, sql, label) {
  // Split on semicolons carefully enough for our migration files (no dollar-quote heavy DDL).
  // Prefer single exec of full script via simple query protocol — node-pg supports multi-statement.
  await client.query(sql);
  return label;
}

function dbNameFromUrl(url) {
  try {
    return decodeURIComponent(new URL(url).pathname.replace(/^\//, '')) || url;
  } catch {
    return url;
  }
}

function redact(url) {
  return String(url).replace(/(postgres(?:ql)?:\/\/[^:/@]+:)[^@]*@/i, '$1***@');
}

// Explicit targets: CLOUD_DATABASE_URL / EDGE_DATABASE_URL (full URLs) win over the
// embedded-cluster defaults. Before P2-051 these were printed but ignored.
const EXPLICIT_TARGETS = Boolean(process.env.CLOUD_DATABASE_URL || process.env.EDGE_DATABASE_URL);

async function applyTo(target) {
  const dbName = target.label;
  const clientConfig = target.url
    ? { connectionString: target.url }
    : connectionConfig(target.db);
  const client = new pg.Client({ ...clientConfig, connectionTimeoutMillis: 5000 });
  await client.connect();
  const applied = [];
  try {
    if (!fs.existsSync(SCHEMA_SQL)) throw new Error(`Missing ${SCHEMA_SQL}`);
    const schemaRaw = fs.readFileSync(SCHEMA_SQL, 'utf8');
    const schemaPrep = prepareSqlForTcp(schemaRaw, { sourceLabel: 'database/schema.sql' });
    for (const n of schemaPrep.notes) console.log(`[migrate:${dbName}] ${n}`);
    try {
      await applySql(client, schemaPrep.sql, 'database/schema.sql');
      applied.push('database/schema.sql');
    } catch (e) {
      const msg = String(e.message || e);
      if (/already exists/i.test(msg) || /duplicate column/i.test(msg)) {
        console.log(`[migrate:${dbName}] idempotent skip database/schema.sql: ${msg.split('\n')[0]}`);
        applied.push('database/schema.sql (idempotent skip)');
      } else {
        throw e;
      }
    }

    for (const migPath of listAdditiveMigrations()) {
      const raw = fs.readFileSync(migPath, 'utf8');
      const prep = prepareSqlForTcp(raw, { sourceLabel: path.basename(migPath) });
      for (const n of prep.notes) console.log(`[migrate:${dbName}] ${n}`);
      const meaningful = prep.sql
        .split('\n')
        .filter((l) => l.trim() && !l.trim().startsWith('--'))
        .join('\n')
        .trim();
      if (!meaningful) {
        console.log(`[migrate:${dbName}] skip empty: ${path.basename(migPath)}`);
        continue;
      }
      try {
        await applySql(client, prep.sql, path.basename(migPath));
        applied.push(path.basename(migPath));
      } catch (e) {
        const msg = String(e.message || e);
        // P2-051: database/migrations/0002+ are written with IF NOT EXISTS, so a
        // re-run never raises. An "already exists" error here means a file is NOT
        // idempotent and node-pg's multi-statement query rolled the WHOLE file back;
        // silently skipping it could leave later statements unapplied. Fail loudly.
        throw new Error(
          `[migrate:${dbName}] ${path.basename(migPath)} failed (whole file rolled back): ${msg.split('\n')[0]}`,
        );
      }
    }

    const tables = await client.query(`
      SELECT count(*)::int AS n
      FROM information_schema.tables
      WHERE table_schema = 'public'
    `);
    // Do NOT insert a smoke tenant here — Backend seedSyntheticFixture early-returns
    // when any tenant row exists (services/cloud-api/src/db/seed.ts). Schema apply
    // evidence is table count; synthetic data comes from npm run seed.
    const tenant = await client.query(
      `SELECT count(*)::int AS n FROM tenant`,
    ).catch(() => ({ rows: [{ n: -1 }] }));
    console.log(`[migrate:${dbName}] tables=${tables.rows[0].n}`);
    console.log(`[migrate:${dbName}] applied: ${applied.join(', ')}`);
    console.log(`[migrate:${dbName}] tenant_rows_before_seed: ${tenant.rows[0].n}`);
    return { db: dbName, tableCount: tables.rows[0].n, applied };
  } finally {
    await client.end();
  }
}

const args = process.argv.slice(2);
if (args.length) {
  // No flags are supported. In particular there is no --reset/--force here:
  // migrate is additive only. Reset lives in start.mjs and is never implied.
  console.error(`[migrate] FAIL: unsupported arguments: ${args.join(' ')} (migrate takes no flags)`);
  process.exit(2);
}

if (!EXPLICIT_TARGETS) {
  // Default targets are the local embedded cluster; check it is up.
  const st = await statusCluster();
  if (!st.running) {
    console.error('[migrate] FAIL: cluster not running. Run: npm run start');
    process.exit(1);
  }
}

const targets = EXPLICIT_TARGETS
  ? [
      ...(process.env.CLOUD_DATABASE_URL ? [{ url: CLOUD_DATABASE_URL }] : []),
      ...(process.env.EDGE_DATABASE_URL ? [{ url: EDGE_DATABASE_URL }] : []),
    ].map((t) => ({ ...t, label: dbNameFromUrl(t.url) }))
  : [
      { db: DB_CLOUD, label: DB_CLOUD },
      { db: DB_EDGE, label: DB_EDGE },
    ];

console.log('[migrate] Backend-owned schema → TCP Postgres (additive; no drop/reset)');
for (const t of targets) {
  console.log(`  target: ${t.url ? redact(t.url) : `${t.db} (embedded cluster default)`}`);
}

const results = [];
for (const t of targets) results.push(await applyTo(t));

if (!EXPLICIT_TARGETS) {
  // Marker describes the embedded cluster only; do not overwrite it for explicit targets.
  fs.mkdirSync(DATA_ROOT, { recursive: true });
  fs.writeFileSync(
    path.join(DATA_ROOT, '.migrated'),
    JSON.stringify({ migratedAt: new Date().toISOString(), results }, null, 2) + '\n',
  );
}
console.log('[migrate] done');
