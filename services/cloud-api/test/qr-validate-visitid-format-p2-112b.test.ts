/**
 * TASK-P2-112b: POST /v1/qr-presentations/validate with a visitId that is not a UUID.
 * The contract (packages/contracts/openapi/openapi.yaml, P2-097p) declares ValidateQrRequest.visitId as
 * `{ type: string, format: uuid }` and a 422 `VALIDATION` ErrorBody (no idempotency record stored).
 * validateQrPresentation passed the raw visitId straight into `vehicle_visit.id = ?`; on Postgres (uuid column)
 * a non-UUID literal is a SQL error, so the request must be refused as 422 VALIDATION before any DB read,
 * never 5xx, and never a domain answer.
 * Variants: 'not-a-uuid', '123', '' (empty), over-long (300 chars), UUID + trailing junk, JSON number 123.
 * Controls: a well-formed but unknown UUID (200 valid:false WRONG_SCOPE, unchanged) and the real visit (200 valid).
 * Every refusal: no visit_party, no audit, no reservation, no outbox, no idempotency record, pass not consumed.
 * Item (2): check 5 (grant missing or in another school) keeps 200 WRONG_SCOPE; its message is now the single
 * neutral WRONG_SCOPE message "Visit not found in school scope" (OBS-7 scope addition), with no identifiers echoed.
 * Drivers: sqljs + PGlite; RG_TEST_TCP_PG=1 adds real TCP pg (fail loud, no fallback). Synthetic only.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { DbClient } from '../src/db/client.js';
import { SEED_SCHOOL_DATE } from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { authHeaders } from './helpers/authHeaders.js';
import { TEST_DRIVERS, openTestDb } from './helpers/testDrivers.js';

if (process.env.RG_TEST_TCP_PG === '1' && !TEST_DRIVERS.includes('pg')) {
  throw new Error('P2-112b: RG_TEST_TCP_PG=1 but pg is not in TEST_DRIVERS (no silent fallback)');
}

const ROUTE = 'POST /v1/qr-presentations/validate';
const hash = (t: string) => createHash('sha256').update(t).digest('hex');
const UUID_ANY = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

const BAD: Array<[string, unknown]> = [
  ['not-a-uuid', 'not-a-uuid'],
  ['digits', '123'],
  ['empty', ''],
  ['over-long', 'a'.repeat(300)],
  ['uuid+junk', `${'00000000-0000-4000-8000-0000000112b0'}x' OR '1'='1`],
  ['number', 123],
];

for (const driver of TEST_DRIVERS) {
  describe(`P2-112b QR validate visitId format (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    let pineSession = '';
    const stats: Record<string, unknown> = {};
    const count = async (sql: string, p: unknown[] = []) => Number((await db.get<{ c: number }>(sql, p as never))?.c ?? 0);

    before(async () => {
      db = await openTestDb(driver);
      assert.equal(db.driver, driver, `opened ${db.driver}, expected ${driver} (no fallback)`);
      if (driver === 'pg') {
        const p = await db.get<{ p: number; d: string }>(`SELECT inet_server_port() AS p, current_database() AS d`);
        assert.ok(p && Number(p.p) !== 5432 && !/rideguard_cloud/.test(String(p.d)), 'throwaway pg only');
      }
      pineSession = randomUUID();
      await db.run(
        `INSERT INTO dismissal_session (id, tenant_id, school_id, school_date, mode, policy_revision, status, version)
         VALUES (?, ?, ?, ?, 'ENHANCED_SECURITY', 1, 'active', 1)`,
        [pineSession, IDS.tenant, IDS.schoolPine, SEED_SCHOOL_DATE],
      );
      app = await buildApp(db);
      await app.ready();
    });
    after(async () => {
      console.log(`P2-112b[${driver}] STATS ${JSON.stringify(stats)}`);
      await app?.close();
      await db?.close();
    });

    async function newVisit(students: string[], school = IDS.schoolOak, session = IDS.sessionOakEnhanced) {
      const id = randomUUID();
      await db.run(
        `INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version) VALUES (?, ?, ?, ?, 'L1', NULL, NULL, 'queued', 1)`,
        [id, IDS.tenant, school, session],
      );
      for (const s of students) await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [id, s]);
      return id;
    }
    async function newPass() {
      const del = randomUUID();
      const now = Date.now();
      await db.run(
        `INSERT INTO delegation (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date, window_start, window_end, creator_user_id, authorization_revision, state, version)
         VALUES (?, ?, ?, ?, 'P2112b Delegate', '+15555551112', ?, ?, ?, ?, 1, 'active', 1)`,
        [del, IDS.tenant, IDS.schoolOak, IDS.studentJordan, SEED_SCHOOL_DATE, new Date(now - 3600_000).toISOString(), new Date(now + 86400_000).toISOString(), IDS.userOakGuardianAvery],
      );
      const token = `tok-p2112b-${randomUUID()}`;
      await db.run(
        `INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z', 1)`,
        [randomUUID(), del, hash(token)],
      );
      return { del, token };
    }
    const counts = async (del: string) => {
      const d = await db.get<{ state: string; c: string | null; v: number }>(
        `SELECT state, consumption_release_commit_id AS c, version AS v FROM delegation WHERE id = ?`, [del]);
      return {
        party: await count(`SELECT COUNT(*) AS c FROM visit_party`),
        reservations: await count(`SELECT COUNT(*) AS c FROM release_reservation`),
        audit: await count(`SELECT COUNT(*) AS c FROM audit_event`),
        outbox: await count(`SELECT COUNT(*) AS c FROM outbox_event`),
        idem: await count(`SELECT COUNT(*) AS c FROM idempotency_record WHERE route = ?`, [ROUTE]),
        delegation: `${d?.state}/v${d?.v}/${d?.c == null ? 'unconsumed' : 'CONSUMED'}`,
      };
    };
    async function run(name: string, visitId: unknown, actor = IDS.userOakVerifier, school = IDS.schoolOak) {
      const { del, token } = await newPass();
      const b = await counts(del);
      const res = await app.inject({
        method: 'POST', url: '/v1/qr-presentations/validate',
        headers: authHeaders(actor, school, randomUUID()), payload: { opaqueToken: token, visitId },
      });
      const a = await counts(del);
      let j: any = {};
      try { j = res.json(); } catch { /* non-json */ }
      const rec = {
        status: res.statusCode,
        body: j,
        partyWritten: a.party - b.party,
        reservationWritten: a.reservations - b.reservations,
        auditWritten: a.audit - b.audit,
        outboxWritten: a.outbox - b.outbox,
        idemWritten: a.idem - b.idem,
        delegation: a.delegation,
      };
      stats[name] = rec;
      return rec;
    }

    for (const [name, visitId] of BAD) {
      it(`${name}: non-UUID visitId -> 422 VALIDATION ErrorBody, nothing written or consumed, no idempotency record`, async () => {
        const rec = await run(name, visitId);
        const s = JSON.stringify(rec);
        assert.ok(rec.status < 500, `${name} 5xx: ${s}`);
        assert.equal(rec.status, 422, s);
        assert.equal(rec.body.code, 'VALIDATION', s);
        assert.equal(typeof rec.body.message, 'string', s);
        assert.equal(rec.body.valid, undefined, `${name}: domain answer instead of ErrorBody: ${s}`);
        assert.ok(!String(rec.body.message).includes(String(visitId).slice(0, 8)) || String(visitId).length < 4, `${name}: input echoed: ${s}`);
        assert.equal(rec.partyWritten, 0, s);
        assert.equal(rec.reservationWritten, 0, s);
        assert.equal(rec.auditWritten, 0, s);
        assert.equal(rec.outboxWritten, 0, s);
        assert.equal(rec.idemWritten, 0, `${name}: idempotency record stored for a 422: ${s}`);
        assert.equal(rec.delegation, 'active/v1/unconsumed', s);
      });
    }

    it('control: well-formed unknown UUID -> 200 valid:false WRONG_SCOPE "Visit not found in school scope" (unchanged)', async () => {
      const rec = await run('unknown-uuid', randomUUID());
      const s = JSON.stringify(rec);
      assert.equal(rec.status, 200, s);
      assert.equal(rec.body.valid, false, s);
      assert.equal(rec.body.reasonCode, 'WRONG_SCOPE', s);
      assert.equal(rec.body.message, 'Visit not found in school scope', s);
      assert.equal(rec.partyWritten + rec.auditWritten + rec.reservationWritten + rec.outboxWritten, 0, s);
      assert.equal(rec.delegation, 'active/v1/unconsumed', s);
    });

    // P2-112c (option b): the old 'not 422 and < 500' control was too weak (it passed while PGlite/pg validated an
    // upper-case visitId). A non-canonical (upper-case) UUID is now the same exact 422 as every other bad format,
    // on a visit the pass IS bound to, with zero writes and no idempotency record.
    it('upper-case form of a bound visit UUID -> exact 422 VALIDATION, nothing written (P2-112c)', async () => {
      const visit = await newVisit([IDS.studentJordan]);
      await db.run(`UPDATE student_dismissal SET visit_id = ? WHERE session_id = ? AND student_id = ?`, [visit, IDS.sessionOakEnhanced, IDS.studentJordan]);
      const rec = await run('upper-uuid', visit.toUpperCase());
      const s = JSON.stringify(rec);
      assert.equal(rec.status, 422, s);
      assert.deepEqual(Object.keys(rec.body).sort(), ['code', 'message', 'requestId'], s);
      assert.equal(rec.body.code, 'VALIDATION', s);
      assert.equal(rec.body.message, 'visitId must be a uuid', s);
      assert.equal(rec.partyWritten + rec.auditWritten + rec.reservationWritten + rec.outboxWritten + rec.idemWritten, 0, s);
      assert.equal(rec.delegation, 'active/v1/unconsumed', s);
    });

    it('control: real visit carrying the student -> 200 valid, not consumed', async () => {
      // Bind Jordan's session dismissal to this visit: validate now applies reserve's visit binding (scope addition).
      const v = await newVisit([IDS.studentJordan]);
      await db.run(`UPDATE student_dismissal SET visit_id = ? WHERE session_id = ? AND student_id = ?`, [v, IDS.sessionOakEnhanced, IDS.studentJordan]);
      const rec = await run('valid', v);
      const s = JSON.stringify(rec);
      assert.equal(rec.status, 200, s);
      assert.equal(rec.body.valid, true, s);
      assert.equal(rec.body.consumed, false, s);
      assert.equal(rec.delegation, 'active/v1/unconsumed', s);
    });

    // Scope addition (OBS-7): every WRONG_SCOPE refusal now carries the one existing neutral message, so the check-5
    // reword folds into it ("Grant school/session mismatch" was inaccurate: no session check, and it also covers a missing grant).
    it('(2) check 5: grant in another school -> 200 WRONG_SCOPE with the neutral message, no ids echoed', async () => {
      // Pine staff on a Pine visit with an Oak pass: visit in scope, grant school != actor school.
      const rec = await run('check5', await newVisit([IDS.studentCarol], IDS.schoolPine, pineSession), IDS.userPineRcc, IDS.schoolPine);
      const s = JSON.stringify(rec);
      assert.equal(rec.status, 200, s);
      assert.equal(rec.body.valid, false, s);
      assert.equal(rec.body.reasonCode, 'WRONG_SCOPE', s);
      assert.equal(rec.body.message, 'Visit not found in school scope', s);
      assert.ok(!UUID_ANY.test(JSON.stringify(rec.body)), `ids echoed: ${s}`);
      assert.equal(rec.body.delegationId, null, s);
      assert.equal(rec.body.studentId, null, s);
      assert.equal(rec.partyWritten + rec.auditWritten + rec.reservationWritten + rec.outboxWritten, 0, s);
      assert.equal(rec.delegation, 'active/v1/unconsumed', s);
    });
  });
}
