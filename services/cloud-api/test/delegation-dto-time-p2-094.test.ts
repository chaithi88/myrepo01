/**
 * TASK-P2-094 (separate defect commit) — Delegation DTO times on pg / PGlite.
 * delegationService.toDto used String(row.window_start) / String(row.school_date).slice(0,10):
 * on pg/PGlite that is the server-process-local Date.toString() ("Sun Oct 25 2026 13:25:11 GMT-0500
 * (Central Daylight Time)") and a schoolDate like "Sat Oct 24" (wrong format, and a UTC-midnight DATE
 * shown as the previous local day). OpenAPI Delegation: schoolDate format date, windowStart/windowEnd
 * format date-time. Authorization of every delegation route (incl. OPEN-A by-id read) unchanged.
 * Drivers: RG_P2094_DRIVERS (default sqljs,pglite; pg via QA harness). Synthetic only.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import {seedSyntheticFixture, SEED_SCHOOL_DATE} from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { authHeaders } from './helpers/authHeaders.js';

/** Days after the seeded school-local date. UTC date-only math so DST cannot skip or duplicate a day. */
function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

type Driver = 'sqljs' | 'pglite' | 'pg';
const drivers: Driver[] = (process.env.RG_P2094_DRIVERS ?? 'sqljs,pglite')
  .split(',').map((d) => d.trim()).filter((d): d is Driver => d === 'sqljs' || d === 'pglite' || d === 'pg');
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/;

for (const driver of drivers) {
  describe(`P2-094 delegation DTO times (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    let dropDb: (() => Promise<void>) | null = null;
    before(async () => {
      if (driver === 'pg') {
        const harness = '../../../tests/acceptance/tcp-pg-harness.js';
        const { openTcpPgStore } = (await import(harness)) as { openTcpPgStore: () => Promise<{ db: DbClient; info: { dropDatabase: () => Promise<void> } }> };
        const o = await openTcpPgStore();
        db = o.db;
        dropDb = o.info.dropDatabase;
      } else {
        db = driver === 'sqljs'
          ? await openCloudDb({ driver: 'sqljs', filePath: null, seed: seedSyntheticFixture })
          : await openCloudDb({ driver: 'pglite', pgliteMemory: true, seed: seedSyntheticFixture });
      }
      app = await buildApp(db);
      await app.ready();
    });
    after(async () => {
      await app.close();
      await db.close();
      if (dropDb) await dropDb();
    });

    it('create, list and by-id read return schoolDate YYYY-MM-DD (same day as sent) and ISO windowStart/windowEnd/createdAt', async () => {
      const schoolDate = schoolDateOffset(1);
      const windowStart = `${schoolDate}T21:00:00.000Z`;
      const windowEnd = '2099-12-01T21:40:00.000Z'; // KEEP: far-future window end, not a session schoolDate
      const created = await app.inject({
        method: 'POST', url: '/v1/delegations',
        headers: authHeaders(IDS.userOakGuardianAvery, IDS.schoolOak, randomUUID()),
        payload: { studentId: IDS.studentJordan, schoolDate, windowStart, windowEnd, delegateName: 'P2094 Delegate', delegateContact: '+15555550942', consentAcknowledged: true },
      });
      assert.equal(created.statusCode, 201, created.body);
      const id = created.json().delegationId as string;
      const list = await app.inject({ method: 'GET', url: `/v1/delegations?schoolDate=${schoolDate}`, headers: authHeaders(IDS.userOakGuardianAvery, IDS.schoolOak) });
      assert.equal(list.statusCode, 200, list.body);
      const listed = (list.json().delegations as Array<Record<string, unknown>>).find((d) => d.delegationId === id);
      assert.ok(listed, 'listed');
      const byId = await app.inject({ method: 'GET', url: `/v1/delegations/${id}`, headers: authHeaders(IDS.userOakGuardianAvery, IDS.schoolOak) });
      assert.equal(byId.statusCode, 200, byId.body);
      for (const [what, d] of [['create', created.json()], ['list', listed!], ['by-id', byId.json()]] as const) {
        const b = d as Record<string, unknown>;
        assert.equal(b.schoolDate, schoolDate, `${what}.schoolDate`);
        assert.equal(b.windowStart, windowStart, `${what}.windowStart`);
        assert.equal(b.windowEnd, windowEnd, `${what}.windowEnd`);
        assert.match(String(b.createdAt), ISO, `${what}.createdAt`);
      }
    });

    it('seeded delegations list: every time field is ISO / YYYY-MM-DD', async () => {
      const list = await app.inject({ method: 'GET', url: '/v1/delegations', headers: authHeaders(IDS.userOakGuardianAvery, IDS.schoolOak) });
      assert.equal(list.statusCode, 200, list.body);
      const rows = list.json().delegations as Array<Record<string, unknown>>;
      assert.ok(rows.length >= 1);
      for (const r of rows) {
        assert.match(String(r.schoolDate), /^\d{4}-\d{2}-\d{2}$/, `schoolDate ${String(r.schoolDate)}`);
        for (const k of ['windowStart', 'windowEnd', 'createdAt']) assert.match(String(r[k]), ISO, `${k} ${String(r[k])}`);
      }
    });
  });
}
