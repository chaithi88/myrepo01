/**
 * P2-123k-b NF-19 remainder: residual 12 path-id routes and body uuid fields
 * from P2-125s3 must return the route's existing 4xx on a malformed id, never
 * 500 (pg/PGlite 22P02). sql.js already returns these 4xx codes.
 * Drivers: sql.js + PGlite; RG_TEST_TCP_PG=1 adds throwaway TCP pg.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { FastifyInstance } from 'fastify';
import type { DbClient } from '../src/db/client.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { authHeaders } from './helpers/authHeaders.js';
import { TEST_DRIVERS, openTestDb } from './helpers/testDrivers.js';
import { SEED_SCHOOL_DATE } from '../src/db/seed.js';

const OAK = IDS.schoolOak;
const ADMIN = IDS.userOakAdmin;
const RCC = IDS.userOakRcc;
const G = IDS.userOakGuardianAvery;
const MALFORMED = ['not-a-uuid', '123', "'; DROP TABLE audit_event;--"];

for (const driver of TEST_DRIVERS) {
  describe(`P2-123k-b NF-19 residual malformed ids (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;

    before(async () => {
      db = await openTestDb(driver);
      app = await buildApp(db);
      await app.ready();
    });
    after(async () => {
      await app.close();
      await db.close();
    });

    const inj = (method: 'GET' | 'POST', url: string, actor: string, body?: object) =>
      app.inject({
        method,
        url,
        headers: authHeaders(actor, OAK, `nf19-${method}-${url.slice(-24)}`),
        payload: body,
      });

    async function expect4xx(
      label: string,
      method: 'GET' | 'POST',
      url: string,
      actor: string,
      status: number,
      code: string,
      body?: object,
    ) {
      const r = await inj(method, url, actor, body);
      assert.ok(r.statusCode < 500, `${label} ${r.statusCode} ${r.body}`);
      assert.equal(r.statusCode, status, `${label} ${r.statusCode} ${r.body}`);
      assert.equal(r.json().code, code, `${label} ${r.body}`);
    }

    it('path ids on residual routes return the existing 4xx, not 500', async () => {
      for (const bad of MALFORMED) {
        await expect4xx(`start ${bad}`, 'POST', `/v1/sessions/${bad}/start`, ADMIN, 404, 'SESSION_NOT_FOUND', {
          expectedVersion: 1,
        });
        await expect4xx(`batch-hold ${bad}`, 'POST', `/v1/batches/${bad}/hold`, RCC, 404, 'BATCH_NOT_FOUND', {
          expectedVersion: 1,
          reason: 'synthetic',
        });
        await expect4xx(`inv-approve ${bad}`, 'POST', `/v1/invitations/${bad}/approve`, ADMIN, 404, 'INVITATION_NOT_FOUND', {
          expectedVersion: 1,
        });
        await expect4xx(`inv-deny ${bad}`, 'POST', `/v1/invitations/${bad}/deny`, ADMIN, 404, 'INVITATION_NOT_FOUND', {
          expectedVersion: 1,
          reason: 'synthetic',
        });
        await expect4xx(`plan-get ${bad}`, 'GET', `/v1/pickup-plans/${bad}`, G, 403, 'RELATIONSHIP_REQUIRED');
        await expect4xx(`cr-get ${bad}`, 'GET', `/v1/pickup-plans/${bad}/change-requests`, G, 403, 'RELATIONSHIP_REQUIRED');
        await expect4xx(`cr-post ${bad}`, 'POST', `/v1/pickup-plans/${bad}/change-requests`, G, 403, 'RELATIONSHIP_REQUIRED', {
          schoolDate: SEED_SCHOOL_DATE,
          toMethod: 'bus',
          reason: 'synthetic nf19',
        });
        await expect4xx(`imp-get ${bad}`, 'GET', `/v1/imports/${bad}`, ADMIN, 404, 'IMPORT_NOT_FOUND');
        await expect4xx(`imp-preview ${bad}`, 'GET', `/v1/imports/${bad}/preview`, ADMIN, 404, 'IMPORT_NOT_FOUND');
        await expect4xx(`imp-commit ${bad}`, 'POST', `/v1/imports/${bad}/commit`, ADMIN, 404, 'IMPORT_NOT_FOUND', {});
        await expect4xx(`ex-get ${bad}`, 'GET', `/v1/exceptions/${bad}`, ADMIN, 404, 'NOT_FOUND');
        await expect4xx(`ex-sec ${bad}`, 'GET', `/v1/exceptions/${bad}/secondary-review`, ADMIN, 404, 'NOT_FOUND');
      }
    });

    it('reserve-release studentId/visitId and handoff verificationId return existing 4xx, not 500', async () => {
      const del = `/v1/delegations/${IDS.delegationJordanActive}/reserve-release`;
      const base = {
        sessionId: IDS.sessionOakEnhanced,
        authorizationRevision: 1,
        edgeEpoch: 1,
        visitId: IDS.visitOakEnhanced,
      };
      const missing = await inj('POST', del, RCC, { ...base });
      assert.ok(missing.statusCode < 500, `rr missing student ${missing.statusCode} ${missing.body}`);
      assert.equal(missing.statusCode, 409, missing.body);
      assert.equal(missing.json().code, 'STUDENT_MISMATCH');

      for (const bad of MALFORMED) {
        const badStudent = await inj('POST', del, RCC, { ...base, studentId: bad });
        assert.ok(badStudent.statusCode < 500, `rr student ${bad} ${badStudent.statusCode} ${badStudent.body}`);
        assert.equal(badStudent.statusCode, 409, badStudent.body);
        assert.equal(badStudent.json().code, 'STUDENT_MISMATCH');

        const badVisit = await inj('POST', del, RCC, { ...base, studentId: IDS.studentJordan, visitId: bad });
        assert.ok(badVisit.statusCode < 500, `rr visit ${bad} ${badVisit.statusCode} ${badVisit.body}`);
        assert.equal(badVisit.statusCode, 404, badVisit.body);
        assert.equal(badVisit.json().code, 'NOT_FOUND');
      }

      const url = `/v1/dismissals/${IDS.dismissalJordanEnhanced}/handoff`;
      for (const bad of MALFORMED) {
        const r = await inj('POST', url, RCC, {
          expectedVersion: 1,
          visitId: IDS.visitOakEnhanced,
          verificationId: bad,
        });
        assert.ok(r.statusCode < 500, `handoff verif ${bad} ${r.statusCode} ${r.body}`);
        assert.equal(r.statusCode, 403, r.body);
        assert.equal(r.json().code, 'DRIVER_VERIFICATION_REQUIRED');
      }
    });
  });
}
