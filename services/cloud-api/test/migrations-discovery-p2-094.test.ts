/**
 * TASK-P2-094 Part 2 — migration discovery + execution on every driver, incl. 0018.
 *  - Discovery: database/migrations 0002+ == PGlite MIGRATION_FILES == infra/tcp-postgres listAdditiveMigrations();
 *    every ALTER TABLE … ADD COLUMN in 0002+ is in SQLITE_ADDITIVE_COLUMNS (sql.js old-file path).
 *  - Fresh open on each driver: 0018 columns (and on PG: nullable delegation_id, XOR CHECK, partial unique index).
 *  - PGlite on-disk pre-0018 store → reopen applies 0018.
 *  - TCP pg (only when 'pg' in RG_P2094_DRIVERS; needs RG_QA_PG_ADMIN_URL to a throwaway loopback server):
 *    the product runner infra/tcp-postgres/migrate.mjs on a fresh DB, a re-run, and a pre-0018 DB.
 * Synthetic only; throwaway DBs are dropped.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pg from 'pg';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import { seedSyntheticFixture } from '../src/db/seed.js';
import { SQLITE_ADDITIVE_COLUMNS } from '../src/db/sqlite-additive-columns.js';

type Driver = 'sqljs' | 'pglite' | 'pg';
const drivers: Driver[] = (process.env.RG_P2094_DRIVERS ?? 'sqljs,pglite')
  .split(',').map((d) => d.trim()).filter((d): d is Driver => d === 'sqljs' || d === 'pglite' || d === 'pg');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const MIG_DIR = path.join(ROOT, 'database', 'migrations');
const additive = fs.readdirSync(MIG_DIR).filter((f) => /^\d+_.*\.sql$/i.test(f) && !f.startsWith('0001_')).sort();

const DOWNGRADE_0018 = `
  ALTER TABLE release_reservation DROP CONSTRAINT IF EXISTS release_reservation_exactly_one_party;
  DROP INDEX IF EXISTS release_reservation_one_commit_per_visit_student;
  ALTER TABLE release_reservation DROP COLUMN IF EXISTS guardian_user_id;
  ALTER TABLE release_reservation DROP COLUMN IF EXISTS visit_party_id;
  ALTER TABLE release_reservation ALTER COLUMN delegation_id SET NOT NULL;`;

async function pgShape(q: (sql: string) => Promise<Array<Record<string, unknown>>>) {
  const cols = await q(`SELECT column_name, is_nullable FROM information_schema.columns WHERE table_name = 'release_reservation'`);
  const con = await q(`SELECT conname, convalidated FROM pg_constraint WHERE conname = 'release_reservation_exactly_one_party'`);
  const idx = await q(`SELECT indexdef FROM pg_indexes WHERE indexname = 'release_reservation_one_commit_per_visit_student'`);
  const by = new Map(cols.map((c) => [String(c.column_name), String(c.is_nullable)]));
  return {
    guardian_user_id: by.has('guardian_user_id'),
    visit_party_id: by.has('visit_party_id'),
    delegationNullable: by.get('delegation_id') === 'YES',
    check: con.length === 1 && (con[0]!.convalidated === true || con[0]!.convalidated === 't'),
    index: idx.length === 1 && /UNIQUE/i.test(String(idx[0]!.indexdef)) && /release_commit_id IS NOT NULL/i.test(String(idx[0]!.indexdef)),
  };
}
const FULL = { guardian_user_id: true, visit_party_id: true, delegationNullable: true, check: true, index: true };

describe('P2-094 migration discovery (driver-independent)', () => {
  it('PGlite MIGRATION_FILES lists exactly database/migrations 0002+ in order (incl. 0018)', () => {
    const src = fs.readFileSync(path.join(ROOT, 'services/cloud-api/src/db/pglite-store.ts'), 'utf8');
    const listed = [...src.matchAll(/database\/migrations\/(\d{4}_[^'"]+\.sql)/g)].map((m) => m[1]);
    assert.deepEqual(listed, additive);
    assert.ok(additive.includes('0018_p2_088_release_reservation_party.sql'));
  });
  it('infra/tcp-postgres listAdditiveMigrations() (product + QA harness runner) == database/migrations 0002+', async () => {
    const paths = (await import(pathToFileURL(path.join(ROOT, 'infra/tcp-postgres/paths.mjs')).href)) as { listAdditiveMigrations: () => string[] };
    assert.deepEqual(paths.listAdditiveMigrations().map((p) => path.basename(p)), additive);
  });
  it('every ALTER TABLE … ADD COLUMN in 0002+ is in SQLITE_ADDITIVE_COLUMNS (old sql.js files)', () => {
    const have = new Set(SQLITE_ADDITIVE_COLUMNS.map((c) => `${c.table}.${c.column}`));
    const missing: string[] = [];
    for (const f of additive) {
      const sql = fs.readFileSync(path.join(MIG_DIR, f), 'utf8').replace(/--.*$/gm, '');
      for (const m of sql.matchAll(/ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(\w+)([\s\S]*?);/gi)) {
        for (const c of m[2]!.matchAll(/ADD\s+COLUMN\s+(?:IF\s+NOT\s+EXISTS\s+)?(\w+)/gi)) {
          if (!have.has(`${m[1]}.${c[1]}`)) missing.push(`${f}: ${m[1]}.${c[1]}`);
        }
      }
    }
    assert.deepEqual(missing, []);
  });
});

for (const driver of drivers) {
  describe(`P2-094 migrations execute (${driver})`, { concurrency: 1 }, () => {
    it('fresh open: 0018 columns exist (PG: delegation_id nullable, XOR CHECK validated, partial unique index)', async () => {
      if (driver === 'sqljs') {
        const db = await openCloudDb({ driver: 'sqljs', filePath: null, seed: seedSyntheticFixture });
        try {
          const cols = await db.all<{ name: string; notnull: number }>(`PRAGMA table_info(release_reservation)`);
          const by = new Map(cols.map((c) => [c.name, Number(c.notnull)]));
          assert.ok(by.has('guardian_user_id') && by.has('visit_party_id'), JSON.stringify(cols));
          assert.equal(by.get('delegation_id'), 0, 'delegation_id nullable on a fresh sql.js file');
        } finally { await db.close(); }
        return;
      }
      let db: DbClient; let drop: (() => Promise<void>) | null = null;
      if (driver === 'pglite') db = await openCloudDb({ driver: 'pglite', pgliteMemory: true, seed: seedSyntheticFixture });
      else {
        const harness = '../../../tests/acceptance/tcp-pg-harness.js';
        const { openTcpPgStore } = (await import(harness)) as { openTcpPgStore: () => Promise<{ db: DbClient; info: { dropDatabase: () => Promise<void> } }> };
        const o = await openTcpPgStore(); db = o.db; drop = o.info.dropDatabase;
      }
      try {
        assert.deepEqual(await pgShape((s) => db.all(s)), FULL);
      } finally { await db.close(); if (drop) await drop(); }
    });

    if (driver === 'pglite') {
      it('on-disk PGlite store downgraded to pre-0018 → reopen applies 0018; seeded rows kept', async () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rg-p2094-pglite-'));
        try {
          let db = await openCloudDb({ driver: 'pglite', pgliteDataDir: dir, seed: seedSyntheticFixture });
          const tenants = Number((await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM tenant`))!.n);
          await db.exec(DOWNGRADE_0018);
          assert.deepEqual(await pgShape((s) => db.all(s)), { guardian_user_id: false, visit_party_id: false, delegationNullable: false, check: false, index: false });
          await db.close();
          db = await openCloudDb({ driver: 'pglite', pgliteDataDir: dir, seed: seedSyntheticFixture });
          try {
            assert.deepEqual(await pgShape((s) => db.all(s)), FULL);
            assert.equal(Number((await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM tenant`))!.n), tenants);
          } finally { await db.close(); }
        } finally { fs.rmSync(dir, { recursive: true, force: true }); }
      });
    }

    if (driver === 'pg') {
      it('product runner infra/tcp-postgres/migrate.mjs: fresh DB, re-run, and pre-0018 DB all exit 0 with 0018 applied', async () => {
        const admin = process.env.RG_QA_PG_ADMIN_URL;
        assert.ok(admin, 'RG_QA_PG_ADMIN_URL required');
        const u = new URL(admin!);
        assert.ok(['127.0.0.1', 'localhost', '::1'].includes(u.hostname) && u.port !== '5432' && u.port !== '', 'throwaway loopback only');
        const name = `rg_p2094_mig_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
        const ac = new pg.Client({ connectionString: admin }); await ac.connect();
        await ac.query(`CREATE DATABASE ${name}`); await ac.end();
        const dbUrl = new URL(admin!); dbUrl.pathname = `/${name}`;
        const migrate = () => spawnSync(process.execPath, [path.join(ROOT, 'infra/tcp-postgres/migrate.mjs')], {
          env: { ...process.env, CLOUD_DATABASE_URL: dbUrl.toString(), EDGE_DATABASE_URL: '' }, encoding: 'utf8',
        });
        const c = new pg.Client({ connectionString: dbUrl.toString() });
        try {
          const r1 = migrate();
          assert.equal(r1.status, 0, `fresh: ${r1.stderr || r1.stdout}`);
          assert.match(r1.stdout, /0018_p2_088_release_reservation_party\.sql/);
          const r2 = migrate();
          assert.equal(r2.status, 0, `re-run: ${r2.stderr || r2.stdout}`);
          await c.connect();
          const q = async (s: string) => (await c.query(s)).rows as Array<Record<string, unknown>>;
          assert.deepEqual(await pgShape(q), FULL);
          await c.query(DOWNGRADE_0018);
          assert.equal((await pgShape(q)).guardian_user_id, false);
          const r3 = migrate();
          assert.equal(r3.status, 0, `pre-0018: ${r3.stderr || r3.stdout}`);
          assert.deepEqual(await pgShape(q), FULL);
          const r4 = migrate();
          assert.equal(r4.status, 0, `re-run after upgrade: ${r4.stderr || r4.stdout}`);
        } finally {
          await c.end().catch(() => {});
          const ad = new pg.Client({ connectionString: admin }); await ad.connect();
          await ad.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`); await ad.end();
        }
      });
    }
  });
}
