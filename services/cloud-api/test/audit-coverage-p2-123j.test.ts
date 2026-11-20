/**
 * P2-123j / P2-120f AU-1/AU-2: additive audit_event coverage.
 * Exact keys, no forbidden payload keys, same transaction as the state change,
 * no audit for refusals or already_committed, invitation per-row CAS.
 * Drivers: sql.js + PGlite; RG_TEST_TCP_PG=1 adds throwaway TCP pg (races on pg).
 * Synthetic only. No route/role/GET /audit-events visibility change.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { DbClient } from '../src/db/client.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { SEED_SCHOOL_DATE } from '../src/db/seed.js';
import { sha256 } from '../src/util/hash.js';
import { authHeaders } from './helpers/authHeaders.js';
import { TEST_DRIVERS, openTestDb } from './helpers/testDrivers.js';
import { expireOpenInvitations } from '../src/services/guardianService.js';
const FORBIDDEN = new Set<string>([
  'claimToken', 'acceptToken', 'opaqueToken', 'tokenHash', 'token_hash', 'accept_token_hash',
  'delegateName', 'delegate_name', 'delegateContact', 'delegate_contact',
  'guardianUserId', 'guardian_user_id', 'note', 'permissions', 'plate', 'custodyDetail',
]);
const G = IDS.userOakGuardianAvery;
const RCC = IDS.userOakRcc;
const OAK = IDS.schoolOak;
const J = IDS.studentJordan;

function parseState(v: unknown): Record<string, unknown> | null {
  if (v == null) return null;
  if (typeof v === 'object') return v as Record<string, unknown>;
  return JSON.parse(String(v)) as Record<string, unknown>;
}

function assertNoSecrets(row: { reason: unknown; before_state: unknown; after_state: unknown }, label: string) {
  const blobs = [row.reason, row.before_state, row.after_state].map((x) =>
    x == null ? '' : typeof x === 'string' ? x : JSON.stringify(x),
  );
  const keys = [parseState(row.before_state), parseState(row.after_state)]
    .filter((o): o is Record<string, unknown> => o != null)
    .flatMap((o) => Object.keys(o));
  for (const k of keys) {
    assert.equal(FORBIDDEN.has(k), false, `${label} forbidden key ${k}`);
  }
  for (const k of FORBIDDEN) {
    for (const b of blobs) {
      assert.equal(b.includes(k), false, `${label} payload mentions forbidden ${k}: ${b}`);
    }
  }
}

for (const driver of TEST_DRIVERS) {
  describe(`P2-123j AU-1/AU-2 audit coverage (${driver})`, { concurrency: 1 }, () => {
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

    const count = async (sql: string, params: unknown[] = []) =>
      Number((await db.get<{ c: number }>(sql, params as never[]))?.c ?? 0);
    const audits = (action: string, entityId: string) =>
      db.all<{
        action: string;
        actor_id: string;
        reason: unknown;
        state_version: number;
        outcome: string;
        before_state: unknown;
        after_state: unknown;
        entity_type: string;
        entity_id: string;
      }>(
        `SELECT action, actor_id, reason, state_version, outcome, before_state, after_state, entity_type, entity_id
         FROM audit_event
         WHERE action = ? AND entity_id = ?
         ORDER BY recorded_at, action`,
        [action, entityId],
      );

    function headers(actor: string, key = randomUUID()) {
      return authHeaders(actor, OAK, key);
    }
    function post(url: string, actor: string, body: object, key = randomUUID()) {
      return app.inject({ method: 'POST', url, headers: headers(actor, key), payload: body });
    }
    function get(url: string, actor: string) {
      return app.inject({ method: 'GET', url, headers: authHeaders(actor, OAK) });
    }

    async function createDelegation(windowEndMs = 3_600_000, key = randomUUID()) {
      const now = Date.now();
      const r = await post(
        '/v1/delegations',
        G,
        {
          studentId: J,
          schoolDate: SEED_SCHOOL_DATE,
          windowStart: new Date(now - 60_000).toISOString(),
          windowEnd: new Date(now + windowEndMs).toISOString(),
          delegateName: 'P2123j Delegate',
          delegateContact: '+15555550123',
          consentAcknowledged: true,
        },
        key,
      );
      assert.equal(r.statusCode, 201, r.body);
      return r;
    }

    async function seedOverdueDelegation() {
      const id = randomUUID();
      const now = Date.now();
      await db.run(
        `INSERT INTO delegation
          (id, tenant_id, school_id, student_id, delegate_name, delegate_contact,
           school_date, window_start, window_end, creator_user_id,
           authorization_revision, state, version)
         VALUES (?, ?, ?, ?, 'P2123j', 'x', ?, ?, ?, ?, 1, 'active', 1)`,
        [
          id,
          IDS.tenant,
          OAK,
          J,
          SEED_SCHOOL_DATE,
          new Date(now - 7_200_000).toISOString(),
          new Date(now - 60_000).toISOString(),
          G,
        ],
      );
      return id;
    }

    async function bindVisit(delegationId: string, sessionId: string) {
      // Close any other active session on this date first (one active session per school+date).
      await db.run(
        `UPDATE dismissal_session SET status = 'closed'
         WHERE school_id = ? AND school_date = ? AND status IN ('active','reopened') AND id <> ?`,
        [OAK, SEED_SCHOOL_DATE, sessionId],
      );
      const visit = randomUUID();
      await db.run(
        `INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, state, version)
         VALUES (?, ?, ?, ?, 'L1', 'queued', 1)`,
        [visit, IDS.tenant, OAK, sessionId],
      );
      await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [visit, J]);
      await db.run(
        `INSERT INTO visit_party (id, tenant_id, school_id, visit_id, student_id, guardian_user_id, delegation_id, actor_id, actor_role, source)
         VALUES (?, ?, ?, ?, ?, NULL, ?, ?, 'rcc_operator', 'delegation')`,
        [randomUUID(), IDS.tenant, OAK, visit, J, delegationId, RCC],
      );
      const dis = await db.get<{ id: string }>(
        `SELECT id FROM student_dismissal WHERE session_id = ? AND student_id = ?`,
        [sessionId, J],
      );
      if (dis) {
        await db.run(`UPDATE student_dismissal SET visit_id = ?, state = 'ready_for_pickup' WHERE id = ?`, [
          visit,
          dis.id,
        ]);
      } else {
        await db.run(
          `INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version)
           VALUES (?, ?, ?, ?, ?, ?, 'ready_for_pickup', 1)`,
          [randomUUID(), IDS.tenant, OAK, sessionId, J, visit],
        );
      }
      return visit;
    }

    it('create writes one delegation.created with the contracted keys; replay writes none', async () => {
      const key = randomUUID();
      const created = await createDelegation(3_600_000, key);
      const id = String(created.json().delegationId ?? created.json().id);
      const rows = await audits('delegation.created', id);
      assert.equal(rows.length, 1, JSON.stringify(rows));
      const row = rows[0]!;
      assert.equal(row.outcome, 'success');
      assert.equal(row.actor_id, G);
      assert.equal(row.entity_type, 'delegation');
      assert.equal(Number(row.state_version), 1);
      assert.equal(row.reason, null);
      assert.equal(parseState(row.before_state), null);
      const after = parseState(row.after_state);
      assert.ok(after);
      assert.deepEqual(Object.keys(after!).sort(), [
        'actorRole',
        'authorizationRevision',
        'schoolDate',
        'state',
        'studentId',
        'version',
        'windowEnd',
        'windowStart',
      ]);
      assert.equal(after!.state, 'active');
      assert.equal(after!.version, 1);
      assert.equal(after!.authorizationRevision, 1);
      assert.equal(after!.studentId, J);
      assert.equal(after!.schoolDate, SEED_SCHOOL_DATE);
      assert.equal(after!.actorRole, 'guardian');
      assertNoSecrets(row, 'delegation.created');

      const replay = await post(
        '/v1/delegations',
        G,
        {
          studentId: J,
          schoolDate: SEED_SCHOOL_DATE,
          windowStart: created.json().windowStart ?? new Date(Date.now() - 60_000).toISOString(),
          windowEnd: created.json().windowEnd,
          delegateName: 'P2123j Delegate',
          delegateContact: '+15555550123',
          consentAcknowledged: true,
        },
        key,
      );
      assert.equal(replay.statusCode, 201, replay.body);
      assert.equal((await audits('delegation.created', id)).length, 1, 'replay wrote a second created row');
    });

    it('refused create writes no audit row', async () => {
      const before = await count(`SELECT COUNT(*) AS c FROM audit_event`);
      const r = await post('/v1/delegations', G, {
        studentId: J,
        schoolDate: SEED_SCHOOL_DATE,
        windowStart: new Date().toISOString(),
        windowEnd: new Date(Date.now() + 3_600_000).toISOString(),
        delegateName: 'P2123j Delegate',
        delegateContact: '+15555550123',
        consentAcknowledged: false,
      });
      assert.equal(r.statusCode, 422, r.body);
      assert.equal(await count(`SELECT COUNT(*) AS c FROM audit_event`), before);
    });

    it('confirmed revoke writes one delegation.revoked with the request reason; already_committed and refusals write none', async () => {
      const created = await createDelegation();
      const id = String(created.json().delegationId ?? created.json().id);
      const version = Number(created.json().version);
      const reason = 'parent cancelled p2-123j';
      const rv = await post(`/v1/delegations/${id}/revoke`, G, { expectedVersion: version, reason });
      assert.equal(rv.statusCode, 200, rv.body);
      assert.equal(rv.json().revocationStatus, 'confirmed');
      const rows = await audits('delegation.revoked', id);
      assert.equal(rows.length, 1, JSON.stringify(rows));
      const row = rows[0]!;
      assert.equal(row.actor_id, G);
      assert.equal(row.reason, reason);
      assert.equal(Number(row.state_version), version + 1);
      const before = parseState(row.before_state);
      const after = parseState(row.after_state);
      assert.deepEqual(before, { state: 'active', version, authorizationRevision: 1 });
      assert.deepEqual(after, {
        state: 'revoked',
        version: version + 1,
        authorizationRevision: 2,
        actorRole: 'guardian',
      });
      assertNoSecrets(row, 'delegation.revoked');

      const stale = await post(`/v1/delegations/${id}/revoke`, G, { expectedVersion: version, reason: 'again' });
      assert.ok(stale.statusCode >= 400, stale.body);
      assert.equal((await audits('delegation.revoked', id)).length, 1, 'refusal wrote a second revoke row');
    });

    it('lazyExpire: first read writes one delegation.expired; second write none; refused revoke rolls flip+audit back', async () => {
      const id = await seedOverdueDelegation();
      const n0 = (await audits('delegation.expired', id)).length;
      const g1 = await get(`/v1/delegations/${id}`, G);
      assert.equal(g1.statusCode, 200, g1.body);
      assert.equal(g1.json().state, 'expired');
      const first = await audits('delegation.expired', id);
      assert.equal(first.length, n0 + 1, JSON.stringify(first));
      const row = first[first.length - 1]!;
      assert.equal(row.actor_id, 'system-lazy-expire');
      assert.equal(row.reason, 'window_end_passed');
      const before = parseState(row.before_state);
      const after = parseState(row.after_state);
      assert.deepEqual(Object.keys(before ?? {}).sort(), ['state', 'version']);
      assert.deepEqual(Object.keys(after ?? {}).sort(), ['detectedAt', 'state', 'version', 'windowEnd']);
      assert.equal(after!.state, 'expired');
      assertNoSecrets(row, 'delegation.expired');

      const g2 = await get(`/v1/delegations/${id}`, G);
      assert.equal(g2.statusCode, 200, g2.body);
      assert.equal((await audits('delegation.expired', id)).length, n0 + 1);

      const overdue = await seedOverdueDelegation();
      const nBefore = (await audits('delegation.expired', overdue)).length;
      const refused = await post(`/v1/delegations/${overdue}/revoke`, G, {
        expectedVersion: 1,
        reason: 'too late but should roll back the flip',
      });
      assert.equal(refused.statusCode, 409, refused.body);
      const still = await db.get<{ state: string; version: number }>(`SELECT state, version FROM delegation WHERE id=?`, [
        overdue,
      ]);
      assert.equal(String(still?.state), 'active', 'flip should have rolled back with the 409');
      assert.equal(Number(still?.version), 1);
      assert.equal((await audits('delegation.expired', overdue)).length, nBefore);
      assert.equal((await audits('delegation.revoked', overdue)).length, 0);
    });

    it('10 concurrent first-touch readers write exactly one delegation.expired', async () => {
      const id = await seedOverdueDelegation();
      const rs = await Promise.all(Array.from({ length: 10 }, () => get(`/v1/delegations/${id}`, G)));
      for (const r of rs) assert.equal(r.statusCode, 200, r.body);
      assert.equal((await audits('delegation.expired', id)).length, 1);
      const g = await db.get<{ state: string }>(`SELECT state FROM delegation WHERE id=?`, [id]);
      assert.equal(String(g?.state), 'expired');
    });

    it('delegation-route reserve and commit write one release audit each; replay and refusal write none', async () => {
      const sessionId = IDS.sessionOakEnhanced;
      await db.run(`DELETE FROM release_reservation WHERE student_id = ?`, [J]);
      const created = await createDelegation();
      const delId = String(created.json().delegationId ?? created.json().id);
      const visit = await bindVisit(delId, sessionId);
      const nRes0 = await count(`SELECT COUNT(*) AS c FROM audit_event WHERE action = 'release.reserve'`);
      const stale = await post(`/v1/delegations/${delId}/reserve-release`, RCC, {
        studentId: J,
        sessionId,
        visitId: visit,
        authorizationRevision: 99,
        edgeEpoch: 1,
      });
      assert.equal(stale.statusCode, 409, stale.body);
      assert.equal(stale.json().code, 'STALE_AUTHORIZATION');
      assert.equal(await count(`SELECT COUNT(*) AS c FROM audit_event WHERE action = 'release.reserve'`), nRes0);

      const key = randomUUID();
      const reserved = await post(
        `/v1/delegations/${delId}/reserve-release`,
        RCC,
        { studentId: J, sessionId, visitId: visit, authorizationRevision: 1, edgeEpoch: 1 },
        key,
      );
      assert.equal(reserved.statusCode, 200, reserved.body);
      const rid = String(reserved.json().reservationId);
      const reserveRows = await audits('release.reserve', rid);
      assert.equal(reserveRows.length, 1, JSON.stringify(reserveRows));
      const after = parseState(reserveRows[0]!.after_state);
      assert.equal(after!.route, 'delegation');
      assert.equal(after!.delegationId, delId);
      assert.equal(after!.partyType, 'delegate');
      assert.equal(after!.studentId, J);
      assert.equal(after!.visitId, visit);
      assertNoSecrets(reserveRows[0]!, 'release.reserve');

      const replay = await post(
        `/v1/delegations/${delId}/reserve-release`,
        RCC,
        { studentId: J, sessionId, visitId: visit, authorizationRevision: 1, edgeEpoch: 1 },
        key,
      );
      assert.equal(replay.statusCode, 200, replay.body);
      assert.equal((await audits('release.reserve', rid)).length, 1, 'reserve replay wrote a second row');

      const committed = await post(`/v1/delegations/${delId}/commit-consumption`, RCC, { reservationId: rid });
      assert.equal(committed.statusCode, 200, committed.body);
      const commitRows = await audits('release.commit', rid);
      assert.equal(commitRows.length, 1, JSON.stringify(commitRows));
      const cAfter = parseState(commitRows[0]!.after_state);
      assert.equal(cAfter!.route, 'delegation');
      assert.equal(cAfter!.delegationId, delId);
      assert.equal(cAfter!.releaseCommitId, committed.json().releaseCommitId);
      assert.equal(cAfter!.delegationVersion, 2);
      assertNoSecrets(commitRows[0]!, 'release.commit');

      const tooLate = await post(`/v1/delegations/${delId}/revoke`, G, {
        expectedVersion: 2,
        reason: 'after commit',
      });
      assert.equal(tooLate.statusCode, 200, tooLate.body);
      assert.equal(tooLate.json().revocationStatus, 'already_committed');
      assert.equal(tooLate.json().staffAlertRecommended, true);
      assert.equal((await audits('delegation.revoked', delId)).length, 0, 'already_committed wrote a revoke audit');
    });

    it('invitation sweep writes one guardian_invitation.expired per overdue row and none on a second sweep; concurrent CAS writes one', async () => {
      const permsCol = db.driver === 'sqljs' ? 'permissions_json' : 'permissions';
      const permVal = (p: string[]) => (db.driver === 'sqljs' ? JSON.stringify(p) : p);
      async function invite(expiresAt: string) {
        const guardian = randomUUID();
        await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2123j inv', ?)`, [
          guardian,
          `${guardian.slice(-12)}@synthetic.invalid`,
        ]);
        await db.run(
          `INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`,
          [randomUUID(), IDS.tenant, OAK, guardian, JSON.stringify(['guardian'])],
        );
        const id = randomUUID();
        await db.run(
          `INSERT INTO guardian_invitation
            (id, tenant_id, school_id, family_id, guardian_user_id, student_id, issued_by_user_id, state, ${permsCol}, note, accept_token_hash, expires_at)
           VALUES (?, ?, ?, NULL, ?, ?, ?, 'pending_school_approval', ?, 'secret-note-do-not-audit', ?, ?)`,
          [
            id,
            IDS.tenant,
            OAK,
            guardian,
            IDS.studentAlice,
            IDS.userOakAdmin,
            permVal(['view_today']),
            sha256(`tok_${randomBytes(12).toString('hex')}`),
            expiresAt,
          ],
        );
        return id;
      }
      const overdueA = await invite(new Date(Date.now() - 3_600_000).toISOString());
      const overdueB = await invite(new Date(Date.now() - 1_800_000).toISOString());
      const future = await invite(new Date(Date.now() + 86_400_000).toISOString());
      await expireOpenInvitations(db, OAK);
      const a1 = await audits('guardian_invitation.expired', overdueA);
      const b1 = await audits('guardian_invitation.expired', overdueB);
      const f1 = await audits('guardian_invitation.expired', future);
      assert.equal(a1.length, 1, JSON.stringify(a1));
      assert.equal(b1.length, 1, JSON.stringify(b1));
      assert.equal(f1.length, 0);
      assert.equal(a1[0]!.actor_id, 'system-lazy-expire');
      assert.equal(a1[0]!.reason, 'expires_at_passed');
      const after = parseState(a1[0]!.after_state);
      assert.deepEqual(Object.keys(after ?? {}).sort(), ['detectedAt', 'expiresAt', 'state', 'version']);
      assertNoSecrets(a1[0]!, 'guardian_invitation.expired');
      const noteLeak = JSON.stringify(a1[0]);
      assert.equal(noteLeak.includes('secret-note-do-not-audit'), false, noteLeak);

      await expireOpenInvitations(db, OAK);
      assert.equal((await audits('guardian_invitation.expired', overdueA)).length, 1);
      assert.equal((await audits('guardian_invitation.expired', overdueB)).length, 1);

      const raced = await invite(new Date(Date.now() - 60_000).toISOString());
      await Promise.all([expireOpenInvitations(db, OAK), expireOpenInvitations(db, OAK)]);
      assert.equal((await audits('guardian_invitation.expired', raced)).length, 1);
      const inv = await db.get<{ state: string; version: number }>(
        `SELECT state, version FROM guardian_invitation WHERE id=?`,
        [raced],
      );
      assert.equal(String(inv?.state), 'expired');
      assert.equal(Number(inv?.version), 2);
    });

    it('concurrent expire vs accept/approve: exactly one expiry audit, never a successful accept/approve after expiry', async () => {
      const permsCol = db.driver === 'sqljs' ? 'permissions_json' : 'permissions';
      const permVal = (p: string[]) => (db.driver === 'sqljs' ? JSON.stringify(p) : p);
      const rounds = driver === 'pg' ? 12 : 4;
      for (const path of ['accept', 'approve'] as const) {
        for (let i = 0; i < rounds; i++) {
          const guardian = randomUUID();
          await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2123j race', ?)`, [
            guardian,
            `${guardian.slice(-12)}@synthetic.invalid`,
          ]);
          await db.run(
            `INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`,
            [randomUUID(), IDS.tenant, OAK, guardian, JSON.stringify(['guardian'])],
          );
          const id = randomUUID();
          const token = `inv_${randomBytes(16).toString('hex')}`;
          await db.run(
            `INSERT INTO guardian_invitation
              (id, tenant_id, school_id, family_id, guardian_user_id, student_id, issued_by_user_id, state, ${permsCol}, note, accept_token_hash, expires_at, accepted_at)
             VALUES (?, ?, ?, NULL, ?, ?, ?, 'pending_school_approval', ?, 'race-note', ?, ?, ?)`,
            [
              id,
              IDS.tenant,
              OAK,
              guardian,
              IDS.studentAlice,
              IDS.userOakAdmin,
              permVal(['view_today']),
              sha256(token),
              new Date(Date.now() - 60_000).toISOString(),
              path === 'approve' ? '2026-01-01T00:00:00.000Z' : null,
            ],
          );
          const decide =
            path === 'accept'
              ? app.inject({
                  method: 'POST',
                  url: '/v1/invitations/accept',
                  headers: authHeaders(guardian, OAK, randomUUID()),
                  payload: { token },
                })
              : app.inject({
                  method: 'POST',
                  url: `/v1/invitations/${id}/approve`,
                  headers: authHeaders(IDS.userOakAdmin, OAK, randomUUID()),
                  payload: { expectedVersion: 1 },
                });
          const [http, _] = await Promise.all([decide, expireOpenInvitations(db, OAK)]);
          assert.ok(http.statusCode < 500, `${path}#${i} 5xx ${http.statusCode} ${http.body}`);
          assert.notEqual(http.statusCode, 200, `${path}#${i} succeeded after/with expiry: ${http.statusCode} ${http.body}`);
          assert.equal(http.statusCode, 409, `${path}#${i} ${http.statusCode} ${http.body}`);
          assert.equal(http.json().code, 'INVITATION_EXPIRED', `${path}#${i} ${http.body}`);
          assert.equal((await audits('guardian_invitation.expired', id)).length, 1, `${path}#${i} expiry audit count`);
          const row = await db.get<{ state: string; version: number; decided_at: unknown }>(
            `SELECT state, version, decided_at FROM guardian_invitation WHERE id=?`,
            [id],
          );
          assert.equal(String(row?.state), 'expired');
          assert.equal(Number(row?.version), 2);
          assert.equal(row?.decided_at == null, true, `${path}#${i} decided_at set on expiry`);
        }
      }
    });

    it('concurrent revoke vs commit: exactly one winning event (revoked or commit), never both audits', async () => {
      const sessionId = IDS.sessionOakEnhanced;
      const rounds = driver === 'pg' ? 20 : 6;
      const tally: Record<string, number> = {};
      for (let i = 0; i < rounds; i++) {
        await db.run(`DELETE FROM release_reservation WHERE student_id = ?`, [J]);
        const created = await createDelegation();
        const delId = String(created.json().delegationId ?? created.json().id);
        const version = Number(created.json().version);
        const visit = await bindVisit(delId, sessionId);
        const reserved = await post(`/v1/delegations/${delId}/reserve-release`, RCC, {
          studentId: J,
          sessionId,
          visitId: visit,
          authorizationRevision: 1,
          edgeEpoch: 1,
        });
        assert.equal(reserved.statusCode, 200, reserved.body);
        const rid = String(reserved.json().reservationId);
        const [rv, cm] = await Promise.all([
          post(`/v1/delegations/${delId}/revoke`, G, { expectedVersion: version, reason: `race-${i}` }),
          post(`/v1/delegations/${delId}/commit-consumption`, RCC, { reservationId: rid }),
        ]);
        assert.ok(rv.statusCode < 500, `revoke 5xx ${rv.statusCode} ${rv.body}`);
        assert.ok(cm.statusCode < 500, `commit 5xx ${cm.statusCode} ${cm.body}`);
        const revokedAudits = (await audits('delegation.revoked', delId)).length;
        const commitAudits = (await audits('release.commit', rid)).length;
        const grant = await db.get<{ state: string }>(`SELECT state FROM delegation WHERE id=?`, [delId]);
        const state = String(grant?.state);
        const status = String(rv.json()?.revocationStatus ?? rv.statusCode);
        const key = `revoke=${rv.statusCode}/${status} commit=${cm.statusCode} state=${state} revokedAudits=${revokedAudits} commitAudits=${commitAudits}`;
        tally[key] = (tally[key] ?? 0) + 1;
        // Exactly one of the two state changes landed; each writes at most one event.
        assert.equal(revokedAudits <= 1, true, `duplicate revoke audit: ${key}`);
        assert.equal(commitAudits <= 1, true, `duplicate commit audit: ${key}`);
        if (state === 'revoked') {
          assert.equal(rv.statusCode, 200);
          assert.equal(status, 'confirmed');
          assert.equal(revokedAudits, 1, `revoked grant missing audit: ${key}`);
          assert.equal(commitAudits, 0, `commit audit on revoked grant: ${key}`);
          assert.ok(cm.statusCode >= 400, `commit 200 on revoked grant: ${key}`);
        } else if (state === 'consumed') {
          assert.equal(commitAudits, 1, `consumed grant missing commit audit: ${key}`);
          assert.equal(revokedAudits, 0, `revoke audit on consumed grant: ${key}`);
          if (rv.statusCode === 200) {
            assert.equal(status, 'already_committed', `false confirmed 200: ${key}`);
            assert.equal(rv.json().staffAlertRecommended, true);
          }
        } else {
          assert.fail(`unexpected grant state ${key}`);
        }
      }
      console.log(`revoke-vs-commit tally (${driver}):`, JSON.stringify(tally));
    });
  });
}
