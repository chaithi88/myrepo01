/**
 * TASK-P2-104 (b): ISO-8601 on the invitation response (createdAt, expiresAt, acceptedAt) and the
 * import job (createdAt, validatedAt, committedAt) on every driver, plus session schoolDate as
 * YYYY-MM-DD (QA P2-091 O-3; CreateSessionRequest.schoolDate is `format: date`).
 * pg / PGlite return TIMESTAMPTZ / DATE as JS Date; String(Date) was the server-local
 * "Sun Oct 25 2026 … GMT-0500" form. Fix routes them through src/util/dbTime.ts.
 * Drivers: sqljs + PGlite; RG_TEST_TCP_PG=1 adds throwaway TCP pg. Synthetic only.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import type { DbClient } from '../src/db/client.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { authHeaders } from './helpers/authHeaders.js';
import { TEST_DRIVERS, openTestDb } from './helpers/testDrivers.js';
import { SEED_SCHOOL_DATE } from '../src/db/seed.js';

/** Days after the seeded school-local date. UTC date-only math so DST cannot skip or duplicate a day. */
function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const FIX = path.join(path.dirname(fileURLToPath(import.meta.url)), '../fixtures/imports');

function assertIso(obj: Record<string, unknown>, keys: string[], what: string, nullable: string[] = []) {
  for (const k of keys) {
    const v = obj[k];
    if (v === null && nullable.includes(k)) continue;
    assert.equal(typeof v, 'string', `${what}.${k} missing: ${JSON.stringify(obj)}`);
    assert.match(v as string, ISO, `${what}.${k} not ISO-8601: ${String(v)}`);
  }
}

for (const driver of TEST_DRIVERS) {
  describe(`P2-104 invitation + import-job ISO timestamps, session schoolDate (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    const post = (url: string, actor: string, body: unknown) =>
      app.inject({ method: 'POST', url, headers: authHeaders(actor, IDS.schoolOak, randomUUID()), payload: body as object });
    const get = (url: string, actor: string) => app.inject({ method: 'GET', url, headers: authHeaders(actor, IDS.schoolOak) });

    before(async () => {
      db = await openTestDb(driver);
      app = await buildApp(db);
      await app.ready();
    });
    after(async () => {
      await app.close();
      await db.close();
    });

    it('invitation: create, accept, guardian list, school list and approve carry ISO createdAt / expiresAt / acceptedAt', async () => {
      const guardian = randomUUID();
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-104 guardian', ?)`, [guardian, `${guardian.slice(-12)}@synthetic.invalid`]);
      await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, guardian, JSON.stringify(['guardian'])]);
      const create = await post('/v1/invitations', IDS.userOakAdmin, { guardianUserId: guardian, studentId: IDS.studentAlice, permissions: ['view_today'] });
      assert.equal(create.statusCode, 201, create.body);
      const c = create.json();
      assertIso(c, ['createdAt', 'expiresAt'], 'create');
      assert.equal(c.acceptedAt, null);
      const accept = await post('/v1/invitations/accept', guardian, { token: c.acceptToken });
      assert.equal(accept.statusCode, 200, accept.body);
      assertIso(accept.json(), ['createdAt', 'expiresAt', 'acceptedAt'], 'accept');
      const mine = await get('/v1/invitations', guardian);
      assert.equal(mine.statusCode, 200, mine.body);
      const listed = (mine.json().invitations as Array<Record<string, unknown>>).find((i) => i.invitationId === c.invitationId);
      assert.ok(listed, mine.body);
      assertIso(listed!, ['createdAt', 'expiresAt', 'acceptedAt'], 'guardian list');
      const school = await get('/v1/invitations', IDS.userOakAdmin);
      assert.equal(school.statusCode, 200, school.body);
      for (const i of school.json().invitations as Array<Record<string, unknown>>) {
        assertIso(i, ['createdAt', 'expiresAt', 'acceptedAt'], `school list ${String(i.invitationId)}`, ['expiresAt', 'acceptedAt']);
      }
      const approve = await post(`/v1/invitations/${c.invitationId}/approve`, IDS.userOakAdmin, { expectedVersion: accept.json().version });
      assert.equal(approve.statusCode, 200, approve.body);
      assertIso(approve.json(), ['createdAt', 'expiresAt', 'acceptedAt'], 'approve');
    });

    it('import job: create (validated), get, commit carry ISO createdAt / validatedAt / committedAt', async () => {
      const csv = readFileSync(path.join(FIX, 'happy-path.csv'), 'utf8');
      const create = await post('/v1/imports', IDS.userOakAdmin, { csv, filename: 'happy-path.csv' });
      assert.equal(create.statusCode, 201, create.body);
      const job = create.json();
      assertIso(job, ['createdAt', 'validatedAt'], 'import create');
      assert.equal(job.committedAt, null);
      const got = await get(`/v1/imports/${job.importId}`, IDS.userOakAdmin);
      assert.equal(got.statusCode, 200, got.body);
      assertIso(got.json(), ['createdAt', 'validatedAt'], 'import get');
      const commit = await post(`/v1/imports/${job.importId}/commit`, IDS.userOakAdmin, {});
      assert.equal(commit.statusCode, 200, commit.body);
      assertIso(commit.json(), ['createdAt', 'validatedAt', 'committedAt'], 'import commit');
      const after = await get(`/v1/imports/${job.importId}`, IDS.userOakAdmin);
      assertIso(after.json(), ['createdAt', 'validatedAt', 'committedAt'], 'import get after commit');
    });

    it('session schoolDate is YYYY-MM-DD on create, list and snapshot (no day shift)', async () => {
      const admin = '33333333-3333-4333-8333-33333334f104';
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-104 admin', ?)`, [admin, `${admin.slice(-12)}@synthetic.invalid`]);
      await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, admin, JSON.stringify(['school_admin'])]);
      const schoolDate = schoolDateOffset(1);
      const c = await post('/v1/sessions', admin, { schoolId: IDS.schoolOak, schoolDate, mode: 'STANDARD', policyRevision: 1 });
      assert.equal(c.statusCode, 201, c.body);
      assert.equal(c.json().schoolDate, schoolDate, c.body);
      const sid = c.json().sessionId as string;
      const list = await get('/v1/sessions', admin);
      assert.equal(list.statusCode, 200, list.body);
      for (const s of list.json().sessions as Array<{ sessionId: string; schoolDate: string }>) {
        assert.match(s.schoolDate, DATE, `list ${s.sessionId}: ${s.schoolDate}`);
        if (s.sessionId === sid) assert.equal(s.schoolDate, schoolDate);
      }
      const snap = await get(`/v1/sessions/${sid}/snapshot`, IDS.userOakRcc);
      assert.equal(snap.statusCode, 200, snap.body);
      assert.equal(snap.json().session.schoolDate, schoolDate, JSON.stringify(snap.json().session));
    });
  });
}
