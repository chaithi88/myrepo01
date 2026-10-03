/**
 * P2-039: Postgres idempotency_record.response_status and sticky-tenant backfill.
 * In-memory PGlite only. Does not open TCP ports or the preserved demo database.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import { seedSyntheticFixture } from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { completeIdempotent } from '../src/services/idempotency.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../../..');
const MIGRATION_SQL = fs.readFileSync(
  path.join(REPO_ROOT, 'database/migrations/0012_p2_039_idempotency_response_status.sql'),
  'utf8',
);
const BACKFILL_SQL = fs.readFileSync(
  path.join(REPO_ROOT, 'database/backfill/p2_039_user_oak_exception_cover.sql'),
  'utf8',
);

const COVER = IDS.userOakExceptionCover;
const MEMBERSHIP = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9';

let db: DbClient;

function rolesOf(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  if (value == null) return [];
  return String(value).replace(/[{}"]/g, '').split(',').filter(Boolean);
}

before(async () => {
  db = await openCloudDb({
    driver: 'pglite',
    pgliteMemory: true,
    seed: seedSyntheticFixture,
  });
});

after(async () => {
  await db.close();
});

describe('P2-039 postgres cancel column and staff backfill', { concurrency: 1 }, () => {
  it('schema.sql and migration 0012 add response_status without dropping rows', async () => {
    const schema = fs.readFileSync(path.join(REPO_ROOT, 'database/schema.sql'), 'utf8');
    const sqlite = fs.readFileSync(path.join(REPO_ROOT, 'database/sqlite/schema.sqlite.sql'), 'utf8');
    assert.match(schema, /response_status INTEGER NOT NULL/);
    assert.match(sqlite, /response_status INTEGER NOT NULL/);
    assert.match(MIGRATION_SQL, /ADD COLUMN IF NOT EXISTS response_status INTEGER NOT NULL DEFAULT 0/);
    assert.equal(/DROP TABLE|TRUNCATE|DELETE FROM/i.test(MIGRATION_SQL), false);

    await db.run(
      `INSERT INTO idempotency_record
        (actor_id, route, target, key, request_hash, response_status, response_body)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ['actor-p2039', 'POST /cancel', 'target-1', 'key-1', 'hash-1', 201, '{"ok":true}'],
    );
    await db.exec('ALTER TABLE idempotency_record DROP COLUMN response_status');
    await db.exec(MIGRATION_SQL);
    await db.exec(MIGRATION_SQL);

    const row = await db.get<{ request_hash: string; response_status: number; response_body: string }>(
      `SELECT request_hash, response_status, response_body
         FROM idempotency_record
        WHERE actor_id = ? AND key = ?`,
      ['actor-p2039', 'key-1'],
    );
    assert.ok(row);
    assert.equal(row.request_hash, 'hash-1');
    assert.equal(Number(row.response_status), 0);
    const body = typeof row.response_body === 'string' ? row.response_body : JSON.stringify(row.response_body);
    assert.equal(body, '{"ok":true}');

    await completeIdempotent(db, {
      actorId: 'actor-p2039',
      route: 'POST /cancel',
      target: 'target-2',
      key: 'key-2',
      requestBody: { expectedVersion: 1 },
      status: 200,
      body: { state: 'cancelled' },
    });
    const written = await db.get<{ response_status: number }>(
      `SELECT response_status FROM idempotency_record WHERE key = ?`,
      ['key-2'],
    );
    assert.equal(Number(written?.response_status), 200);
  });

  it('backfill inserts the missing pickup_staff user only, and is idempotent', async () => {
    const backfillSql = BACKFILL_SQL.split('\n').filter((line) => !line.trim().startsWith('--')).join('\n');
    assert.equal(backfillSql.includes('exception_operator'), false);
    assert.equal(/DELETE FROM|TRUNCATE|UPDATE\s/i.test(backfillSql), false);

    const beforeUsers = Number((await db.get<{ c: number }>('SELECT COUNT(*) AS c FROM app_user'))?.c);
    const beforeMemberships = Number((await db.get<{ c: number }>('SELECT COUNT(*) AS c FROM membership'))?.c);
    const rccBefore = rolesOf(
      (await db.get<{ roles: unknown }>(
        `SELECT roles FROM membership WHERE user_id = ? AND school_id = ?`,
        [IDS.userOakRcc, IDS.schoolOak],
      ))?.roles,
    );
    assert.deepEqual(rccBefore, ['rcc_operator', 'pickup_staff']);

    await db.run(`DELETE FROM membership WHERE user_id = ?`, [COVER]);
    await db.run(`DELETE FROM app_user WHERE id = ?`, [COVER]);
    const missing = await db.get(`SELECT id FROM app_user WHERE id = ?`, [COVER]);
    assert.equal(missing, undefined);

    await db.exec(BACKFILL_SQL);
    await db.exec(BACKFILL_SQL);

    const user = await db.get<{ display_name: string; email: string }>(
      `SELECT display_name, email FROM app_user WHERE id = ?`,
      [COVER],
    );
    assert.equal(user?.display_name, 'Oak Pickup Staff (exception cover)');
    assert.equal(user?.email, 'oak-exception-cover@synthetic.invalid');

    const membership = await db.get<{ id: string; version: number; roles: unknown }>(
      `SELECT id, version, roles FROM membership WHERE user_id = ? AND school_id = ?`,
      [COVER, IDS.schoolOak],
    );
    assert.equal(membership?.id, MEMBERSHIP);
    assert.equal(Number(membership?.version), 1);
    const roles = rolesOf(membership?.roles);
    assert.deepEqual(roles, ['pickup_staff']);
    assert.equal(roles.includes('exception_operator'), false);

    const rccAfter = rolesOf(
      (await db.get<{ roles: unknown }>(
        `SELECT roles FROM membership WHERE user_id = ? AND school_id = ?`,
        [IDS.userOakRcc, IDS.schoolOak],
      ))?.roles,
    );
    assert.deepEqual(rccAfter, ['rcc_operator', 'pickup_staff']);

    const afterUsers = Number((await db.get<{ c: number }>('SELECT COUNT(*) AS c FROM app_user'))?.c);
    const afterMemberships = Number((await db.get<{ c: number }>('SELECT COUNT(*) AS c FROM membership'))?.c);
    assert.equal(afterUsers, beforeUsers);
    assert.equal(afterMemberships, beforeMemberships);

    const tenants = Number((await db.get<{ c: number }>('SELECT COUNT(*) AS c FROM tenant'))?.c);
    assert.equal(tenants, 1);
  });
});
