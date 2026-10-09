/**
 * P2-042e: an EXISTING sql.js SQLite file (CLOUD_SQLITE_PATH / services/cloud-api/data/
 * rideguard-local.sqlite) must gain migration 0011–0014 additive columns on open.
 * schema.sqlite.sql only declares them inside CREATE TABLE IF NOT EXISTS.
 * Temp files only; never opens a live demo DB.
 */
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import initSqlJs from 'sql.js';
import { SqliteDb } from '../src/db/client.js';
import {
  SQLITE_ADDITIVE_COLUMNS,
  applySqliteAdditiveColumns,
} from '../src/db/sqlite-additive-columns.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../../..');
const SCHEMA = path.join(REPO_ROOT, 'database/sqlite/schema.sqlite.sql');
const MIGRATIONS = path.join(REPO_ROOT, 'database/migrations');
const COMMITTED_OLD_FILE = path.join(
  REPO_ROOT,
  'evidence/test-runs/2026-10-02-p2-028/rideguard-qa-p2028.sqlite',
);

const SQL = await initSqlJs({
  locateFile: (file: string) => path.join(REPO_ROOT, 'node_modules/sql.js/dist', file),
});

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rg-p2042e-'));
after(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

/** Pre-0013 shapes (0011/0012 already applied except where noted), as an older file would hold. */
const PRE_0013_SQL = `
CREATE TABLE membership (
  id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, school_id TEXT NOT NULL, user_id TEXT NOT NULL,
  roles_json TEXT NOT NULL, created_at TEXT NOT NULL, deactivated_at TEXT,
  UNIQUE (school_id, user_id)
);
CREATE TABLE idempotency_record (
  actor_id TEXT NOT NULL, route TEXT NOT NULL, target TEXT NOT NULL, key TEXT NOT NULL,
  request_hash TEXT NOT NULL, response_body TEXT, created_at TEXT NOT NULL,
  PRIMARY KEY (actor_id, route, target, key)
);
CREATE TABLE student_dismissal (
  id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, school_id TEXT NOT NULL, session_id TEXT NOT NULL,
  student_id TEXT NOT NULL, visit_id TEXT, state TEXT NOT NULL, release_commit_id TEXT,
  version INTEGER NOT NULL DEFAULT 1, UNIQUE (session_id, student_id)
);
CREATE TABLE exception_case (
  id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, school_id TEXT NOT NULL, session_id TEXT,
  type TEXT NOT NULL, state TEXT NOT NULL, created_at TEXT NOT NULL,
  reason TEXT, version INTEGER NOT NULL DEFAULT 1, student_id TEXT, dismissal_id TEXT,
  visit_id TEXT, lane_id TEXT, family_label TEXT, restriction_detail TEXT, evidence_summary TEXT,
  policy_summary TEXT, prior_actions_json TEXT NOT NULL DEFAULT '[]',
  allowed_resolutions_json TEXT NOT NULL DEFAULT '[]', evidence_refs_json TEXT NOT NULL DEFAULT '[]',
  secondary_reviewer_required INTEGER NOT NULL DEFAULT 0, secondary_reviewer_user_id TEXT,
  resolution TEXT, resolved_at TEXT, opened_at TEXT, actor_id TEXT, actor_role TEXT
);
-- P2-042 (0013) shape, before 0014 added proposal_id / proposal_revision.
CREATE TABLE exception_secondary_approval (
  id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL, school_id TEXT NOT NULL, exception_id TEXT NOT NULL,
  reviewer_user_id TEXT NOT NULL, reviewer_role TEXT NOT NULL, proposer_user_id TEXT NOT NULL,
  proposed_resolution TEXT NOT NULL, evidence_revision TEXT NOT NULL, proposal_digest TEXT NOT NULL,
  valid INTEGER NOT NULL DEFAULT 1, approved_at TEXT NOT NULL, invalidated_at TEXT, audit_id TEXT
);
INSERT INTO membership VALUES ('m-1','t-1','s-1','u-1','["pickup_staff"]','2026-10-01T00:00:00.000Z',NULL);
INSERT INTO membership VALUES ('m-2','t-1','s-1','u-2','["school_admin"]','2026-10-01T00:00:00.000Z','2026-10-02T00:00:00.000Z');
INSERT INTO idempotency_record VALUES ('u-1','POST /x','tgt','k1','h1','{"ok":true}','2026-10-01T00:00:00.000Z');
INSERT INTO student_dismissal VALUES ('d-1','t-1','s-1','sess-1','stu-1',NULL,'held',NULL,3);
INSERT INTO exception_case (id,tenant_id,school_id,session_id,type,state,created_at,reason,version,student_id)
  VALUES ('e-1','t-1','s-1',NULL,'unknown_tag','open','2026-10-01T00:00:00.000Z','r',2,'stu-1');
INSERT INTO exception_secondary_approval VALUES
  ('a-1','t-1','s-1','e-1','u-2','school_admin','u-1','correct_misread_plate','rev-1','dig',1,'2026-10-01T00:00:00.000Z',NULL,NULL);
`;

const FIXTURE_TABLES = [
  'membership',
  'idempotency_record',
  'student_dismissal',
  'exception_case',
  'exception_secondary_approval',
] as const;

function columnsOf(db: InstanceType<typeof SQL.Database>, table: string): string[] {
  const res = db.exec(`PRAGMA table_info(${table})`);
  return res.length ? res[0].values.map((r) => String(r[1])) : [];
}

function snapshot(db: InstanceType<typeof SQL.Database>, table: string, cols: string[]): unknown[][] {
  const res = db.exec(`SELECT ${cols.join(', ')} FROM ${table} ORDER BY rowid`);
  return res.length ? res[0].values : [];
}

function writeFixture(file: string, sql: string): void {
  const db = new SQL.Database();
  db.exec(sql);
  fs.writeFileSync(file, Buffer.from(db.export()));
  db.close();
}

function readFile(file: string) {
  return new SQL.Database(fs.readFileSync(file));
}

describe('P2-042e SQLite additive columns on an existing file', () => {
  it('lists every ADD COLUMN from database/migrations', () => {
    const listed = new Set(SQLITE_ADDITIVE_COLUMNS.map((c) => `${c.table}.${c.column}`));
    const missing: string[] = [];
    for (const f of fs.readdirSync(MIGRATIONS).filter((n) => n.endsWith('.sql')).sort()) {
      const sql = fs.readFileSync(path.join(MIGRATIONS, f), 'utf8').replace(/--[^\n]*/g, '');
      const re = /ALTER\s+TABLE\s+(\w+)\s+ADD\s+COLUMN\s+(?:IF\s+NOT\s+EXISTS\s+)?(\w+)/gi;
      for (const m of sql.matchAll(re)) {
        const key = `${m[1].toLowerCase()}.${m[2].toLowerCase()}`;
        if (!listed.has(key)) missing.push(`${f}: ${key}`);
      }
    }
    assert.deepEqual(missing, []);
  });

  it('every listed column exists in schema.sqlite.sql with matching NOT NULL / default', () => {
    const fresh = new SQL.Database();
    fresh.exec(fs.readFileSync(SCHEMA, 'utf8'));
    // Fresh schema: nothing to add.
    assert.deepEqual(applySqliteAdditiveColumns(fresh), []);
    for (const c of SQLITE_ADDITIVE_COLUMNS) {
      const info = fresh.exec(`PRAGMA table_info(${c.table})`)[0]?.values ?? [];
      const row = info.find((r) => r[1] === c.column);
      assert.ok(row, `${c.table}.${c.column} missing from schema.sqlite.sql`);
      const notNull = /NOT NULL/i.test(c.definition);
      if (notNull) {
        // Added NOT NULL columns must carry a default (SQLite and Postgres both require it).
        assert.match(c.definition, /DEFAULT/i, `${c.table}.${c.column} NOT NULL without DEFAULT`);
      }
      if (row[3] === 0) assert.equal(notNull, false, `${c.table}.${c.column} nullability`);
    }
    fresh.close();
  });

  it('pre-0013 file: open twice adds 0013/0014 (and 0011/0012) columns, rows unchanged', async () => {
    const file = path.join(tmpDir, 'pre-0013.sqlite');
    writeFixture(file, PRE_0013_SQL);

    const old = readFile(file);
    const before = new Map<string, { cols: string[]; rows: unknown[][] }>();
    for (const t of FIXTURE_TABLES) {
      const cols = columnsOf(old, t);
      before.set(t, { cols, rows: snapshot(old, t, cols) });
    }
    assert.ok(!columnsOf(old, 'exception_case').includes('delegation_id'));
    assert.ok(!columnsOf(old, 'student_dismissal').includes('held_responsible_staff_id'));
    assert.ok(!columnsOf(old, 'exception_secondary_approval').includes('proposal_id'));
    assert.ok(!columnsOf(old, 'exception_secondary_approval').includes('proposal_revision'));
    old.close();

    for (let pass = 0; pass < 2; pass++) {
      const db = await SqliteDb.open({ filePath: file });
      await db.close();
    }

    const up = readFile(file);
    try {
      assert.ok(columnsOf(up, 'exception_case').includes('delegation_id'));
      assert.ok(columnsOf(up, 'student_dismissal').includes('held_responsible_staff_id'));
      assert.ok(columnsOf(up, 'exception_secondary_approval').includes('proposal_id'));
      assert.ok(columnsOf(up, 'exception_secondary_approval').includes('proposal_revision'));
      assert.ok(columnsOf(up, 'membership').includes('version'));
      assert.ok(columnsOf(up, 'idempotency_record').includes('response_status'));
      // New tables from 0013/0014 created by CREATE TABLE IF NOT EXISTS.
      assert.ok(columnsOf(up, 'exception_resolution_proposal').includes('revision'));
      assert.ok(columnsOf(up, 'session_closure_report').length > 0);

      // Existing rows unchanged in their original columns; no rows added or removed.
      for (const t of FIXTURE_TABLES) {
        const b = before.get(t)!;
        assert.deepEqual(snapshot(up, t, b.cols), b.rows, `${t} rows changed`);
      }
      // New columns read as NULL or the migration default.
      assert.deepEqual(up.exec('SELECT version FROM membership ORDER BY rowid')[0].values, [[1], [1]]);
      assert.deepEqual(up.exec('SELECT response_status FROM idempotency_record')[0].values, [[0]]);
      assert.deepEqual(up.exec('SELECT delegation_id FROM exception_case')[0].values, [[null]]);
      assert.deepEqual(up.exec('SELECT held_responsible_staff_id FROM student_dismissal')[0].values, [[null]]);
      assert.deepEqual(
        up.exec('SELECT proposal_id, proposal_revision FROM exception_secondary_approval')[0].values,
        [[null, null]],
      );
      // Each column added exactly once (second open was a no-op).
      for (const t of FIXTURE_TABLES) {
        const cols = columnsOf(up, t);
        assert.equal(new Set(cols).size, cols.length, `${t} duplicate columns`);
      }
      assert.deepEqual(applySqliteAdditiveColumns(up), []);
    } finally {
      up.close();
    }
  });

  it('committed pre-0011 demo file (copied to temp) upgrades and stays readable', async () => {
    assert.ok(fs.existsSync(COMMITTED_OLD_FILE));
    const file = path.join(tmpDir, 'p2028-copy.sqlite');
    fs.copyFileSync(COMMITTED_OLD_FILE, file);
    const originalBytes = fs.readFileSync(COMMITTED_OLD_FILE);

    const old = readFile(file);
    const tables = old
      .exec("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")[0]
      .values.map((r) => String(r[0]));
    const before = new Map<string, { cols: string[]; rows: unknown[][] }>();
    for (const t of tables) {
      const cols = columnsOf(old, t);
      before.set(t, { cols, rows: snapshot(old, t, cols) });
    }
    assert.ok(!columnsOf(old, 'membership').includes('version'));
    old.close();

    for (let pass = 0; pass < 2; pass++) {
      const db = await SqliteDb.open({ filePath: file });
      const row = await db.get<{ version: number }>('SELECT version FROM membership LIMIT 1');
      assert.equal(row?.version, 1);
      await db.close();
    }

    const up = readFile(file);
    try {
      for (const t of tables) {
        const b = before.get(t)!;
        assert.deepEqual(snapshot(up, t, b.cols), b.rows, `${t} rows changed`);
      }
      assert.ok(columnsOf(up, 'student_dismissal').includes('held_responsible_staff_id'));
      assert.ok(columnsOf(up, 'audit_event').includes('session_id'));
      assert.ok(columnsOf(up, 'pickup_plan_change_request').includes('cancel_reason'));
      assert.ok(columnsOf(up, 'exception_secondary_approval').includes('proposal_id'));
      assert.deepEqual(applySqliteAdditiveColumns(up), []);
    } finally {
      up.close();
    }
    // The committed evidence file itself is never written.
    assert.ok(fs.readFileSync(COMMITTED_OLD_FILE).equals(originalBytes));
  });
});
