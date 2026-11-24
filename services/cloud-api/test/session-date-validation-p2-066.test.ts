/**
 * TASK-P2-066 — invalid calendar dates are 422 VALIDATION before the DB, never 500 (Security P2-058s
 * note: session create with 2027-09-32 → 500 on pg). Also covers the other routes that take a client
 * school date and passed it straight to SQL: POST /v1/delegations (schoolDate) and
 * GET /v1/delegations?schoolDate=. Synthetic only.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import { seedSyntheticFixture, SEED_SCHOOL_DATE } from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { authHeaders } from './helpers/authHeaders.js';
import { TEST_DRIVERS, openTestDb } from './helpers/testDrivers.js';
import { isValidSchoolDate } from '../src/util/schoolDate.js';

/** KEEP: intentional invalid/format/boundary dates, not live session dates that must avoid SEED_SCHOOL_DATE. */
const BAD_DATES = ['2026-02-30', '2026-13-01', '2026-00-10', '2026-04-31', '2027-09-32', '2025-02-29', 'not-a-date', '2026-2-3', '2026-02-03T00:00:00Z', '', '20260203'];

export function dateCases(open: () => Promise<DbClient>, label: string) {
  describe(`P2-066 school date validation (${label})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    const inject = (method: 'GET' | 'POST', url: string, actor: string, body?: unknown) =>
      app.inject({ method, url, headers: authHeaders(actor, IDS.schoolOak, randomUUID()), payload: body as object | undefined });
    const sessions = async () => Number((await db.get<{ c: number }>(`SELECT COUNT(*) AS c FROM dismissal_session`))?.c ?? 0);
    const delegations = async () => Number((await db.get<{ c: number }>(`SELECT COUNT(*) AS c FROM delegation`))?.c ?? 0);

    before(async () => {
      db = await open();
      app = await buildApp(db);
      await app.ready();
    });
    after(async () => {
      await app.close();
      await db.close();
    });

    for (const bad of BAD_DATES) {
      it(`POST /v1/sessions schoolDate=${JSON.stringify(bad)} → 422 VALIDATION, nothing written`, async () => {
        const before = await sessions();
        const r = await inject('POST', '/v1/sessions', IDS.userOakAdmin, { schoolId: IDS.schoolOak, schoolDate: bad, mode: 'STANDARD', policyRevision: 1 });
        assert.equal(r.statusCode, 422, r.body);
        assert.equal(r.json().code, 'VALIDATION');
        assert.equal(await sessions(), before);
      });
    }
    for (const bad of [12345, null, { d: 1 }]) {
      it(`POST /v1/sessions non-string schoolDate ${JSON.stringify(bad)} → 422 VALIDATION`, async () => {
        const r = await inject('POST', '/v1/sessions', IDS.userOakAdmin, { schoolId: IDS.schoolOak, schoolDate: bad, mode: 'STANDARD', policyRevision: 1 });
        assert.equal(r.statusCode, 422, r.body);
        assert.equal(r.json().code, 'VALIDATION');
      });
    }
    it('POST /v1/sessions leap day 2028-02-29 → 201 (control)', async () => {
      const r = await inject('POST', '/v1/sessions', IDS.userOakAdmin, { schoolId: IDS.schoolOak, schoolDate: '2028-02-29', /* KEEP: leap-day calendar control; not derived from SEED_SCHOOL_DATE */ mode: 'STANDARD', policyRevision: 1 });
      assert.equal(r.statusCode, 201, r.body);
    });
    for (const bad of ['2026-02-30', '2026-13-01', 'garbage']) {
      it(`POST /v1/delegations schoolDate=${bad} → 422 VALIDATION, nothing written`, async () => {
        const before = await delegations();
        const now = Date.now();
        const r = await inject('POST', '/v1/delegations', IDS.userOakGuardianAvery, {
          studentId: IDS.studentJordan, schoolDate: bad,
          windowStart: new Date(now - 60_000).toISOString(), windowEnd: new Date(now + 3_600_000).toISOString(),
          delegateName: 'P2-066 synthetic', delegateContact: '+15555550966', consentAcknowledged: true,
        });
        assert.equal(r.statusCode, 422, r.body);
        assert.equal(r.json().code, 'VALIDATION');
        assert.equal(await delegations(), before);
      });
      it(`GET /v1/delegations?schoolDate=${bad} → 422 VALIDATION`, async () => {
        const r = await inject('GET', `/v1/delegations?schoolDate=${encodeURIComponent(bad)}`, IDS.userOakGuardianAvery);
        assert.equal(r.statusCode, 422, r.body);
        assert.equal(r.json().code, 'VALIDATION');
      });
    }
    it('GET /v1/delegations?schoolDate=<seed date> → 200 (control)', async () => {
      const r = await inject('GET', `/v1/delegations?schoolDate=${SEED_SCHOOL_DATE}`, IDS.userOakGuardianAvery);
      assert.equal(r.statusCode, 200, r.body);
    });
    it('GET /v1/pickup-plan-change-requests?schoolDate=2026-02-30 → 422 VALIDATION (was shape-only)', async () => {
      const r = await inject('GET', `/v1/pickup-plan-change-requests?schoolDate=2026-02-30`, IDS.userOakAdmin);
      assert.equal(r.statusCode, 422, r.body);
      assert.equal(r.json().code, 'VALIDATION');
    });
  });
}

describe('P2-066 isValidSchoolDate unit', () => {
  it('accepts real dates, rejects impossible/malformed', () => {
    /* KEEP: calendar-boundary validity (month-end, leap day), not session creates that must avoid the seed */
      for (const ok of ['2026-01-31', '2028-02-29', '2026-12-31', SEED_SCHOOL_DATE]) assert.equal(isValidSchoolDate(ok), true, ok);
    for (const bad of [...BAD_DATES, 12, null, undefined]) assert.equal(isValidSchoolDate(bad), false, String(bad));
  });
});

if (!process.env.P2066_PG_ONLY) {
  for (const driver of TEST_DRIVERS) dateCases(() => openTestDb(driver), driver);
}
