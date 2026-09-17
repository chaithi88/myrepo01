#!/usr/bin/env node
/**
 * Apply Backend-owned database/schema.sql + additive migrations to PGlite DBs.
 * Does not modify Backend migration files — adapts at apply time only.
 */
import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import {
  CLOUD_DATA,
  EDGE_DATA,
  SCHEMA_SQL,
  MIGRATION_FILES,
  DATA_ROOT,
} from './paths.mjs';
import { prepareSqlForPglite } from './sql-prep.mjs';

function mustExist(p) {
  if (!fs.existsSync(p)) throw new Error(`Missing: ${p}`);
}

async function applyTo(dataDir, label) {
  mustExist(dataDir);
  const db = await PGlite.create(dataDir);
  const applied = [];

  // Baseline: schema.sql (0001 is just \i ../schema.sql)
  const schemaRaw = fs.readFileSync(SCHEMA_SQL, 'utf8');
  const schemaPrep = prepareSqlForPglite(schemaRaw, { sourceLabel: 'database/schema.sql' });
  for (const n of schemaPrep.notes) console.log(`[migrate:${label}] ${n}`);
  await db.exec(schemaPrep.sql);
  applied.push('database/schema.sql');

  for (const migPath of MIGRATION_FILES) {
    mustExist(migPath);
    const raw = fs.readFileSync(migPath, 'utf8');
    const prep = prepareSqlForPglite(raw, { sourceLabel: path.basename(migPath) });
    for (const n of prep.notes) console.log(`[migrate:${label}] ${n}`);
    // Skip empty / comment-only
    const meaningful = prep.sql
      .split('\n')
      .filter((l) => l.trim() && !l.trim().startsWith('--'))
      .join('\n')
      .trim();
    if (!meaningful) {
      console.log(`[migrate:${label}] skip empty after prep: ${path.basename(migPath)}`);
      continue;
    }
    try {
      await db.exec(prep.sql);
      applied.push(path.relative(process.cwd(), migPath));
    } catch (e) {
      // Additive ALTER IF NOT EXISTS may still fail if column already in schema.sql
      const msg = String(e.message || e);
      if (/already exists/i.test(msg) || /duplicate column/i.test(msg)) {
        console.log(`[migrate:${label}] idempotent skip ${path.basename(migPath)}: ${msg}`);
        applied.push(`${path.basename(migPath)} (idempotent skip)`);
      } else {
        await db.close();
        throw e;
      }
    }
  }

  // Health sample: list a few core tables
  const tables = await db.query(`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public'
    ORDER BY table_name
  `);
  console.log(`[migrate:${label}] tables=${tables.rows.length}`);
  console.log(`[migrate:${label}] applied: ${applied.join(', ')}`);

  // Synthetic smoke insert (tenant only)
  await db.exec(`
    INSERT INTO tenant (id, name)
    VALUES ('11111111-1111-4111-8111-111111111101', 'Synthetic Demo Tenant')
    ON CONFLICT (id) DO NOTHING;
  `);
  const t = await db.query(`SELECT id, name FROM tenant LIMIT 1`);
  console.log(`[migrate:${label}] smoke tenant:`, t.rows[0]);

  await db.close();
  return { label, tableCount: tables.rows.length, applied };
}

mustExist(CLOUD_DATA);
mustExist(EDGE_DATA);

const results = [];
results.push(await applyTo(CLOUD_DATA, 'rideguard_cloud'));
results.push(await applyTo(EDGE_DATA, 'rideguard_edge'));

fs.mkdirSync(DATA_ROOT, { recursive: true });
fs.writeFileSync(
  `${DATA_ROOT}/.migrated`,
  JSON.stringify({ migratedAt: new Date().toISOString(), results }, null, 2) + '\n',
);
console.log('[migrate] done');
