/**
 * P2-123l Backend hardening from Security P2-125s5:
 * NF-24 residual (invitation/visit same-key races), NF-25 (verify-vs-revoke revision),
 * NF-26 (UPPER invitation id approve/deny), NF-27 (return-to-class allowlist),
 * party-route C11 (canonical studentId in release.reserve audit), R-RAW-1/2 helper.
 * Drivers: sql.js + PGlite; RG_TEST_TCP_PG=1 adds throwaway TCP pg (fail-loud).
 * Synthetic only. No contract, route, role, migration, QA, or Security-test edits.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { DbClient } from '../src/db/client.js';
import { buildApp } from '../src/app.js';
import { IDS } from '../src/db/ids.js';
import { SEED_SCHOOL_DATE } from '../src/db/seed.js';
import { authHeaders } from './helpers/authHeaders.js';
import { TEST_DRIVERS, openTestDb } from './helpers/testDrivers.js';

if (process.env.RG_TEST_TCP_PG === '1' && !TEST_DRIVERS.includes('pg')) {
  throw new Error('P2-123l: RG_TEST_TCP_PG=1 but pg is not in TEST_DRIVERS (no silent fallback)');
}

const J = IDS.studentJordan;
const S = IDS.sessionOakEnhanced;
const OAK = IDS.schoolOak;
const ADMIN = IDS.userOakAdmin;
const RCC = IDS.userOakRcc;
const VER = IDS.userOakVerifier;
const RTC_BEFORE_KEYS = ['id', 'session_id', 'student_id', 'visit_id', 'state', 'version', 'release_commit_id'] as const;

function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function parseState(v: unknown): Record<string, unknown> | null {
  if (v == null) return null;
  if (typeof v === 'object' && !Array.isArray(v)) return v as Record<string, unknown>;
  return JSON.parse(String(v)) as Record<string, unknown>;
}

for (const driver of TEST_DRIVERS) {
  describe(`P2-123l s5 hardening (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    let dateN = 0;

    before(async () => {
      db = await openTestDb(driver);
      assert.equal(db.driver, driver, `opened ${db.driver}, expected ${driver} (no fallback)`);
      if (driver === 'pg') {
        const p = await db.get<{ p: number; d: string }>(`SELECT inet_server_port() AS p, current_database() AS d`);
        assert.ok(p && Number(p.p) !== 5432 && !/rideguard_cloud/.test(String(p.d)), 'throwaway pg only');
      }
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

    async function openSession(): Promise<string> {
      const date = nextDate();
      const c = await post('/v1/sessions', ADMIN, { schoolId: OAK, schoolDate: date, mode: 'ENHANCED_SECURITY', policyRevision: 1 }, randomUUID());
      assert.equal(c.statusCode, 201, c.body);
      const sid = String(c.json().sessionId);
      const st = await post(`/v1/sessions/${sid}/start`, ADMIN, { expectedVersion: 1 }, randomUUID());
      assert.equal(st.statusCode, 200, st.body);
      return sid;
    }

    it('NF-24 residual: POST /v1/invitations same-key overlap: 0 5xx, one row, replay body', async () => {
      const rounds = driver === 'pg' ? 24 : 8;
      let fiveXx = 0;
      let dups = 0;
      for (let i = 0; i < rounds; i++) {
        const g = randomUUID();
        await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-123l guardian', ?)`, [g, `${g.slice(-12)}@synthetic.invalid`]);
        await db.run(
          `INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`,
          [randomUUID(), IDS.tenant, OAK, g, JSON.stringify(['guardian'])],
        );
        const body = { guardianUserId: g, studentId: IDS.studentAlice, note: `synthetic nf24-inv ${i}` };
        const key = randomUUID();
        const before = await count(`SELECT COUNT(*) AS c FROM guardian_invitation WHERE guardian_user_id = ?`, [g]);
        const [a, b] = await Promise.all([
          post('/v1/invitations', ADMIN, body, key),
          post('/v1/invitations', ADMIN, body, key),
        ]);
        if (a.statusCode >= 500 || b.statusCode >= 500) fiveXx += 1;
        const after = await count(`SELECT COUNT(*) AS c FROM guardian_invitation WHERE guardian_user_id = ?`, [g]);
        const added = after - before;
        if (added !== 1) dups += 1;
        assert.equal(a.statusCode < 500 && b.statusCode < 500, true, `invitations round ${i} ${a.statusCode}/${b.statusCode} ${a.body} ${b.body}`);
        assert.equal(added, 1, `invitations round ${i} added=${added}`);
        const winner = a.statusCode === 201 ? a : b;
        const loser = a.statusCode === 201 ? b : a;
        assert.equal(winner.statusCode, 201, winner.body);
        assert.ok(loser.statusCode === 201 || loser.statusCode === 200, loser.body);
        const idOf = (r: typeof a) => String(r.json().invitationId ?? '');
        if (loser.statusCode < 500) assert.equal(idOf(a), idOf(b), `invitations round ${i} replay id mismatch`);
      }
      assert.equal(fiveXx, 0, `invitations 5xx rounds=${fiveXx}/${rounds}`);
      assert.equal(dups, 0, `invitations dup-effect rounds=${dups}/${rounds}`);
    });

    it('NF-24 residual: POST /v1/visits same-key overlap: 0 5xx, one row, replay body', async () => {
      const rounds = driver === 'pg' ? 24 : 8;
      let fiveXx = 0;
      let dups = 0;
      for (let i = 0; i < rounds; i++) {
        const sid = await openSession();
        const body = { sessionId: sid, laneId: 'L1', studentIds: [IDS.studentAlice], queueImmediately: false };
        const key = randomUUID();
        const before = await count(`SELECT COUNT(*) AS c FROM vehicle_visit WHERE session_id = ?`, [sid]);
        const [a, b] = await Promise.all([
          post('/v1/visits', RCC, body, key),
          post('/v1/visits', RCC, body, key),
        ]);
        if (a.statusCode >= 500 || b.statusCode >= 500) fiveXx += 1;
        const after = await count(`SELECT COUNT(*) AS c FROM vehicle_visit WHERE session_id = ?`, [sid]);
        const added = after - before;
        if (added !== 1) dups += 1;
        assert.equal(a.statusCode < 500 && b.statusCode < 500, true, `visits round ${i} ${a.statusCode}/${b.statusCode} ${a.body} ${b.body}`);
        assert.equal(added, 1, `visits round ${i} added=${added}`);
        const idOf = (r: typeof a) => String(r.json().visitId ?? r.json().id ?? '');
        if (a.statusCode < 500 && b.statusCode < 500) assert.equal(idOf(a), idOf(b), `visits round ${i} replay id mismatch`);
      }
      assert.equal(fiveXx, 0, `visits 5xx rounds=${fiveXx}/${rounds}`);
      assert.equal(dups, 0, `visits dup-effect rounds=${dups}/${rounds}`);
    });

    it('NF-26: UPPER-case invitation id on approve/deny returns 2xx, stores idempotency, replay works', async () => {
      for (const decision of ['approve', 'deny'] as const) {
        const g = randomUUID();
        await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-123l nf26', ?)`, [g, `${g.slice(-12)}@synthetic.invalid`]);
        await db.run(
          `INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`,
          [randomUUID(), IDS.tenant, OAK, g, JSON.stringify(['guardian'])],
        );
        const created = await post('/v1/invitations', ADMIN, { guardianUserId: g, studentId: IDS.studentBob, note: `nf26 ${decision}` }, randomUUID());
        assert.equal(created.statusCode, 201, created.body);
        const id = String(created.json().invitationId);
        assert.equal(id, id.toLowerCase());
        await db.run(`UPDATE guardian_invitation SET accepted_at = ?, state = 'pending_school_approval' WHERE id = ?`, ['2026-01-01T00:00:00.000Z', id]);
        const upper = id.toUpperCase();
        const key = randomUUID();
        const r = await post(`/v1/invitations/${upper}/${decision}`, ADMIN, { expectedVersion: 1 }, key);
        assert.ok(r.statusCode < 500, `NF-26 ${decision} ${r.statusCode} ${r.body}`);
        assert.equal(r.statusCode, 200, r.body);
        assert.equal(String(r.json().invitationId), id);
        const recs = await count(
          `SELECT COUNT(*) AS c FROM idempotency_record WHERE key = ? AND route = ?`,
          [key, `POST /v1/invitations/:invitationId/${decision}`],
        );
        assert.equal(recs, 1, `NF-26 ${decision} missing idempotency record`);
        const replay = await post(`/v1/invitations/${upper}/${decision}`, ADMIN, { expectedVersion: 1 }, key);
        assert.equal(replay.statusCode, 200, replay.body);
        assert.equal(String(replay.json().invitationId), id);
      }
    });

    async function partyFixture(kind: 'guardian' | 'delegate') {
      await db.run(`DELETE FROM release_reservation WHERE student_id = ?`, [J]);
      await db.run(`DELETE FROM student_dismissal WHERE student_id = ?`, [J]);
      await db.run(`DELETE FROM driver_verification WHERE visit_id IN (SELECT id FROM vehicle_visit WHERE session_id = ?)`, [S]);
      const visit = randomUUID(), dis = randomUUID(), g = randomUUID();
      await db.run(`INSERT INTO app_user(id,display_name,email) VALUES (?,'P2-123l party',?)`, [g, `${g}@synthetic.invalid`]);
      const col = driver === 'sqljs' ? 'permissions_json' : 'permissions';
      await db.run(
        `INSERT INTO guardian_student_relationship(id,tenant_id,school_id,guardian_user_id,student_id,source,${col},effective_from) VALUES (?,?,?,?,?,'school_roster',?,'2026-01-01T00:00:00.000Z')`,
        [randomUUID(), IDS.tenant, OAK, g, J, driver === 'sqljs' ? JSON.stringify(['view_today', 'create_delegation']) : ['view_today', 'create_delegation']],
      );
      await db.run(`INSERT INTO vehicle_visit(id,tenant_id,school_id,session_id,lane_id,state,version) VALUES (?,?,?,?,'L1','queued',1)`, [visit, IDS.tenant, OAK, S]);
      await db.run(`INSERT INTO visit_student(visit_id,student_id) VALUES (?,?)`, [visit, J]);
      await db.run(
        `INSERT INTO student_dismissal(id,tenant_id,school_id,session_id,student_id,visit_id,state,version) VALUES (?,?,?,?,?,?,'ready_for_pickup',1)`,
        [dis, IDS.tenant, OAK, S, J, visit],
      );
      let person = g, delegation: string | null = null;
      if (kind === 'guardian') {
        const r = await post(`/v1/visits/${visit}/guardian-arrival`, VER, { studentId: J, guardianUserId: g }, randomUUID());
        assert.equal(r.statusCode, 200, r.body);
      } else {
        delegation = randomUUID();
        person = delegation;
        const token = `opaque-${randomUUID()}`, now = Date.now();
        await db.run(
          `INSERT INTO delegation(id,tenant_id,school_id,student_id,delegate_name,delegate_contact,school_date,window_start,window_end,creator_user_id,authorization_revision,state,version) VALUES (?,?,?,?,'Synthetic P2-123l delegate','synthetic.invalid',?,?,?,?,1,'active',1)`,
          [delegation, IDS.tenant, OAK, J, SEED_SCHOOL_DATE, new Date(now - 3600000).toISOString(), new Date(now + 3600000).toISOString(), IDS.userOakGuardianAvery],
        );
        await db.run(`INSERT INTO qr_presentation(id,delegation_id,nonce_hash,expires_at,key_version) VALUES (?,?,?,'2099-01-01T00:00:00.000Z',1)`, [randomUUID(), delegation, createHash('sha256').update(token).digest('hex')]);
        const r = await post('/v1/qr-presentations/validate', VER, { opaqueToken: token, visitId: visit }, randomUUID());
        assert.equal(r.statusCode, 200, r.body);
      }
      return { visit, dis, g, person, delegation };
    }

    it('C11: party-route release.reserve audit studentId is the server-canonical id, not client-cased input', async () => {
      const v = await partyFixture('guardian');
      const before = await count(`SELECT COUNT(*) AS c FROM audit_event WHERE action = 'release.reserve'`);
      const r = await post(
        `/v1/visits/${v.visit}/students/${J.toUpperCase()}/reserve-release`,
        RCC,
        { sessionId: S, edgeEpoch: 1 },
        randomUUID(),
      );
      assert.equal(r.statusCode, 200, r.body);
      assert.equal(String(r.json().studentId), J);
      const row = await db.get<{ after_state: unknown }>(
        `SELECT after_state FROM audit_event WHERE action = 'release.reserve' ORDER BY recorded_at DESC`,
      );
      assert.ok(row, 'expected a release.reserve audit row');
      const after = parseState(row.after_state);
      assert.equal(String(after?.studentId), J, `audit studentId was ${String(after?.studentId)}`);
      assert.equal(String(after?.studentId), String(after?.studentId).toLowerCase());
      assert.equal(await count(`SELECT COUNT(*) AS c FROM audit_event WHERE action = 'release.reserve'`), before + 1);
    });

    it('NF-25: a 201 verification never stores a post-revoke (terminal) revision; handoff stays refused', async () => {
      const rounds = driver === 'pg' ? 60 : 12;
      const term: string[] = [];
      for (let i = 0; i < rounds; i++) {
        const v = await partyFixture('delegate');
        const [vr, rv] = await Promise.all([
          post(`/v1/visits/${v.visit}/driver-verifications`, VER, { driverPersonId: v.person, approvedMethod: 'staff_visual_id_check', authorizationRevision: 1 }, randomUUID()),
          post(`/v1/delegations/${v.delegation}/revoke`, IDS.userOakGuardianAvery, { expectedVersion: 1, reason: 'synthetic nf25' }, randomUUID()),
        ]);
        const grant = await db.get<{ state: string; authorization_revision: number }>(
          `SELECT state, authorization_revision FROM delegation WHERE id = ?`,
          [v.delegation],
        );
        if (vr.statusCode === 201) {
          const stored = Number(vr.json().authorizationRevision);
          const row = await db.get<{ authorization_revision: number }>(
            `SELECT authorization_revision FROM driver_verification WHERE id = ?`,
            [vr.json().verificationId],
          );
          if (stored !== 1 || Number(row?.authorization_revision) !== 1) {
            term.push(`#${i} v=${vr.statusCode} stored=${stored} row=${row?.authorization_revision} grant=${grant?.state}/${grant?.authorization_revision}`);
          }
        } else {
          assert.ok(vr.statusCode < 500, `NF-25 verify 5xx ${vr.statusCode} ${vr.body}`);
        }
        assert.ok(rv.statusCode === 200 || rv.statusCode === 409, `revoke ${rv.statusCode} ${rv.body}`);
        if (vr.statusCode === 201) {
          const h = await post(`/v1/dismissals/${v.dis}/handoff`, RCC, { expectedVersion: 1, visitId: v.visit, verificationId: vr.json().verificationId }, randomUUID());
          assert.notEqual(h.statusCode, 200, `NF-25 handoff must be refused, got ${h.statusCode} ${h.body}`);
        }
      }
      assert.equal(term.length, 0, `NF-25 terminal revision on 201: ${term.join(' ; ')}`);
    });

    it('NF-27: return-to-class before_state is the explicit allowlist (no hold_reason / retain_safe_disposition / extra columns)', async () => {
      const v = await partyFixture('delegate');
      const tokenWait = v; // already has party
      const reserve = await post(
        `/v1/visits/${v.visit}/students/${J}/reserve-release`,
        RCC,
        { sessionId: S, authorizationRevision: 1, edgeEpoch: 1 },
        randomUUID(),
      );
      assert.equal(reserve.statusCode, 200, reserve.body);
      const commit = await post(`/v1/release-reservations/${reserve.json().reservationId}/commit-consumption`, RCC, {}, randomUUID());
      assert.equal(commit.statusCode, 200, commit.body);
      const ver = await post(
        `/v1/visits/${v.visit}/driver-verifications`,
        VER,
        { driverPersonId: v.person, approvedMethod: 'staff_visual_id_check', authorizationRevision: 1 },
        randomUUID(),
      );
      assert.equal(ver.statusCode, 201, ver.body);
      const ho = await post(`/v1/dismissals/${v.dis}/handoff`, RCC, { expectedVersion: 1, visitId: v.visit, verificationId: ver.json().verificationId }, randomUUID());
      assert.equal(ho.statusCode, 200, ho.body);
      await db.run(
        `UPDATE student_dismissal SET hold_reason = ?, retain_safe_disposition = ? WHERE id = ?`,
        ['synthetic-hold-secret', 'synthetic-retain-secret', v.dis],
      );
      const row = await db.get<{ version: number }>(`SELECT version FROM student_dismissal WHERE id = ?`, [v.dis]);
      const rtc = await post(
        `/v1/dismissals/${v.dis}/return-to-class`,
        RCC,
        { expectedVersion: Number(row?.version), reason: 'Synthetic return to classroom', responsibleStaffId: IDS.userOakTeacher },
        randomUUID(),
      );
      assert.equal(rtc.statusCode, 200, rtc.body);
      const audit = await db.get<{ before_state: unknown }>(
        `SELECT before_state FROM audit_event WHERE action = 'dismissal_return_to_class' AND entity_id = ? ORDER BY recorded_at DESC`,
        [v.dis],
      );
      const before = parseState(audit?.before_state);
      assert.ok(before, 'expected before_state');
      const keys = Object.keys(before).sort();
      assert.deepEqual(keys, [...RTC_BEFORE_KEYS].sort(), `NF-27 before_state keys ${JSON.stringify(keys)}`);
      assert.equal('hold_reason' in before, false);
      assert.equal('retain_safe_disposition' in before, false);
      assert.equal('hold_disposition' in before, false);
      assert.equal('held_responsible_staff_id' in before, false);
      assert.equal('retain_responsible_staff_id' in before, false);
      void tokenWait;
    });

    it('R-RAW-1/2: one core-denylist helper for raw audit/outbox writers; forbidden keys rejected with no write and no secret echo', async () => {
      let mod: {
        CORE_FORBIDDEN_AUDIT_PAYLOAD_KEYS: readonly string[];
        insertRawAuditEvent: (db: DbClient, input: Record<string, unknown>) => Promise<void>;
        RAW_AUDIT_EMITTER_ALLOWED_KEYS: Record<string, readonly string[]>;
        ForbiddenCoreAuditPayloadError: new (key: string) => Error & { key: string };
      };
      try {
        mod = (await import('../src/util/rawAudit.js')) as typeof mod;
      } catch (err) {
        assert.fail(`R-RAW-1 helper missing (../src/util/rawAudit.js): ${String(err)}`);
        return;
      }
      assert.ok(mod.CORE_FORBIDDEN_AUDIT_PAYLOAD_KEYS.includes('email'));
      assert.ok(mod.CORE_FORBIDDEN_AUDIT_PAYLOAD_KEYS.includes('claimToken'));
      assert.equal(mod.CORE_FORBIDDEN_AUDIT_PAYLOAD_KEYS.includes('guardianUserId'), false);
      assert.equal(mod.CORE_FORBIDDEN_AUDIT_PAYLOAD_KEYS.includes('guardian_user_id'), false);
      assert.equal(mod.CORE_FORBIDDEN_AUDIT_PAYLOAD_KEYS.includes('permissions'), false);
      const rtcKeys = mod.RAW_AUDIT_EMITTER_ALLOWED_KEYS['dismissal_return_to_class.before_state'];
      assert.ok(rtcKeys, 'R-RAW-2 must pin dismissal_return_to_class.before_state');
      assert.deepEqual([...rtcKeys].sort(), [...RTC_BEFORE_KEYS].sort());
      const before = await count(`SELECT COUNT(*) AS c FROM audit_event`);
      let threw: Error | null = null;
      try {
        await db.transaction(async () => {
          await mod.insertRawAuditEvent(db, {
            tenantId: IDS.tenant,
            schoolId: OAK,
            actorId: ADMIN,
            action: 'create_session',
            entityType: 'dismissal_session',
            entityId: randomUUID(),
            reason: null,
            stateVersion: 1,
            beforeState: null,
            afterState: { email: 'secret-should-not-echo@synthetic.invalid' },
            sessionId: null,
          });
        });
      } catch (err) {
        threw = err as Error;
      }
      assert.ok(threw, 'core denylist must reject email in after_state');
      assert.equal(/secret-should-not-echo|synthetic\.invalid/i.test(String(threw)), false, `rejection echoed a secret: ${String(threw)}`);
      assert.equal(await count(`SELECT COUNT(*) AS c FROM audit_event`), before, 'rejected raw audit must write 0 rows');
    });
  });
}
