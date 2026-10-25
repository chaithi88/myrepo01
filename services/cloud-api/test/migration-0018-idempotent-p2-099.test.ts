/**
 * TASK-P2-099 part 1 — migration 0018 is re-run safe.
 * Before P2-099, 0018's bare `ADD CONSTRAINT release_reservation_exactly_one_party` raised
 * "already exists" on any database built from database/schema.sql (which already carries the
 * constraint), so infra/tcp-postgres/migrate.mjs (fatal for 0002+) exited 1 on a fresh DB and on
 * every re-run after 0018. PGlite / the TCP test harness swallowed that as an "idempotent skip".
 * Drivers: pglite by default (+ sqljs schema parity); RG_P2099_DRIVERS=pg (with RG_QA_PG_ADMIN_URL)
 * adds a throwaway TCP Postgres via the guarded acceptance harness. Synthetic data only.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import { seedSyntheticFixture } from '../src/db/seed.js';
import { prepareSqlForPglite } from '../src/db/sql-prep.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../../..');
const MIG_DIR = path.join(REPO_ROOT, 'database/migrations');
const MIGRATIONS = fs.readdirSync(MIG_DIR).filter((f) => /^\d{4}_.*\.sql$/.test(f) && !f.startsWith('0001_')).sort();
const M0018 = '0018_p2_088_release_reservation_party.sql';
const sqlOf = (f: string) => prepareSqlForPglite(fs.readFileSync(path.join(MIG_DIR, f), 'utf8'), { sourceLabel: f }).sql;

type Driver = 'pglite' | 'pg';
const drivers: Driver[] = (process.env.RG_P2099_DRIVERS ?? 'pglite')
  .split(',').map((d) => d.trim()).filter((d): d is Driver => d === 'pglite' || d === 'pg');

describe('P2-099 0018 source shape', () => {
  it('ADD CONSTRAINT only inside a pg_constraint-guarded DO block; index IF NOT EXISTS; no destructive DDL', () => {
    const code = fs.readFileSync(path.join(MIG_DIR, M0018), 'utf8').split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
    const doBlock = code.match(/DO\s+\$(\w*)\$([\s\S]*?)\$\1\$;/);
    assert.ok(doBlock, 'has a DO $$ block');
    assert.match(doBlock[2]!, /IF NOT EXISTS\s*\(\s*SELECT 1 FROM pg_constraint[\s\S]*conname = 'release_reservation_exactly_one_party'[\s\S]*conrelid = 'release_reservation'::regclass/);
    assert.match(doBlock[2]!, /ADD CONSTRAINT release_reservation_exactly_one_party CHECK[\s\S]*NOT VALID/);
    const outside = code.replace(doBlock[0], '');
    assert.equal(/ADD CONSTRAINT/i.test(outside), false, 'no unguarded ADD CONSTRAINT');
    assert.match(outside, /CREATE UNIQUE INDEX IF NOT EXISTS release_reservation_one_commit_per_visit_student/);
    assert.match(outside, /VALIDATE CONSTRAINT release_reservation_exactly_one_party/);
    assert.equal(/\bDROP\s+(TABLE|COLUMN|CONSTRAINT|INDEX)\b|\bTRUNCATE\b|\bDELETE\s+FROM\b|\bUPDATE\s+\w+\s+SET\b/i.test(code), false);
  });

  it('no migration 0002+ has a bare ADD CONSTRAINT / CREATE TABLE / CREATE INDEX without a guard', () => {
    for (const f of MIGRATIONS) {
      const code = fs.readFileSync(path.join(MIG_DIR, f), 'utf8').split('\n').filter((l) => !l.trim().startsWith('--')).join('\n')
        .replace(/DO\s+\$(\w*)\$[\s\S]*?\$\1\$;/g, '');
      assert.equal(/ADD\s+CONSTRAINT/i.test(code), false, `${f}: unguarded ADD CONSTRAINT`);
      assert.equal(/CREATE\s+(UNIQUE\s+)?INDEX\s+(?!IF\s+NOT\s+EXISTS)/i.test(code), false, `${f}: CREATE INDEX without IF NOT EXISTS`);
      assert.equal(/CREATE\s+TABLE\s+(?!IF\s+NOT\s+EXISTS)/i.test(code), false, `${f}: CREATE TABLE without IF NOT EXISTS`);
      assert.equal(/ADD\s+COLUMN\s+(?!IF\s+NOT\s+EXISTS)/i.test(code), false, `${f}: ADD COLUMN without IF NOT EXISTS`);
    }
  });
});

describe('P2-099 sqljs parity: schema.sqlite.sql carries the 0018 shape', () => {
  it('XOR party CHECK enforced and partial unique index present', async () => {
    const db = await openCloudDb({ driver: 'sqljs', filePath: null, seed: seedSyntheticFixture });
    try {
      const idx = await db.get<{ name: string }>(`SELECT name FROM sqlite_master WHERE type='index' AND name='release_reservation_one_commit_per_visit_student'`);
      assert.ok(idx);
      const t = await db.get<{ sql: string }>(`SELECT sql FROM sqlite_master WHERE type='table' AND name='release_reservation'`);
      assert.match(t!.sql, /CONSTRAINT release_reservation_exactly_one_party CHECK/);
      const s = await db.get<{ id: string; tenant_id: string; school_id: string }>(`SELECT id, tenant_id, school_id FROM dismissal_session LIMIT 1`);
      const st = await db.get<{ id: string }>(`SELECT id FROM student WHERE school_id = ? LIMIT 1`, [s!.school_id]);
      await assert.rejects(
        db.run(`INSERT INTO release_reservation (id, tenant_id, school_id, session_id, delegation_id, guardian_user_id, student_id, authorization_revision, edge_epoch, idempotency_key, expires_at)
                VALUES (?, ?, ?, ?, NULL, NULL, ?, 0, 1, ?, '2026-10-25T21:00:00Z')`, [randomUUID(), s!.tenant_id, s!.school_id, s!.id, st!.id, `p2099-${randomUUID()}`]),
        /CHECK constraint failed/i,
      );
    } finally {
      await db.close();
    }
  });
});

for (const driver of drivers) {
  describe(`P2-099 migration 0018 re-run safety (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let dropDb: (() => Promise<void>) | null = null;
    let dbUrl: string | null = null;
    let applyProductSchema: ((url: string) => Promise<string[]>) | null = null;

    before(async () => {
      if (driver === 'pg') {
        const harness = '../../../tests/acceptance/tcp-pg-harness.js';
        const h = (await import(harness)) as {
          openTcpPgStore: () => Promise<{ db: DbClient; info: { database: string; dropDatabase: () => Promise<void> } }>;
          applyProductSchema: (url: string) => Promise<string[]>;
        };
        const opened = await h.openTcpPgStore();
        db = opened.db;
        dropDb = opened.info.dropDatabase;
        const u = new URL(String(process.env.RG_QA_PG_ADMIN_URL));
        u.pathname = `/${opened.info.database}`;
        dbUrl = u.toString();
        applyProductSchema = h.applyProductSchema;
      } else {
        db = await openCloudDb({ driver: 'pglite', pgliteMemory: true, seed: seedSyntheticFixture });
      }
    });
    after(async () => {
      await db.close();
      if (dropDb) await dropDb();
    });

    const counts = async () => {
      const tables = await db.all<{ table_name: string }>(
        `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name`,
      );
      const out: Record<string, number> = {};
      for (const { table_name } of tables) out[table_name] = Number((await db.get<{ n: number }>(`SELECT count(*) AS n FROM "${table_name}"`))!.n);
      return out;
    };
    const shape = async () => ({
      constraint: await db.all(`SELECT conname, convalidated FROM pg_constraint WHERE conrelid = 'release_reservation'::regclass AND conname = 'release_reservation_exactly_one_party'`),
      index: (await db.all<{ indexname: string }>(`SELECT indexname FROM pg_indexes WHERE tablename = 'release_reservation' AND indexname = 'release_reservation_one_commit_per_visit_student'`)).map((r) => r.indexname),
      nullable: await db.all(`SELECT column_name, is_nullable FROM information_schema.columns WHERE table_name = 'release_reservation' AND column_name IN ('delegation_id','guardian_user_id','visit_party_id') ORDER BY column_name`),
    });
    const expectedShape = {
      constraint: [{ conname: 'release_reservation_exactly_one_party', convalidated: true }],
      index: ['release_reservation_one_commit_per_visit_student'],
      nullable: [
        { column_name: 'delegation_id', is_nullable: 'YES' },
        { column_name: 'guardian_user_id', is_nullable: 'YES' },
        { column_name: 'visit_party_id', is_nullable: 'YES' },
      ],
    };

    it('fresh schema.sql DB: every migration 0002+ applies without error, twice (no "already exists")', async () => {
      for (const pass of [1, 2]) {
        for (const f of MIGRATIONS) {
          await assert.doesNotReject(db.exec(sqlOf(f)), `pass ${pass}: ${f}`);
        }
      }
      assert.deepEqual(await shape(), expectedShape);
    });

    if (driver === 'pg') {
      it('TCP harness applyProductSchema re-run: no migration falls back to "idempotent skip"', async () => {
        const applied = await applyProductSchema!(dbUrl!);
        const skipped = applied.filter((a) => a.includes('idempotent skip') && !a.startsWith('database/schema.sql'));
        assert.deepEqual(skipped, [], applied.join('\n'));
        assert.ok(applied.includes(M0018), applied.join('\n'));
      });
    }

    it('pre-0018 shaped table with a legacy delegation reservation: 0018 applies twice, rows preserved, constraint validated', async () => {
      const del = await db.get<{ id: string; tenant_id: string; school_id: string; student_id: string }>(
        `SELECT id, tenant_id, school_id, student_id FROM delegation ORDER BY id LIMIT 1`,
      );
      const ses = await db.get<{ id: string }>(`SELECT id FROM dismissal_session WHERE school_id = ? ORDER BY id LIMIT 1`, [del!.school_id]);
      const resId = randomUUID();
      await db.run(
        `INSERT INTO release_reservation (id, tenant_id, school_id, session_id, delegation_id, student_id, authorization_revision, edge_epoch, idempotency_key, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, 1, ?, '2026-10-25T21:00:00Z')`,
        [resId, del!.tenant_id, del!.school_id, ses!.id, del!.id, del!.student_id, `p2099-${randomUUID()}`],
      );
      const nullDelegation = Number((await db.get<{ n: number }>(`SELECT count(*) AS n FROM release_reservation WHERE delegation_id IS NULL`))!.n);
      assert.equal(nullDelegation, 0, 'test precondition: only delegation-party rows');
      // Rewind release_reservation to its 0017 shape (test-only in-memory / throwaway DB).
      await db.exec(`
        ALTER TABLE release_reservation DROP CONSTRAINT release_reservation_exactly_one_party;
        DROP INDEX release_reservation_one_commit_per_visit_student;
        ALTER TABLE release_reservation DROP COLUMN guardian_user_id;
        ALTER TABLE release_reservation DROP COLUMN visit_party_id;
        ALTER TABLE release_reservation ALTER COLUMN delegation_id SET NOT NULL;`);
      const pre = await shape();
      assert.deepEqual(pre.constraint, []);
      assert.deepEqual(pre.index, []);
      const before = await counts();
      const rowBefore = await db.get(`SELECT id, delegation_id, student_id, release_commit_id FROM release_reservation WHERE id = ?`, [resId]);
      await db.exec(sqlOf(M0018));
      await db.exec(sqlOf(M0018));
      assert.deepEqual(await counts(), before, 'row counts identical');
      assert.deepEqual(await db.get(`SELECT id, delegation_id, student_id, release_commit_id FROM release_reservation WHERE id = ?`, [resId]), rowBefore);
      assert.deepEqual(await shape(), expectedShape);
      // The CHECK is live: a party-less row is refused.
      await assert.rejects(
        db.run(
          `INSERT INTO release_reservation (id, tenant_id, school_id, session_id, delegation_id, guardian_user_id, student_id, authorization_revision, edge_epoch, idempotency_key, expires_at)
           VALUES (?, ?, ?, ?, NULL, NULL, ?, 0, 1, ?, '2026-10-25T21:00:00Z')`,
          [randomUUID(), del!.tenant_id, del!.school_id, ses!.id, del!.student_id, `p2099-${randomUUID()}`],
        ),
        /release_reservation_exactly_one_party/,
      );
    });
  });
}
