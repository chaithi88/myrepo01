/**
 * P2-123k-b NF-24: bare completeIdempotent same-key overlap must replay, never 500,
 * and create-type routes must leave exactly one effect row.
 * Priority sites: session create, pickup change-request create, exception create.
 * Drivers: sql.js + PGlite; RG_TEST_TCP_PG=1 adds throwaway TCP pg (races on pg).
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { DbClient } from '../src/db/client.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { SEED_SCHOOL_DATE } from '../src/db/seed.js';
import { authHeaders } from './helpers/authHeaders.js';
import { TEST_DRIVERS, openTestDb } from './helpers/testDrivers.js';

/** Days after the seeded school-local date. UTC date-only math so DST cannot skip or duplicate a day. */
function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

const ADMIN = IDS.userOakAdmin;
const G = IDS.userOakGuardianAvery;
const OAK = IDS.schoolOak;
const J = IDS.studentJordan;

for (const driver of TEST_DRIVERS) {
  describe(`P2-123k-b NF-24 same-key idempotency (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    let dateN = 0;

    before(async () => {
      db = await openTestDb(driver);
      app = await buildApp(db);
      await app.ready();
    });
    after(async () => {
      await app.close();
      await db.close();
    });

    const post = (url: string, actor: string, body: object, key: string) =>
      app.inject({ method: 'POST', url, headers: authHeaders(actor, OAK, key), payload: body });
    const count = async (sql: string, params: unknown[] = []) =>
      Number((await db.get<{ c: number }>(sql, params as never[]))?.c ?? 0);
    const nextDate = () => {
      dateN += 1;
      return schoolDateOffset(dateN);
    };

    async function raceCreate(label: string, url: string, actor: string, body: object, rowSql: string, rowParams: unknown[]) {
      const rounds = driver === 'pg' ? 12 : 4;
      let fiveXx = 0;
      let dups = 0;
      for (let i = 0; i < rounds; i++) {
        const key = randomUUID();
        const before = await count(rowSql, rowParams);
        const [a, b] = await Promise.all([post(url, actor, body, key), post(url, actor, body, key)]);
        const codes = [a.statusCode, b.statusCode];
        if (codes.some((c) => c >= 500)) fiveXx += 1;
        const after = await count(rowSql, rowParams);
        const added = after - before;
        if (added !== 1) dups += 1;
        assert.equal(
          codes.every((c) => c < 500),
          true,
          `${label} round ${i} 5xx ${a.statusCode}/${b.statusCode} ${a.body} ${b.body}`,
        );
        assert.equal(added, 1, `${label} round ${i} added=${added} codes=${codes.join('/')}`);
        const oks = [a, b].filter((r) => r.statusCode < 400);
        assert.ok(oks.length >= 1, `${label} no success ${codes.join('/')}`);
        const ids = oks.map((r) => JSON.stringify(r.json()));
        if (oks.length === 2) {
          // Replay should present the same created resource (id at least).
          const idOf = (j: unknown) => {
            const o = j as Record<string, unknown>;
            return String(o.sessionId ?? o.exceptionId ?? (o.changeRequest as { changeRequestId?: string } | undefined)?.changeRequestId ?? '');
          };
          assert.equal(idOf(a.json()), idOf(b.json()), `${label} replay id mismatch`);
        }
      }
      return { rounds, fiveXx, dups };
    }

    it('POST /v1/sessions same-key overlap: replay, no 500, one session row', async () => {
      const date = nextDate();
      const body = { schoolId: OAK, schoolDate: date, mode: 'STANDARD', policyRevision: 1 };
      await raceCreate(
        'session',
        '/v1/sessions',
        ADMIN,
        body,
        `SELECT COUNT(*) AS c FROM dismissal_session WHERE school_id = ? AND school_date = ?`,
        [OAK, date],
      );
    });

    it('POST pickup change-request same-key overlap: replay, no 500, one request row', async () => {
      const keyPrefix = randomUUID();
      // One shared plan; each round uses its own idempotency key against the same student/date.
      const beforeAll = await count(
        `SELECT COUNT(*) AS c FROM pickup_plan_change_request WHERE school_id = ? AND student_id = ?`,
        [OAK, J],
      );
      const rounds = driver === 'pg' ? 12 : 4;
      let fiveXx = 0;
      let added = 0;
      for (let i = 0; i < rounds; i++) {
        const key = `${keyPrefix}-${i}`;
        const n0 = await count(
          `SELECT COUNT(*) AS c FROM pickup_plan_change_request WHERE school_id = ? AND student_id = ?`,
          [OAK, J],
        );
        const body = {
          schoolDate: SEED_SCHOOL_DATE,
          toMethod: 'bus',
          reason: `synthetic nf24 ${key}`,
          forceCutoffClass: 'within-cutoff',
        };
        const [a, b] = await Promise.all([
          post(`/v1/pickup-plans/${J}/change-requests`, G, body, key),
          post(`/v1/pickup-plans/${J}/change-requests`, G, body, key),
        ]);
        if (a.statusCode >= 500 || b.statusCode >= 500) fiveXx += 1;
        const n1 = await count(
          `SELECT COUNT(*) AS c FROM pickup_plan_change_request WHERE school_id = ? AND student_id = ?`,
          [OAK, J],
        );
        added += n1 - n0;
        assert.equal(
          a.statusCode < 500 && b.statusCode < 500,
          true,
          `change-request round ${i} ${a.statusCode}/${b.statusCode} ${a.body} ${b.body}`,
        );
        assert.equal(n1 - n0, 1, `change-request round ${i} added=${n1 - n0}`);
      }
      assert.equal(fiveXx, 0);
      assert.equal(added, rounds);
      const afterAll = await count(
        `SELECT COUNT(*) AS c FROM pickup_plan_change_request WHERE school_id = ? AND student_id = ?`,
        [OAK, J],
      );
      assert.equal(afterAll - beforeAll, rounds);
    });

    it('POST /v1/exceptions same-key overlap: replay, no 500, one case row', async () => {
      const date = nextDate();
      const sess = await post('/v1/sessions', ADMIN, { schoolId: OAK, schoolDate: date, mode: 'STANDARD', policyRevision: 1 }, randomUUID());
      assert.equal(sess.statusCode, 201, sess.body);
      const start = await post(`/v1/sessions/${sess.json().sessionId}/start`, ADMIN, { expectedVersion: 1 }, randomUUID());
      assert.equal(start.statusCode, 200, start.body);
      const sid = String(sess.json().sessionId);
      const body = {
        sessionId: sid,
        type: 'custody_restriction',
        severity: 'critical',
        reason: 'Synthetic P2-123k-b NF-24 case.',
        ownerUserId: ADMIN,
      };
      await raceCreate(
        'exception',
        '/v1/exceptions',
        ADMIN,
        body,
        `SELECT COUNT(*) AS c FROM exception_case WHERE school_id = ? AND session_id = ?`,
        [OAK, sid],
      );
    });
  });
}
