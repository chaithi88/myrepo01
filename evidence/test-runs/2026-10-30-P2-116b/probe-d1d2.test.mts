/**
 * P2-116b part 3: verify Architect P2-097s D1/D2 against the P2-115b notes (docs-only correction; no code change).
 * Records every SQL statement issued during each request (db.get/all/run wrapper) and the idempotency_record count.
 * Run from services/cloud-api: node --import tsx --test ../../evidence/test-runs/2026-10-30-P2-116b/probe-d1d2.test.mts
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
const R = new URL('../../../services/cloud-api/', import.meta.url).pathname;
const { SEED_SCHOOL_DATE } = await import(`${R}src/db/seed.ts`);
const { IDS } = await import(`${R}src/db/ids.ts`);
const { buildApp } = await import(`${R}src/app.ts`);
const { authHeaders } = await import(`${R}test/helpers/authHeaders.ts`);
const { TEST_DRIVERS, openTestDb } = await import(`${R}test/helpers/testDrivers.ts`);

const J = IDS.studentJordan;
let gSeq = 0x80;
const newUserId = () => `33333333-3333-4333-8333-33333316${(gSeq++).toString(16).padStart(4, '0')}`;
const hash = (t: string) => createHash('sha256').update(t).digest('hex');

for (const driver of TEST_DRIVERS) {
  describe(`P2-116b D1/D2 verification (${driver})`, { concurrency: 1 }, () => {
    let db: any;
    let app: any;
    const stats: Record<string, unknown> = {};
    let sqlLog: string[] | null = null;
    const isSqlite = () => db.driver === 'sqljs';
    const post = (url: string, actor: string, body: unknown, idem: string = randomUUID()) =>
      app.inject({ method: 'POST', url, headers: authHeaders(actor, IDS.schoolOak, idem), payload: body as object });
    const count = async (sql: string, p: unknown[] = []) => Number((await db.get<{ c: number }>(sql, p as never))?.c ?? 0);
    const snapshot = async () => JSON.stringify({
      reservations: await db.all(`SELECT id, release_commit_id FROM release_reservation ORDER BY id`),
      delegations: await db.all(`SELECT id, state, version, consumption_release_commit_id FROM delegation ORDER BY id`),
      dismissals: await db.all(`SELECT id, state, version, visit_id, release_commit_id FROM student_dismissal ORDER BY id`),
      party: await count(`SELECT COUNT(*) AS c FROM visit_party`),
      audit: await count(`SELECT COUNT(*) AS c FROM audit_event`),
      outbox: await count(`SELECT COUNT(*) AS c FROM outbox_event`),
      idem: await count(`SELECT COUNT(*) AS c FROM idempotency_record`),
    });
    const handedOverToday = () => count(
      `SELECT COUNT(*) AS c FROM student_dismissal d JOIN dismissal_session s ON s.id = d.session_id
       WHERE d.student_id = ? AND d.state = 'handed_over' AND s.school_date = ?`, [J, SEED_SCHOOL_DATE]);
    const committedToday = () => count(
      `SELECT COUNT(*) AS c FROM release_reservation r JOIN dismissal_session s ON s.id = r.session_id
       WHERE r.student_id = ? AND r.release_commit_id IS NOT NULL AND s.school_date = ?`, [J, SEED_SCHOOL_DATE]);
    const log: string[] = [];
    const rec = (step: string, r: { statusCode: number; body: string }) => {
      let code: unknown = null;
      try { code = JSON.parse(r.body).code ?? null; } catch { /* non-json */ }
      log.push(`${step} -> ${r.statusCode}${code ? ' ' + code : ''}`);
    };
    /** Exact 409 ALREADY_CONSUMED ErrorBody and zero writes. */
    async function refused(r: { statusCode: number; body: string; json: () => any }, before: string, what: string) {
      assert.equal(r.statusCode, 409, `${what}: ${r.body}`);
      const b = r.json();
      assert.deepEqual(Object.keys(b).sort(), ['code', 'message', 'requestId'], what);
      assert.equal(b.code, 'ALREADY_CONSUMED', what);
      assert.equal(typeof b.message, 'string');
      assert.equal(await snapshot(), before, `${what} wrote something`);
    }

    async function newGuardian() {
      const id = newUserId();
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-116b guardian', ?)`, [id, `${id.slice(-8)}@synthetic.invalid`]);
      await db.run(
        `INSERT INTO guardian_student_relationship (id, tenant_id, school_id, guardian_user_id, student_id, source, ${isSqlite() ? 'permissions_json' : 'permissions'}, effective_from, effective_to, restriction_ref)
         VALUES (?, ?, ?, ?, ?, 'school_roster', ?, '2026-09-01T00:00:00.000Z', NULL, NULL)`,
        [randomUUID(), IDS.tenant, IDS.schoolOak, id, J, isSqlite() ? JSON.stringify(['view_today', 'create_delegation']) : ['view_today', 'create_delegation']],
      );
      return id;
    }
    async function newSession(mode: 'STANDARD' | 'ENHANCED_SECURITY') {
      const id = randomUUID();
      await db.run(
        `INSERT INTO dismissal_session (id, tenant_id, school_id, school_date, mode, policy_revision, status, version) VALUES (?, ?, ?, ?, ?, 1, 'active', 1)`,
        [id, IDS.tenant, IDS.schoolOak, SEED_SCHOOL_DATE, mode],
      );
      return id;
    }
    /** A visit holding Jordan in `session`, plus Jordan's ready_for_pickup dismissal there bound to it. */
    async function visitWithDismissal(session: string) {
      const visit = randomUUID();
      await db.run(`INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version) VALUES (?, ?, ?, ?, 'L1', NULL, NULL, 'queued', 1)`, [visit, IDS.tenant, IDS.schoolOak, session]);
      await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [visit, J]);
      await db.run(`DELETE FROM student_dismissal WHERE session_id = ? AND student_id = ?`, [session, J]);
      const dis = randomUUID();
      await db.run(
        `INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version) VALUES (?, ?, ?, ?, ?, ?, 'ready_for_pickup', 1)`,
        [dis, IDS.tenant, IDS.schoolOak, session, J, visit],
      );
      return { session, visit, dis };
    }
    const verify = (visitId: string) =>
      db.run(`INSERT INTO driver_verification (id, visit_id, verifier_user_id, method, person_ref, authorization_revision) VALUES (?, ?, ?, 'staff_visual_id', 'driver-p2116b', 1)`, [randomUUID(), visitId, IDS.userOakVerifier]);
    const arrive = (visit: string, g: string) =>
      post(`/v1/visits/${visit}/guardian-arrival`, IDS.userOakRcc, { studentId: J, guardianUserId: g });
    const vReserve = (v: { visit: string; session: string }, extra: Record<string, unknown> = {}) =>
      post(`/v1/visits/${v.visit}/students/${J}/reserve-release`, IDS.userOakRcc, { sessionId: v.session, edgeEpoch: 1, ...extra });
    const rCommit = (reservationId: string) => post(`/v1/release-reservations/${reservationId}/commit-consumption`, IDS.userOakRcc, {});
    const handoff = (v: { visit: string; dis: string }, extra: Record<string, unknown> = {}) =>
      post(`/v1/dismissals/${v.dis}/handoff`, IDS.userOakRcc, { expectedVersion: 1, visitId: v.visit, ...extra });
    const confirm = (v: { dis: string }, releaseCommitId: string, expectedVersion = 2) =>
      post(`/v1/dismissals/${v.dis}/confirm-physical-handoff`, IDS.userOakRcc, { expectedVersion, releaseCommitId });
    async function newDelegation() {
      const creator = await newGuardian();
      const id = randomUUID();
      const now = Date.now();
      await db.run(
        `INSERT INTO delegation (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date, window_start, window_end, creator_user_id, authorization_revision, state, version)
         VALUES (?, ?, ?, ?, 'P2116b Delegate', '+15555551150', ?, ?, ?, ?, 1, 'active', 1)`,
        [id, IDS.tenant, IDS.schoolOak, J, SEED_SCHOOL_DATE, new Date(now - 3600_000).toISOString(), new Date(now + 86400_000).toISOString(), creator],
      );
      return id;
    }
    async function qrValidate(del: string, visit: string) {
      const token = `tok-${randomUUID()}`;
      await db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z', 1)`, [randomUUID(), del, hash(token)]);
      const v = await post('/v1/qr-presentations/validate', IDS.userOakVerifier, { opaqueToken: token, visitId: visit });
      assert.equal(v.statusCode, 200, v.body);
      assert.equal(v.json().valid, true, v.body);
    }
    /** Remove Jordan's release state from earlier tests so each test starts with no release today. */
    async function resetJordan() {
      await db.run(`DELETE FROM release_reservation WHERE student_id = ?`, [J]);
      await db.run(`DELETE FROM student_dismissal WHERE student_id = ? AND session_id <> ?`, [J, IDS.sessionOakEnhanced]);
      await db.run(`UPDATE student_dismissal SET state = 'expected', release_commit_id = NULL WHERE student_id = ? AND session_id = ?`, [J, IDS.sessionOakEnhanced]);
      await db.run(`UPDATE dismissal_session SET status = 'closed' WHERE school_id = ? AND id <> ? AND status = 'active'`, [IDS.schoolOak, IDS.sessionOakEnhanced]);
    }
    /** Guardian arrived + verified at a fresh visit in `session`. */
    async function guardianAt(session: string, g?: string) {
      const guardian = g ?? (await newGuardian());
      const v = await visitWithDismissal(session);
      const a = await arrive(v.visit, guardian);
      rec(`arrival ${session.slice(0, 4)}`, a);
      assert.ok(a.statusCode === 200 || a.statusCode === 201, a.body);
      await verify(v.visit);
      return { ...v, g: guardian };
    }


    const norm = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 90);
    async function traced(fn: () => Promise<any>) {
      const idem0 = await count(`SELECT COUNT(*) AS c FROM idempotency_record`);
      const snap0 = await snapshot();
      sqlLog = [];
      const r = await fn();
      const sql = sqlLog; sqlLog = null;
      return { r, sql, idemDelta: (await count(`SELECT COUNT(*) AS c FROM idempotency_record`)) - idem0, unchanged: (await snapshot()) === snap0 };
    }
    async function delegateReserved() {
      await resetJordan();
      const v = await visitWithDismissal(IDS.sessionOakEnhanced);
      await verify(v.visit);
      const del = await newDelegation();
      await qrValidate(del, v.visit);
      const dr = await post(`/v1/delegations/${del}/reserve-release`, IDS.userOakRcc, { studentId: J, sessionId: v.session, visitId: v.visit, authorizationRevision: 1, edgeEpoch: 1 });
      assert.equal(dr.statusCode, 200, dr.body);
      return { ...v, del, reservationId: dr.json().reservationId as string };
    }

    before(async () => {
      db = await openTestDb(driver);
      for (const m of ['get', 'all', 'run'] as const) {
        const orig = db[m].bind(db);
        db[m] = (sql: string, p?: unknown[]) => { if (sqlLog) sqlLog.push(`${m}: ${norm(sql)}`); return orig(sql, p); };
      }
      app = await buildApp(db);
      await app.ready();
    });
    after(async () => {
      console.log(`P2-116b-D1D2[${driver}] STATS ${JSON.stringify(stats, null, 1)}`);
      await app.close();
      await db.close();
    });

    it('D1a malformed + upper-case reservationId, fresh key: 422 after actor + idempotency reads only; nothing stored', async () => {
      const v = await delegateReserved();
      for (const [name, rid] of [['notUuid', 'not-a-uuid'], ['upper', v.reservationId.toUpperCase()]] as const) {
        const t = await traced(() => post(`/v1/delegations/${v.del}/commit-consumption`, IDS.userOakRcc, { reservationId: rid }));
        stats[`D1a_${name}`] = { status: t.r.statusCode, body: t.r.json(), sql: t.sql, idemDelta: t.idemDelta, unchanged: t.unchanged };
        assert.equal(t.r.statusCode, 422);
        assert.equal(t.r.json().code, 'VALIDATION');
        assert.equal(t.r.json().message, 'reservationId must be a uuid');
        assert.equal(t.idemDelta, 0);
        assert.ok(t.unchanged);
        assert.ok(t.sql.every((s: string) => /FROM (app_user|membership|idempotency_record)\b/.test(s)), JSON.stringify(t.sql));
        assert.ok(t.sql.some((s: string) => /FROM idempotency_record/.test(s)), 'idempotency lookup precedes the 422');
      }
    });

    it('D1b same key re-sent with the same malformed body: 422 again (no record stored, nothing replayed)', async () => {
      const v = await delegateReserved();
      const key = randomUUID();
      const a = await post(`/v1/delegations/${v.del}/commit-consumption`, IDS.userOakRcc, { reservationId: 'bad' }, key);
      const b = await traced(() => post(`/v1/delegations/${v.del}/commit-consumption`, IDS.userOakRcc, { reservationId: 'bad' }, key));
      stats.D1b = { first: `${a.statusCode} ${a.json().code}`, second: `${b.r.statusCode} ${b.r.json().code}`, idemDelta: b.idemDelta };
      assert.equal(a.statusCode, 422); assert.equal(b.r.statusCode, 422); assert.equal(b.idemDelta, 0);
    });

    it('D1c key of a stored 200: same body -> 200 replay; malformed body on that key -> 409 IDEMPOTENCY_KEY_REUSE (precedes the 422)', async () => {
      const v = await delegateReserved();
      const key = randomUUID();
      const ok = await post(`/v1/delegations/${v.del}/commit-consumption`, IDS.userOakRcc, { reservationId: v.reservationId }, key);
      assert.equal(ok.statusCode, 200, ok.body);
      const rep = await traced(() => post(`/v1/delegations/${v.del}/commit-consumption`, IDS.userOakRcc, { reservationId: v.reservationId }, key));
      const bad = await traced(() => post(`/v1/delegations/${v.del}/commit-consumption`, IDS.userOakRcc, { reservationId: 'not-a-uuid' }, key));
      stats.D1c = { replay: { status: rep.r.statusCode, replayFlag: rep.r.json().replay, sql: rep.sql }, malformedOnStoredKey: { status: bad.r.statusCode, body: bad.r.json(), sql: bad.sql, idemDelta: bad.idemDelta } };
      assert.equal(rep.r.statusCode, 200); assert.equal(rep.r.json().replay, true);
      assert.equal(bad.r.statusCode, 409); assert.equal(bad.r.json().code, 'IDEMPOTENCY_KEY_REUSE'); assert.equal(bad.idemDelta, 0);
    });

    it('D2 party-neutral commit with a non-uuid id: 404 RESERVATION_UNKNOWN (not 409); nothing stored', async () => {
      const t = await traced(() => post(`/v1/release-reservations/not-a-uuid/commit-consumption`, IDS.userOakRcc, {}));
      stats.D2 = { status: t.r.statusCode, body: t.r.json(), sql: t.sql, idemDelta: t.idemDelta, unchanged: t.unchanged };
      assert.equal(t.r.statusCode, 404);
      assert.equal(t.r.json().code, 'RESERVATION_UNKNOWN');
      assert.deepEqual(Object.keys(t.r.json()).sort(), ['code', 'message', 'requestId']);
      assert.equal(t.idemDelta, 0);
      assert.ok(t.unchanged);
    });
  });
}
