/**
 * TASK-P2-111 (DevOps code read, unprobed before this file): POST /v1/qr-presentations/validate must only accept
 * a delegate pass on a visit that actually carries the pass's student (visit_student row). Before P2-111 the
 * validate path (authorizationProtocolService.validateQrPresentation) checked visit school scope, token, grant
 * school/state and creator eligibility, but never that grant.student_id is on the target visit, and then recorded
 * a visit_party row (visit, pass student) + audit.
 * Variants (each with a fresh delegation + pass for Jordan, created by the seeded eligible guardian Avery):
 *   V1  same school, visit carries only another student (Bob)
 *   V2  same school, visit with no shared students (Alice + Bob); V2b visit with no students at all
 *   V3  multi-student visit where the pass covers only some students (Jordan + Bob): valid for Jordan only,
 *       nothing recorded for Bob; V3b sibling-only visit (Riley, same guardians) must still be refused
 *   X1  cross-school: Oak verifier, Pine visit (Carol)  |  X2 cross-school: Pine staff, Pine visit, Oak pass
 *   C   control: the correct visit (Jordan) -> 200 valid
 * A refusal must write nothing (no visit_party row, no audit, no reservation, no outbox) and never consume.
 * Drivers: sqljs + PGlite; RG_TEST_TCP_PG=1 adds real TCP pg (fail-loud, no fallback). Synthetic only.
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
  throw new Error('P2-111: RG_TEST_TCP_PG=1 but pg is not in TEST_DRIVERS (no silent fallback)');
}

const ROUTE = 'POST /v1/qr-presentations/validate';
const hash = (t: string) => createHash('sha256').update(t).digest('hex');

for (const driver of TEST_DRIVERS) {
  describe(`P2-111 QR validate binds the pass's student to the visit (${driver})`, { concurrency: 1 }, () => {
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
      console.log(`P2-111[${driver}] STATS ${JSON.stringify(stats)}`);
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
    /** P2-112b: bind Jordan's seeded Enhanced-session dismissal to visitId (reserve's assertVisitStudentLink rule). */
    async function bindJordan(visitId: string) {
      await db.run(`UPDATE student_dismissal SET visit_id = ? WHERE session_id = ? AND student_id = ?`, [visitId, IDS.sessionOakEnhanced, IDS.studentJordan]);
    }
    /** Fresh active Jordan delegation by Avery (eligible guardian) + one unexpired opaque pass. */
    async function newPass() {
      const del = randomUUID();
      const now = Date.now();
      await db.run(
        `INSERT INTO delegation (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date, window_start, window_end, creator_user_id, authorization_revision, state, version)
         VALUES (?, ?, ?, ?, 'P2111 Delegate', '+15555551111', ?, ?, ?, ?, 1, 'active', 1)`,
        [del, IDS.tenant, IDS.schoolOak, IDS.studentJordan, SEED_SCHOOL_DATE, new Date(now - 3600_000).toISOString(), new Date(now + 86400_000).toISOString(), IDS.userOakGuardianAvery],
      );
      const token = `tok-p2111-${randomUUID()}`;
      await db.run(
        `INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z' /* KEEP: far-future QR expiry, not a session schoolDate */, 1)`,
        [randomUUID(), del, hash(token)],
      );
      return { del, token };
    }
    const counts = async (visit: string, del: string) => {
      const d = await db.get<{ state: string; c: string | null; v: number }>(
        `SELECT state, consumption_release_commit_id AS c, version AS v FROM delegation WHERE id = ?`, [del]);
      return {
        partyOnVisit: await count(`SELECT COUNT(*) AS c FROM visit_party WHERE visit_id = ?`, [visit]),
        partyForDelegation: await count(`SELECT COUNT(*) AS c FROM visit_party WHERE delegation_id = ?`, [del]),
        reservations: await count(`SELECT COUNT(*) AS c FROM release_reservation WHERE visit_id = ? OR delegation_id = ?`, [visit, del]),
        audit: await count(`SELECT COUNT(*) AS c FROM audit_event`),
        partyAudit: await count(`SELECT COUNT(*) AS c FROM audit_event WHERE entity_type = 'visit_party'`),
        outbox: await count(`SELECT COUNT(*) AS c FROM outbox_event`),
        idem: await count(`SELECT COUNT(*) AS c FROM idempotency_record WHERE route = ?`, [ROUTE]),
        delegation: `${d?.state}/v${d?.v}/${d?.c == null ? 'unconsumed' : 'CONSUMED'}`,
      };
    };
    async function run(name: string, visit: string, actor = IDS.userOakVerifier, school = IDS.schoolOak) {
      const { del, token } = await newPass();
      const b = await counts(visit, del);
      const res = await app.inject({
        method: 'POST', url: '/v1/qr-presentations/validate',
        headers: authHeaders(actor, school, randomUUID()), payload: { opaqueToken: token, visitId: visit },
      });
      const a = await counts(visit, del);
      let j: any = {};
      try { j = res.json(); } catch { /* non-json */ }
      const rec = {
        status: res.statusCode,
        valid: j.valid ?? null,
        code: j.reasonCode ?? j.code ?? null,
        consumedField: j.consumed ?? null,
        visitPartyWritten: a.partyOnVisit - b.partyOnVisit,
        partyRowsForPass: a.partyForDelegation,
        reservationWritten: a.reservations - b.reservations,
        auditWritten: a.audit - b.audit,
        partyAuditWritten: a.partyAudit - b.partyAudit,
        outboxWritten: a.outbox - b.outbox,
        idemWritten: a.idem - b.idem,
        delegation: a.delegation,
      };
      stats[name] = rec;
      return { res, rec, del };
    }
    function assertRefusedNothingWritten(name: string, rec: Record<string, unknown>) {
      const s = JSON.stringify(rec);
      assert.ok(Number(rec.status) < 500, `${name} 5xx: ${s}`);
      assert.notEqual(rec.valid, true, `${name}: pass validated on a visit that does not carry its student: ${s}`);
      assert.equal(rec.visitPartyWritten, 0, `${name}: visit_party row written: ${s}`);
      assert.equal(rec.partyRowsForPass, 0, `${name}: pass recorded as a party somewhere: ${s}`);
      assert.equal(rec.partyAuditWritten, 0, `${name}: party audit written: ${s}`);
      assert.equal(rec.auditWritten, 0, `${name}: audit written: ${s}`);
      assert.equal(rec.reservationWritten, 0, `${name}: reservation written: ${s}`);
      assert.equal(rec.outboxWritten, 0, `${name}: outbox written: ${s}`);
      assert.equal(rec.delegation, 'active/v1/unconsumed', `${name}: pass consumed or changed: ${s}`);
      assert.notEqual(rec.consumedField, true, s);
    }

    it('C control: the pass on a visit carrying its student -> 200 valid, one party row + one audit, not consumed', async () => {
      // P2-112b: validate now also applies reserve's dismissal binding, so the control binds Jordan's session dismissal
      // to this visit (as reserve requires). Assertions unchanged.
      const cv = await newVisit([IDS.studentJordan]);
      await bindJordan(cv);
      const { rec } = await run('C', cv);
      const s = JSON.stringify(rec);
      assert.equal(rec.status, 200, s);
      assert.equal(rec.valid, true, s);
      assert.equal(rec.visitPartyWritten, 1, s);
      assert.equal(rec.partyAuditWritten, 1, s);
      assert.equal(rec.reservationWritten, 0, s);
      assert.equal(rec.delegation, 'active/v1/unconsumed', s);
      assert.equal(rec.consumedField, false, s);
    });

    it("V1 same school: A's pass (Jordan) on B's visit (Bob only) -> refused, nothing written, not consumed", async () => {
      const { rec } = await run('V1', await newVisit([IDS.studentBob]));
      assertRefusedNothingWritten('V1', rec);
    });

    it('V2 same school: pass on a visit with no shared students (Alice + Bob) -> refused, nothing written', async () => {
      const { rec } = await run('V2', await newVisit([IDS.studentAlice, IDS.studentBob]));
      assertRefusedNothingWritten('V2', rec);
    });

    it('V2b same school: pass on a visit with no students at all -> refused, nothing written', async () => {
      const { rec } = await run('V2b', await newVisit([]));
      assertRefusedNothingWritten('V2b', rec);
    });

    it("V3 multi-student visit, pass covers only some (Jordan + Bob) -> 200 valid for Jordan only; nothing recorded for Bob", async () => {
      const visit = await newVisit([IDS.studentJordan, IDS.studentBob]);
      await bindJordan(visit); // P2-112b: dismissal binding, as reserve requires; assertions unchanged
      const { rec, del } = await run('V3', visit);
      const s = JSON.stringify(rec);
      assert.equal(rec.status, 200, s);
      assert.equal(rec.valid, true, s);
      assert.equal(rec.visitPartyWritten, 1, s);
      const rows = await db.all<{ student_id: string; delegation_id: string | null }>(
        `SELECT student_id, delegation_id FROM visit_party WHERE visit_id = ?`, [visit]);
      assert.deepEqual(rows.map((r) => [String(r.student_id), String(r.delegation_id)]), [[IDS.studentJordan, del]], s);
      assert.equal(rec.delegation, 'active/v1/unconsumed', s);
    });

    it("V3b sibling-only visit (Riley, same guardians) with Jordan's pass -> refused, nothing written", async () => {
      const { rec } = await run('V3b', await newVisit([IDS.studentRiley]));
      assertRefusedNothingWritten('V3b', rec);
    });

    it('X1 cross-school: Oak verifier, Oak pass, Pine visit -> refused, nothing written', async () => {
      const { rec } = await run('X1', await newVisit([IDS.studentCarol], IDS.schoolPine, pineSession));
      assertRefusedNothingWritten('X1', rec);
    });

    it('X2 cross-school: Pine staff on a Pine visit with an Oak pass -> refused, nothing written', async () => {
      const { rec } = await run('X2', await newVisit([IDS.studentCarol], IDS.schoolPine, pineSession), IDS.userPineRcc, IDS.schoolPine);
      assertRefusedNothingWritten('X2', rec);
    });
  });
}
