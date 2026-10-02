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

async function applyTo(dbName) {
  const client = new pg.Client({ ...connectionConfig(dbName), connectionTimeoutMillis: 5000 });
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
        if (/already exists/i.test(msg) || /duplicate column/i.test(msg)) {
          console.log(`[migrate:${dbName}] idempotent skip ${path.basename(migPath)}: ${msg.split('\n')[0]}`);
          applied.push(`${path.basename(migPath)} (idempotent skip)`);
        } else {
          throw e;
        }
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

const st = await statusCluster();
if (!st.running) {
  console.error('[migrate] FAIL: cluster not running. Run: npm run start');
  process.exit(1);
}

console.log('[migrate] Backend-owned schema → TCP Postgres');
console.log(`  cloud: ${CLOUD_DATABASE_URL}`);
console.log(`  edge:  ${EDGE_DATABASE_URL}`);

const results = [];
results.push(await applyTo(DB_CLOUD));
results.push(await applyTo(DB_EDGE));

fs.mkdirSync(DATA_ROOT, { recursive: true });
fs.writeFileSync(
  path.join(DATA_ROOT, '.migrated'),
  JSON.stringify({ migratedAt: new Date().toISOString(), results }, null, 2) + '\n',
);
console.log('[migrate] done');
