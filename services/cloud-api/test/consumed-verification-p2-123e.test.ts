/** P2-123e: consumed-grant verification requires a live commit (ruling b). */
import { before, after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { DbClient } from '../src/db/client.js';
import { buildApp } from '../src/app.js';
import { IDS } from '../src/db/ids.js';
import { SEED_SCHOOL_DATE } from '../src/db/seed.js';
import { authHeaders } from './helpers/authHeaders.js';
import { TEST_DRIVERS, openTestDb } from './helpers/testDrivers.js';

for (const driver of TEST_DRIVERS) describe(`P2-123e consumed-grant verification (${driver})`, { concurrency: 1 }, () => {
  let db: DbClient, app: FastifyInstance;
  before(async () => {
    db = await openTestDb(driver);
    assert.equal(db.driver, driver);
    app = await buildApp(db);
    await app.ready();
  });
  after(async () => {
    await app.close();
    await db.close();
  });

  const J = IDS.studentJordan;
  const S = IDS.sessionOakEnhanced;
  const post = (url: string, payload: object, key = randomUUID(), actor = IDS.userOakVerifier) =>
    app.inject({ method: 'POST', url, headers: authHeaders(actor, IDS.schoolOak, key), payload });

  async function count(sql: string, args: unknown[] = []) {
    return Number((await db.get<{ c: number }>(sql, args as never))?.c);
  }
  async function snapshot() {
    return JSON.stringify({
      verifications: await db.all(`SELECT * FROM driver_verification ORDER BY id`),
      audit: await db.all(`SELECT * FROM audit_event ORDER BY id`),
      idem: await db.all(`SELECT * FROM idempotency_record ORDER BY actor_id,route,target,key`),
      reservations: await db.all(`SELECT id, delegation_id, guardian_user_id, release_commit_id, invalidated_at FROM release_reservation ORDER BY id`),
      party: await db.all(`SELECT * FROM visit_party ORDER BY id`),
      dismissals: await db.all(`SELECT id, state, version, release_commit_id FROM student_dismissal ORDER BY id`),
    });
  }

  async function fixture(kind: 'guardian' | 'delegate' = 'delegate') {
    await db.run(`DELETE FROM release_reservation WHERE student_id = ?`, [J]);
    await db.run(`DELETE FROM student_dismissal WHERE student_id = ?`, [J]);
    const visit = randomUUID(), dis = randomUUID(), g = randomUUID();
    await db.run(`INSERT INTO app_user(id,display_name,email) VALUES (?,'P2-123e guardian',?)`, [g, `${g}@synthetic.invalid`]);
    const col = driver === 'sqljs' ? 'permissions_json' : 'permissions';
    await db.run(
      `INSERT INTO guardian_student_relationship(id,tenant_id,school_id,guardian_user_id,student_id,source,${col},effective_from) VALUES (?,?,?,?,?,'school_roster',?,'2026-01-01T00:00:00.000Z')`,
      [randomUUID(), IDS.tenant, IDS.schoolOak, g, J, driver === 'sqljs' ? JSON.stringify(['view_today', 'create_delegation']) : ['view_today', 'create_delegation']],
    );
    await db.run(`INSERT INTO vehicle_visit(id,tenant_id,school_id,session_id,lane_id,state,version) VALUES (?,?,?,?,'L1','queued',1)`, [visit, IDS.tenant, IDS.schoolOak, S]);
    await db.run(`INSERT INTO visit_student(visit_id,student_id) VALUES (?,?)`, [visit, J]);
    await db.run(
      `INSERT INTO student_dismissal(id,tenant_id,school_id,session_id,student_id,visit_id,state,version) VALUES (?,?,?,?,?,?,'ready_for_pickup',1)`,
      [dis, IDS.tenant, IDS.schoolOak, S, J, visit],
    );
    let person = g, delegation: string | null = null;
    if (kind === 'guardian') {
      const r = await post(`/v1/visits/${visit}/guardian-arrival`, { studentId: J, guardianUserId: g });
      assert.equal(r.statusCode, 200, r.body);
    } else {
      delegation = randomUUID();
      person = delegation;
      const token = `opaque-${randomUUID()}`, now = Date.now();
      await db.run(
        `INSERT INTO delegation(id,tenant_id,school_id,student_id,delegate_name,delegate_contact,school_date,window_start,window_end,creator_user_id,authorization_revision,state,version) VALUES (?,?,?,?,'Synthetic actual delegate','synthetic.invalid',?,?,?,?,1,'active',1)`,
        [delegation, IDS.tenant, IDS.schoolOak, J, SEED_SCHOOL_DATE, new Date(now - 3600000).toISOString(), new Date(now + 3600000).toISOString(), IDS.userOakGuardianAvery],
      );
      await db.run(`INSERT INTO qr_presentation(id,delegation_id,nonce_hash,expires_at,key_version) VALUES (?,?,?,'2099-01-01T00:00:00.000Z',1)`, [randomUUID(), delegation, createHash('sha256').update(token).digest('hex')]);
      const r = await post('/v1/qr-presentations/validate', { opaqueToken: token, visitId: visit });
      assert.equal(r.statusCode, 200, r.body);
      assert.equal(r.json().valid, true, r.body);
    }
    return { visit, dis, g, person, delegation };
  }
  type F = Awaited<ReturnType<typeof fixture>>;

  const body = (person: string) => ({ driverPersonId: person, approvedMethod: 'staff_visual_id_check', authorizationRevision: 1, expectedVersion: 1 });
  const verify = (v: F, person = v.person, key = randomUUID()) => post(`/v1/visits/${v.visit}/driver-verifications`, body(person), key);
  async function commit(v: F) {
    const r = await post(`/v1/visits/${v.visit}/students/${J}/reserve-release`, { sessionId: S, edgeEpoch: 1 }, randomUUID(), IDS.userOakRcc);
    assert.equal(r.statusCode, 200, r.body);
    const c = await post(`/v1/release-reservations/${r.json().reservationId}/commit-consumption`, {}, randomUUID(), IDS.userOakRcc);
    assert.equal(c.statusCode, 200, c.body);
    return c.json().releaseCommitId as string;
  }
  async function authorize(v: F, verificationId: string) {
    const r = await post(`/v1/dismissals/${v.dis}/handoff`, { expectedVersion: 1, visitId: v.visit, verificationId }, randomUUID(), IDS.userOakRcc);
    assert.equal(r.statusCode, 200, r.body);
    const row = await db.get<{ state: string; version: number }>(`SELECT state, version FROM student_dismissal WHERE id = ?`, [v.dis]);
    assert.equal(row?.state, 'release_authorized');
    return Number(row!.version);
  }
  const rtc = (v: F, expectedVersion: number) =>
    post(`/v1/dismissals/${v.dis}/return-to-class`, { expectedVersion, reason: 'Synthetic return to classroom', responsibleStaffId: IDS.userOakTeacher }, randomUUID(), IDS.userOakRcc);
  async function committedAuthorized(v: F) {
    await commit(v);
    const recorded = await verify(v);
    assert.equal(recorded.statusCode, 201, recorded.body);
    const version = await authorize(v, recorded.json().verificationId);
    return { verificationId: recorded.json().verificationId as string, version };
  }
  function parseAfterState(raw: unknown): { invalidatedVerificationIds?: string[] } {
    if (raw == null) return {};
    if (typeof raw === 'string') return JSON.parse(raw);
    if (typeof raw === 'object') return raw as { invalidatedVerificationIds?: string[] };
    return {};
  }
  async function invalidatedIds(dismissalId: string): Promise<string[]> {
    const row = await db.get<{ after_state: unknown }>(
      `SELECT after_state FROM audit_event WHERE action = 'dismissal_return_to_class' AND entity_id = ? ORDER BY recorded_at DESC`,
      [dismissalId],
    );
    const ids = parseAfterState(row?.after_state).invalidatedVerificationIds ?? [];
    return ids.map(String);
  }

  it('delegate commit then verify is accepted (201)', async () => {
    const v = await fixture('delegate');
    await commit(v);
    const r = await verify(v);
    assert.equal(r.statusCode, 201, r.body);
    assert.equal(r.json().driverPersonId, v.delegation);
  });

  it('return-to-class then verify is 403 AUTHORIZATION_INVALID with zero writes', async () => {
    const v = await fixture('delegate');
    await committedAuthorized(v);
    const returned = await rtc(v, 2);
    assert.equal(returned.statusCode, 200, returned.body);
    const grant = await db.get<{ state: string }>(`SELECT state FROM delegation WHERE id = ?`, [v.delegation]);
    assert.equal(grant?.state, 'consumed');
    const before = await snapshot();
    const r = await verify(v);
    assert.equal(r.statusCode, 403, r.body);
    assert.equal(r.json().code, 'AUTHORIZATION_INVALID');
    assert.equal(await snapshot(), before);
  });

  it('return-to-class then O2 takeover: delegation-id claim is 422 DRIVER_PERSON_MISMATCH', async () => {
    const v = await fixture('delegate');
    const delegationId = v.delegation!;
    await committedAuthorized(v);
    assert.equal((await rtc(v, 2)).statusCode, 200);
    const t = await post(`/v1/visits/${v.visit}/guardian-takeover`, { studentId: J, guardianUserId: v.g });
    assert.equal(t.statusCode, 200, t.body);
    const before = await snapshot();
    const r = await verify(v, delegationId);
    assert.equal(r.statusCode, 422, r.body);
    assert.equal(r.json().code, 'DRIVER_PERSON_MISMATCH');
    assert.equal(await snapshot(), before);
  });

  it('guardian return-to-class then same-party re-authorization verify is 201', async () => {
    const v = await fixture('guardian');
    await committedAuthorized(v);
    assert.equal((await rtc(v, 2)).statusCode, 200);
    const r = await verify(v);
    assert.equal(r.statusCode, 201, r.body);
    assert.equal(r.json().driverPersonId, v.g);
  });

  it('revoked grant verification remains 403 AUTHORIZATION_INVALID with zero writes', async () => {
    const v = await fixture('delegate');
    const revoked = await post(`/v1/delegations/${v.delegation}/revoke`, { expectedVersion: 1, reason: 'Synthetic revoke' }, randomUUID(), IDS.userOakGuardianAvery);
    assert.equal(revoked.statusCode, 200, revoked.body);
    const before = await snapshot();
    const r = await verify(v);
    assert.equal(r.statusCode, 403, r.body);
    assert.equal(r.json().code, 'AUTHORIZATION_INVALID');
    assert.equal(await snapshot(), before);
  });

  it('expired grant verification remains 403 AUTHORIZATION_INVALID with zero writes', async () => {
    const v = await fixture('delegate');
    await db.run(`UPDATE delegation SET state = 'expired' WHERE id = ?`, [v.delegation]);
    const before = await snapshot();
    const r = await verify(v);
    assert.equal(r.statusCode, 403, r.body);
    assert.equal(r.json().code, 'AUTHORIZATION_INVALID');
    assert.equal(await snapshot(), before);
  });

  it('real pg race: return-to-class versus verify has only legal outcomes', async () => {
    const rounds = driver === 'pg' ? 12 : 4;
    const outcomes: Array<{ round: number; verify: number; rtc: number; listed?: boolean }> = [];
    for (let i = 0; i < rounds; i++) {
      const v = await fixture('delegate');
      const first = await committedAuthorized(v);
      const beforeCount = await count(`SELECT COUNT(*) AS c FROM driver_verification WHERE visit_id = ?`, [v.visit]);
      assert.equal(beforeCount, 1);
      const [verifyRes, rtcRes] = await Promise.all([verify(v), rtc(v, first.version)]);
      assert.equal(rtcRes.statusCode, 200, rtcRes.body);
      assert.ok([201, 403].includes(verifyRes.statusCode), verifyRes.body);
      const listed = await invalidatedIds(v.dis);
      const rows = await db.all<{ id: string; person_ref: string; recorded_at: unknown }>(
        `SELECT id, person_ref, recorded_at FROM driver_verification WHERE visit_id = ?`,
        [v.visit],
      );
      const party = await db.get<{ recorded_at: unknown }>(`SELECT recorded_at FROM visit_party WHERE visit_id = ? AND student_id = ?`, [v.visit, J]);
      const partyAt = new Date(String(party!.recorded_at)).getTime();
      if (verifyRes.statusCode === 201) {
        const id = String(verifyRes.json().verificationId);
        assert.ok(listed.includes(id), `verified-before-RTC must be listed: ${listed}`);
        assert.ok(listed.includes(first.verificationId));
      } else {
        assert.equal(verifyRes.json().code, 'AUTHORIZATION_INVALID');
        assert.equal(await count(`SELECT COUNT(*) AS c FROM driver_verification WHERE visit_id = ?`, [v.visit]), 1);
        assert.deepEqual(listed, [first.verificationId]);
      }
      for (const row of rows) {
        if (String(row.person_ref) !== v.delegation) continue;
        const at = new Date(String(row.recorded_at)).getTime();
        if (at >= partyAt) {
          assert.ok(listed.includes(String(row.id)), 'post-RTC-usable consumed-grant verification is forbidden unless listed as pre-RTC');
        }
      }
      outcomes.push({ round: i, verify: verifyRes.statusCode, rtc: rtcRes.statusCode, listed: verifyRes.statusCode === 201 });
    }
    console.log(`P2-123e race outcomes (${driver}): ${JSON.stringify(outcomes)}`);
    assert.equal(outcomes.length, rounds);
  });
});
