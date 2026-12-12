/**
 * P2-123k-b AU-3: eight success audit events, same transaction, changes === 1,
 * server canonical ids, no refusal/replay audits, no forbidden payload keys.
 * Drivers: sql.js + PGlite; RG_TEST_TCP_PG=1 adds throwaway TCP pg (races on pg).
 * Synthetic only. No route/role/contract/migration edits.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { DbClient } from '../src/db/client.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { authHeaders } from './helpers/authHeaders.js';
import { TEST_DRIVERS, openTestDb } from './helpers/testDrivers.js';
import { reuseOrInsertDismissal, terminalizeSessionDismissals } from './helpers/startProvisionedRows.js';

const FORBIDDEN = new Set<string>([
  'claimToken', 'acceptToken', 'opaqueToken', 'tokenHash', 'token_hash', 'accept_token_hash',
  'delegateName', 'delegate_name', 'delegateContact', 'delegate_contact',
  'guardianUserId', 'guardian_user_id', 'note', 'permissions', 'plate', 'custodyDetail',
  'email', 'phone', 'address', 'nonceHash', 'nonce_hash', 'qrPayload', 'claimId', 'claim_id',
  'acceptTokenHash', 'delegateDisplayName',
]);

const ADMIN = IDS.userOakAdmin;
const RCC = IDS.userOakRcc;
const OAK = IDS.schoolOak;
const J = IDS.studentJordan;
const A = IDS.studentAlice;

function schoolDateOffset(days: number): string {
  return new Date(Date.UTC(2028, 6, 1 + days)).toISOString().slice(0, 10);
}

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
  for (const k of keys) assert.equal(FORBIDDEN.has(k), false, `${label} forbidden key ${k}`);
  for (const k of FORBIDDEN) {
    for (const b of blobs) assert.equal(b.includes(k), false, `${label} payload mentions forbidden ${k}: ${b}`);
  }
}

function assertKeys(obj: Record<string, unknown> | null, keys: string[], label: string) {
  assert.ok(obj, `${label} missing`);
  assert.deepEqual(Object.keys(obj!).sort(), [...keys].sort(), `${label} keys ${JSON.stringify(obj)}`);
}

type AuditRow = {
  action: string;
  actor_id: string;
  reason: unknown;
  state_version: number;
  outcome: string;
  before_state: unknown;
  after_state: unknown;
  entity_type: string;
  entity_id: string;
  session_id: string | null;
};

for (const driver of TEST_DRIVERS) {
  describe(`P2-123k-b AU-3 audit coverage (${driver})`, { concurrency: 1 }, () => {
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

    const nextDate = () => schoolDateOffset(++dateN);
    const count = async (sql: string, params: unknown[] = []) =>
      Number((await db.get<{ c: number }>(sql, params as never[]))?.c ?? 0);
    const audits = (action: string, entityId?: string) =>
      db.all<AuditRow>(
        `SELECT action, actor_id, reason, state_version, outcome, before_state, after_state, entity_type, entity_id, session_id
         FROM audit_event WHERE action = ?${entityId ? ' AND entity_id = ?' : ''} ORDER BY recorded_at, id`,
        entityId ? [action, entityId] : [action],
      );
    const post = (url: string, actor: string, body: object, key = randomUUID()) =>
      app.inject({ method: 'POST', url, headers: authHeaders(actor, OAK, key), payload: body });

    function rolesVal(roles: string[]) {
      return db.driver === 'sqljs' ? JSON.stringify(roles) : roles;
    }
    function rolesCol() {
      return db.driver === 'sqljs' ? 'roles_json' : 'roles';
    }
    function permCol() {
      return db.driver === 'sqljs' ? 'permissions_json' : 'permissions';
    }
    function permVal(p: string[]) {
      return db.driver === 'sqljs' ? JSON.stringify(p) : p;
    }

    async function newGuardian() {
      const id = randomUUID();
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'P2-123k-b guardian', ?)`, [
        id,
        `${id}@synthetic.invalid`,
      ]);
      await db.run(
        `INSERT INTO membership (id, tenant_id, school_id, user_id, ${rolesCol()}, version) VALUES (?, ?, ?, ?, ?, 1)`,
        [randomUUID(), IDS.tenant, OAK, id, rolesVal(['guardian'])],
      );
      return id;
    }

    async function draftSession(mode: 'STANDARD' | 'ENHANCED_SECURITY' = 'STANDARD') {
      const r = await post('/v1/sessions', ADMIN, { schoolId: OAK, schoolDate: nextDate(), mode, policyRevision: 1 });
      assert.equal(r.statusCode, 201, r.body);
      return r.json() as { sessionId: string; version: number; schoolDate: string; mode: string; status: string; policyRevision: number };
    }

    async function standardReady(studentId = J) {
      await db.run(`DELETE FROM release_reservation WHERE student_id = ?`, [studentId]);
      await db.run(`DELETE FROM student_dismissal WHERE student_id = ? AND session_id IN (SELECT id FROM dismissal_session WHERE school_id = ?)`, [
        studentId,
        OAK,
      ]);
      const sess = await draftSession('STANDARD');
      const start = await post(`/v1/sessions/${sess.sessionId}/start`, ADMIN, { expectedVersion: sess.version });
      assert.equal(start.statusCode, 200, start.body);
      const g = await newGuardian();
      await db.run(
        `INSERT INTO guardian_student_relationship (id, tenant_id, school_id, guardian_user_id, student_id, source, ${permCol()}, effective_from)
         VALUES (?, ?, ?, ?, ?, 'school_roster', ?, '2026-01-01T00:00:00.000Z')`,
        [randomUUID(), IDS.tenant, OAK, g, studentId, permVal(['view_today', 'create_delegation'])],
      );
      const visit = randomUUID();
      await db.run(
        `INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, state, version) VALUES (?, ?, ?, ?, 'L1', 'queued', 1)`,
        [visit, IDS.tenant, OAK, sess.sessionId],
      );
      await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [visit, studentId]);
      const dis = await reuseOrInsertDismissal(db, {
        sessionId: sess.sessionId, studentId, state: 'ready_for_pickup', visitId: visit,
      });
      const arrival = await post(`/v1/visits/${visit}/guardian-arrival`, IDS.userOakVerifier, {
        studentId,
        guardianUserId: g,
      });
      assert.equal(arrival.statusCode, 200, arrival.body);
      return { sess, visit, dis, g, studentId };
    }

    it('session.started: success writes one event with catalog keys, real actor, session_id; create_session is not duplicated', async () => {
      const sess = await draftSession();
      const beforeCreate = await audits('create_session', sess.sessionId);
      assert.equal(beforeCreate.length, 1, 'session create already audits create_session');
      const beforeStart = (await audits('session.started', sess.sessionId)).length;
      const r = await post(`/v1/sessions/${sess.sessionId}/start`, ADMIN, { expectedVersion: sess.version });
      assert.equal(r.statusCode, 200, r.body);
      const rows = await audits('session.started', sess.sessionId);
      assert.equal(rows.length, beforeStart + 1);
      const row = rows[rows.length - 1]!;
      assert.equal(row.outcome, 'success');
      assert.equal(row.entity_type, 'dismissal_session');
      assert.equal(String(row.entity_id), sess.sessionId);
      assert.equal(String(row.actor_id), ADMIN);
      assert.equal(String(row.reason), 'session_started');
      assert.equal(Number(row.state_version), Number(r.json().version));
      assert.equal(String(row.session_id), sess.sessionId);
      const before = parseState(row.before_state);
      const after = parseState(row.after_state);
      assertKeys(before, ['status', 'version'], 'session.started before');
      assertKeys(after, ['status', 'version', 'schoolDate', 'mode', 'policyRevision', 'actorRole', 'rosterRowsProvisioned'], 'session.started after');
      assert.equal(typeof after!.rosterRowsProvisioned, 'number');
      assert.equal(after!.rosterRowsProvisioned, 4);
      assert.equal(before!.status, 'draft');
      assert.equal(after!.status, 'active');
      assert.equal(after!.schoolDate, sess.schoolDate);
      assert.equal(after!.mode, 'STANDARD');
      assert.equal(Number(after!.policyRevision), 1);
      assert.equal(typeof after!.actorRole, 'string');
      assert.ok(String(after!.actorRole).length > 0);
      assertNoSecrets(row, 'session.started');
      assert.equal((await audits('create_session', sess.sessionId)).length, 1);
    });

    it('session.started: refusals and replay write no event; losing start keeps draft', async () => {
      const sess = await draftSession();
      const n0 = (await audits('session.started', sess.sessionId)).length;
      const stale = await post(`/v1/sessions/${sess.sessionId}/start`, ADMIN, { expectedVersion: 99 });
      assert.equal(stale.statusCode, 409, stale.body);
      assert.equal((await audits('session.started', sess.sessionId)).length, n0);
      const key = randomUUID();
      const ok = await post(`/v1/sessions/${sess.sessionId}/start`, ADMIN, { expectedVersion: sess.version }, key);
      assert.equal(ok.statusCode, 200, ok.body);
      assert.equal((await audits('session.started', sess.sessionId)).length, n0 + 1);
      const replay = await post(`/v1/sessions/${sess.sessionId}/start`, ADMIN, { expectedVersion: sess.version }, key);
      assert.ok(replay.statusCode === 200 || replay.statusCode === 409, replay.body);
      assert.equal((await audits('session.started', sess.sessionId)).length, n0 + 1);
      const again = await post(`/v1/sessions/${sess.sessionId}/start`, ADMIN, { expectedVersion: Number(ok.json().version) });
      assert.equal(again.statusCode, 409, again.body);
      assert.equal((await audits('session.started', sess.sessionId)).length, n0 + 1);
    });

    it('session.started: injected audit failure rolls back the start', async () => {
      const sess = await draftSession();
      const orig = db.run.bind(db);
      (db as { run: DbClient['run'] }).run = (async (sql: string, params?: unknown[]) => {
        if (/INSERT\s+INTO\s+audit_event/i.test(sql) && Array.isArray(params) && params.includes('session.started')) {
          throw new Error('injected audit failure');
        }
        return orig(sql, params as never);
      }) as DbClient['run'];
      try {
        const r = await post(`/v1/sessions/${sess.sessionId}/start`, ADMIN, { expectedVersion: sess.version });
        assert.ok(r.statusCode >= 500, r.body);
        const row = await db.get<{ status: string; version: number }>(`SELECT status, version FROM dismissal_session WHERE id = ?`, [sess.sessionId]);
        assert.equal(String(row?.status), 'draft');
        assert.equal(Number(row?.version), Number(sess.version));
        assert.equal((await audits('session.started', sess.sessionId)).length, 0);
      } finally {
        (db as { run: DbClient['run'] }).run = orig;
      }
    });

    it('session.started race: concurrent starts leave exactly one event and one active session', async () => {
      const rounds = driver === 'pg' ? 12 : 4;
      const outcomes: Record<string, number> = {};
      for (let i = 0; i < rounds; i++) {
        const sess = await draftSession();
        const [a, b] = await Promise.all([
          post(`/v1/sessions/${sess.sessionId}/start`, ADMIN, { expectedVersion: 1 }),
          post(`/v1/sessions/${sess.sessionId}/start`, ADMIN, { expectedVersion: 1 }),
        ]);
        const codes = [a.statusCode, b.statusCode].sort().join('/');
        outcomes[codes] = (outcomes[codes] ?? 0) + 1;
        const rows = await audits('session.started', sess.sessionId);
        const cur = await db.get<{ status: string; version: number }>(`SELECT status, version FROM dismissal_session WHERE id = ?`, [sess.sessionId]);
        assert.equal(rows.length, 1, `round ${i} audits=${rows.length} codes=${codes}`);
        assert.equal(String(cur?.status), 'active');
        assert.equal([a.statusCode, b.statusCode].filter((c) => c === 200).length, 1, codes);
        assert.equal([a.statusCode, b.statusCode].filter((c) => c === 409).length, 1, codes);
      }
      assert.ok(Object.keys(outcomes).length > 0);
    });

    it('dismissal.release_authorized + physical_handoff_confirmed: Standard path, catalog keys, stored releaseCommitId, no refusal audit', async () => {
      const v = await standardReady();
      const nAuth0 = (await audits('dismissal.release_authorized', v.dis)).length;
      const nConf0 = (await audits('dismissal.physical_handoff_confirmed', v.dis)).length;
      const badVisit = await post(`/v1/dismissals/${v.dis}/handoff`, RCC, { expectedVersion: 1, visitId: randomUUID() });
      assert.ok(badVisit.statusCode >= 400, badVisit.body);
      assert.equal((await audits('dismissal.release_authorized', v.dis)).length, nAuth0);
      const h = await post(`/v1/dismissals/${v.dis}/handoff`, RCC, { expectedVersion: 1, visitId: v.visit });
      assert.equal(h.statusCode, 200, h.body);
      const authRows = await audits('dismissal.release_authorized', v.dis);
      assert.equal(authRows.length, nAuth0 + 1);
      const auth = authRows[authRows.length - 1]!;
      assert.equal(auth.outcome, 'success');
      assert.equal(auth.entity_type, 'student_dismissal');
      assert.equal(String(auth.actor_id), RCC);
      assert.equal(String(auth.reason), 'handoff_authorized');
      assert.equal(String(auth.session_id), v.sess.sessionId);
      const ab = parseState(auth.before_state);
      const aa = parseState(auth.after_state);
      assertKeys(ab, ['state', 'version'], 'release_authorized before');
      assertKeys(aa, ['state', 'version', 'studentId', 'visitId', 'releaseCommitId', 'mode', 'actorRole'], 'release_authorized after');
      assert.equal(ab!.state, 'ready_for_pickup');
      assert.equal(aa!.state, 'release_authorized');
      assert.equal(String(aa!.studentId), v.studentId);
      assert.equal(String(aa!.visitId), v.visit);
      assert.equal(String(aa!.releaseCommitId), String(h.json().releaseCommitId));
      assert.equal(aa!.mode, 'STANDARD');
      assertNoSecrets(auth, 'release_authorized');

      const mismatch = await post(`/v1/dismissals/${v.dis}/confirm-physical-handoff`, RCC, {
        expectedVersion: 2,
        releaseCommitId: randomUUID(),
      });
      assert.equal(mismatch.statusCode, 409, mismatch.body);
      assert.equal((await audits('dismissal.physical_handoff_confirmed', v.dis)).length, nConf0);
      const c = await post(`/v1/dismissals/${v.dis}/confirm-physical-handoff`, RCC, {
        expectedVersion: 2,
        releaseCommitId: h.json().releaseCommitId,
      });
      assert.equal(c.statusCode, 200, c.body);
      const confRows = await audits('dismissal.physical_handoff_confirmed', v.dis);
      assert.equal(confRows.length, nConf0 + 1);
      const conf = confRows[confRows.length - 1]!;
      assert.equal(String(conf.actor_id), RCC);
      assert.equal(String(conf.reason), 'physical_handoff_confirmed');
      assert.equal(String(conf.session_id), v.sess.sessionId);
      const cb = parseState(conf.before_state);
      const ca = parseState(conf.after_state);
      assertKeys(cb, ['state', 'version'], 'confirm before');
      assertKeys(ca, ['state', 'version', 'studentId', 'visitId', 'releaseCommitId', 'mode', 'actorRole'], 'confirm after');
      assert.equal(cb!.state, 'release_authorized');
      assert.equal(ca!.state, 'handed_over');
      assert.equal(String(ca!.studentId), v.studentId);
      assert.equal(String(ca!.visitId), v.visit);
      assert.equal(String(ca!.releaseCommitId), String(h.json().releaseCommitId));
      assertNoSecrets(conf, 'confirm');
    });

    it('dismissal.release_authorized: audit ids come from the stored row, not a client alias', async () => {
      const v = await standardReady();
      const h = await post(`/v1/dismissals/${v.dis}/handoff`, RCC, { expectedVersion: 1, visitId: v.visit.toUpperCase() });
      // Either the request is refused (case-sensitive association) or it succeeds with canonical ids.
      if (h.statusCode !== 200) {
        assert.ok(h.statusCode >= 400, h.body);
        assert.equal((await audits('dismissal.release_authorized', v.dis)).length, 0);
        const ok = await post(`/v1/dismissals/${v.dis}/handoff`, RCC, { expectedVersion: 1, visitId: v.visit });
        assert.equal(ok.statusCode, 200, ok.body);
      }
      const row = (await audits('dismissal.release_authorized', v.dis)).at(-1)!;
      const after = parseState(row.after_state)!;
      const stored = await db.get<{ student_id: string; visit_id: string; release_commit_id: string }>(
        `SELECT student_id, visit_id, release_commit_id FROM student_dismissal WHERE id = ?`,
        [v.dis],
      );
      assert.equal(String(after.studentId), String(stored?.student_id));
      assert.equal(String(after.visitId), String(stored?.visit_id));
      assert.equal(String(after.releaseCommitId), String(stored?.release_commit_id));
      assert.equal(String(after.visitId), v.visit);
    });

    it('double confirm and confirm-vs-hold races: exactly one winning confirm event', async () => {
      const rounds = driver === 'pg' ? 8 : 3;
      for (let i = 0; i < rounds; i++) {
        const v = await standardReady();
        const h = await post(`/v1/dismissals/${v.dis}/handoff`, RCC, { expectedVersion: 1, visitId: v.visit });
        assert.equal(h.statusCode, 200, h.body);
        const body = { expectedVersion: 2, releaseCommitId: h.json().releaseCommitId };
        const [a, b] = await Promise.all([
          post(`/v1/dismissals/${v.dis}/confirm-physical-handoff`, RCC, body),
          post(`/v1/dismissals/${v.dis}/confirm-physical-handoff`, RCC, body),
        ]);
        const wins = [a, b].filter((r) => r.statusCode === 200);
        const losses = [a, b].filter((r) => r.statusCode >= 400);
        assert.equal(wins.length, 1, `${a.statusCode}/${b.statusCode} ${a.body} ${b.body}`);
        assert.equal(losses.length, 1);
        assert.equal((await audits('dismissal.physical_handoff_confirmed', v.dis)).length, 1);
      }
      for (let i = 0; i < (driver === 'pg' ? 8 : 3); i++) {
        const v = await standardReady();
        const h = await post(`/v1/dismissals/${v.dis}/handoff`, RCC, { expectedVersion: 1, visitId: v.visit });
        assert.equal(h.statusCode, 200, h.body);
        const [c, hold] = await Promise.all([
          post(`/v1/dismissals/${v.dis}/confirm-physical-handoff`, RCC, {
            expectedVersion: 2,
            releaseCommitId: h.json().releaseCommitId,
          }),
          post(`/v1/dismissals/${v.dis}/hold`, RCC, { expectedVersion: 2, reason: 'wait' }),
        ]);
        const confN = (await audits('dismissal.physical_handoff_confirmed', v.dis)).length;
        const st = await db.get<{ state: string }>(`SELECT state FROM student_dismissal WHERE id = ?`, [v.dis]);
        if (String(st?.state) === 'handed_over') {
          assert.equal(c.statusCode, 200, c.body);
          assert.equal(confN, 1);
          assert.ok(hold.statusCode >= 400, hold.body);
        } else {
          assert.equal(hold.statusCode, 200, hold.body);
          assert.equal(confN, 0);
          assert.ok(c.statusCode >= 400, c.body);
        }
      }
    });

    async function openInvitation(studentId = A) {
      const g = await newGuardian();
      const create = await post('/v1/invitations', ADMIN, {
        guardianUserId: g,
        studentId,
        permissions: ['view_today'],
        note: 'do-not-audit',
      });
      assert.equal(create.statusCode, 201, create.body);
      return { g, studentId, invitationId: String(create.json().invitationId), token: String(create.json().acceptToken), version: Number(create.json().version), expiresAt: create.json().expiresAt };
    }

    it('guardian_invitation.created / accepted / approved / denied: catalog keys, real actors, no secrets, refusals silent', async () => {
      const first = await openInvitation();
      const created = (await audits('guardian_invitation.created', first.invitationId)).at(-1)!;
      assert.ok(created, 'created audit missing');
      assert.equal(String(created.actor_id), ADMIN);
      assert.equal(String(created.reason), 'invitation_created');
      assert.equal(created.entity_type, 'guardian_invitation');
      assert.equal(created.session_id, null);
      assert.equal(parseState(created.before_state), null);
      const ca = parseState(created.after_state)!;
      assertKeys(ca, ['state', 'version', 'expiresAt', 'actorRole'], 'created after');
      assert.equal(typeof ca.expiresAt, 'string');
      assertNoSecrets(created, 'created');

      const nAcc0 = (await audits('guardian_invitation.accepted', first.invitationId)).length;
      const badTok = await post('/v1/invitations/accept', first.g, { token: 'x'.repeat(40) });
      assert.ok(badTok.statusCode >= 400, badTok.body);
      assert.equal((await audits('guardian_invitation.accepted', first.invitationId)).length, nAcc0);
      const acc = await post('/v1/invitations/accept', first.g, { token: first.token });
      assert.equal(acc.statusCode, 200, acc.body);
      const accepted = (await audits('guardian_invitation.accepted', first.invitationId)).at(-1)!;
      assert.equal(String(accepted.actor_id), first.g);
      assert.equal(String(accepted.reason), 'invitation_accepted');
      const ab = parseState(accepted.before_state)!;
      const aa = parseState(accepted.after_state)!;
      assertKeys(ab, ['state', 'version', 'accepted'], 'accepted before');
      assertKeys(aa, ['state', 'version', 'accepted', 'actorRole'], 'accepted after');
      assert.equal(ab.accepted, false);
      assert.equal(aa.accepted, true);
      assert.equal(aa.state, 'pending_school_approval');
      assertNoSecrets(accepted, 'accepted');
      const replayAcc = await post('/v1/invitations/accept', first.g, { token: first.token });
      assert.equal(replayAcc.statusCode, 409, replayAcc.body);
      assert.equal((await audits('guardian_invitation.accepted', first.invitationId)).length, nAcc0 + 1);

      const nAppr0 = (await audits('guardian_invitation.approved', first.invitationId)).length;
      const unauth = await post(`/v1/invitations/${first.invitationId}/approve`, ADMIN, { expectedVersion: 99 });
      assert.equal(unauth.statusCode, 409, unauth.body);
      assert.equal((await audits('guardian_invitation.approved', first.invitationId)).length, nAppr0);
      const appr = await post(`/v1/invitations/${first.invitationId}/approve`, ADMIN, {
        expectedVersion: Number(acc.json().version),
      });
      assert.equal(appr.statusCode, 200, appr.body);
      const approved = (await audits('guardian_invitation.approved', first.invitationId)).at(-1)!;
      assert.equal(String(approved.actor_id), ADMIN);
      assert.equal(String(approved.reason), 'invitation_approved');
      const pb = parseState(approved.before_state)!;
      const pa = parseState(approved.after_state)!;
      assertKeys(pb, ['state', 'version'], 'approved before');
      assertKeys(pa, ['state', 'version', 'relationshipId', 'relationshipCreated', 'actorRole'], 'approved after');
      assert.equal(pa.state, 'active');
      assert.equal(pa.relationshipCreated, true);
      const rel = await db.get<{ id: string }>(
        `SELECT id FROM guardian_student_relationship WHERE school_id = ? AND guardian_user_id = ? AND student_id = ?`,
        [OAK, first.g, first.studentId],
      );
      assert.equal(String(pa.relationshipId), String(rel?.id));
      assertNoSecrets(approved, 'approved');

      const denyInv = await openInvitation();
      const nDen0 = (await audits('guardian_invitation.denied', denyInv.invitationId)).length;
      const denied = await post(`/v1/invitations/${denyInv.invitationId}/deny`, ADMIN, {
        expectedVersion: denyInv.version,
        reason: 'client-reason-must-not-be-copied',
      });
      assert.equal(denied.statusCode, 200, denied.body);
      const drow = (await audits('guardian_invitation.denied', denyInv.invitationId)).at(-1)!;
      assert.equal((await audits('guardian_invitation.denied', denyInv.invitationId)).length, nDen0 + 1);
      assert.equal(String(drow.actor_id), ADMIN);
      assert.equal(String(drow.reason), 'invitation_denied');
      const da = parseState(drow.after_state)!;
      assertKeys(parseState(drow.before_state), ['state', 'version'], 'denied before');
      assertKeys(da, ['state', 'version', 'actorRole'], 'denied after');
      assert.equal(da.state, 'denied');
      assertNoSecrets(drow, 'denied');
      assert.equal(String(drow.reason).includes('client-reason'), false);
    });

    it('guardian_invitation.approved: existing relationship branch sets relationshipCreated false with canonical id', async () => {
      const g = await newGuardian();
      await db.run(
        `INSERT INTO guardian_student_relationship (id, tenant_id, school_id, guardian_user_id, student_id, source, ${permCol()}, effective_from)
         VALUES (?, ?, ?, ?, ?, 'school_roster', ?, '2026-01-01T00:00:00.000Z')`,
        [randomUUID(), IDS.tenant, OAK, g, A, permVal(['view_today'])],
      );
      // createInvitation refuses RELATIONSHIP_EXISTS. Insert an invitation row directly in an accepted open state.
      const invId = randomUUID();
      const now = new Date().toISOString();
      await db.run(
        `INSERT INTO guardian_invitation (id, tenant_id, school_id, family_id, guardian_user_id, student_id, issued_by_user_id, state, version, ${permCol()}, note, accept_token_hash, expires_at, accepted_at)
         VALUES (?, ?, ?, NULL, ?, ?, ?, 'pending_school_approval', 1, ?, NULL, ?, ?, ?)`,
        [invId, IDS.tenant, OAK, g, A, ADMIN, permVal(['view_today']), `hash-${invId}`, new Date(Date.now() + 86_400_000).toISOString(), now],
      );
      const existing = await db.get<{ id: string }>(
        `SELECT id FROM guardian_student_relationship WHERE school_id = ? AND guardian_user_id = ? AND student_id = ?`,
        [OAK, g, A],
      );
      const appr = await post(`/v1/invitations/${invId}/approve`, ADMIN, { expectedVersion: 1 });
      assert.equal(appr.statusCode, 200, appr.body);
      const row = (await audits('guardian_invitation.approved', invId)).at(-1)!;
      const after = parseState(row.after_state)!;
      assert.equal(after.relationshipCreated, false);
      assert.equal(String(after.relationshipId), String(existing?.id));
    });

    it('accept vs deny and approve vs deny races: exactly one winning invitation decision event', async () => {
      const rounds = driver === 'pg' ? 12 : 4;
      for (let i = 0; i < rounds; i++) {
        const inv = await openInvitation();
        const [acc, den] = await Promise.all([
          post('/v1/invitations/accept', inv.g, { token: inv.token }),
          post(`/v1/invitations/${inv.invitationId}/deny`, ADMIN, { expectedVersion: inv.version }),
        ]);
        const accN = (await audits('guardian_invitation.accepted', inv.invitationId)).length;
        const denN = (await audits('guardian_invitation.denied', inv.invitationId)).length;
        const st = await db.get<{ state: string; accepted_at: unknown }>(
          `SELECT state, accepted_at FROM guardian_invitation WHERE id = ?`,
          [inv.invitationId],
        );
        if (String(st?.state) === 'denied') {
          assert.equal(den.statusCode, 200, den.body);
          assert.equal(denN, 1);
          assert.equal(accN, 0);
          assert.ok(acc.statusCode >= 400, acc.body);
        } else {
          assert.equal(acc.statusCode, 200, acc.body);
          assert.equal(accN, 1);
          assert.equal(denN, 0);
          assert.ok(den.statusCode >= 400, den.body);
          assert.ok(st?.accepted_at);
        }
      }
      for (let i = 0; i < rounds; i++) {
        const inv = await openInvitation();
        const acc = await post('/v1/invitations/accept', inv.g, { token: inv.token });
        assert.equal(acc.statusCode, 200, acc.body);
        const ver = Number(acc.json().version);
        const [appr, den] = await Promise.all([
          post(`/v1/invitations/${inv.invitationId}/approve`, ADMIN, { expectedVersion: ver }),
          post(`/v1/invitations/${inv.invitationId}/deny`, ADMIN, { expectedVersion: ver }),
        ]);
        const apprN = (await audits('guardian_invitation.approved', inv.invitationId)).length;
        const denN = (await audits('guardian_invitation.denied', inv.invitationId)).length;
        const st = await db.get<{ state: string }>(`SELECT state FROM guardian_invitation WHERE id = ?`, [inv.invitationId]);
        if (String(st?.state) === 'active') {
          assert.equal(appr.statusCode, 200, appr.body);
          assert.equal(apprN, 1);
          assert.equal(denN, 0);
          assert.ok(den.statusCode >= 400, den.body);
        } else {
          assert.equal(String(st?.state), 'denied');
          assert.equal(den.statusCode, 200, den.body);
          assert.equal(denN, 1);
          assert.equal(apprN, 0);
          assert.ok(appr.statusCode >= 400, appr.body);
        }
      }
    });

    it('guardian_invitation.created / updated on import commit: real importing actor, no CSV/note/permissions leakage', async () => {
      const ext = `syn-oak-k${randomUUID().slice(0, 8)}`;
      const gext = `g-k${randomUUID().slice(0, 8)}`;
      const email = `${gext}@synthetic.invalid`;
      const csv1 = [
        'student_external_id,student_display_name,classroom_id,guardian_external_id,guardian_display_name,guardian_email,guardian_phone_e164,permissions',
        `${ext},Kilo Synthetic,room-101,${gext},Kilo Guardian,${email},+15555550999,view_today`,
      ].join('\n');
      const create1 = await post('/v1/imports', ADMIN, { csv: csv1, filename: 'kilo-1.csv' });
      assert.equal(create1.statusCode, 201, create1.body);
      const commit1 = await post(`/v1/imports/${create1.json().importId}/commit`, ADMIN, {});
      assert.equal(commit1.statusCode, 200, commit1.body);
      const createdRows = await db.all<AuditRow>(
        `SELECT action, actor_id, reason, state_version, outcome, before_state, after_state, entity_type, entity_id, session_id
         FROM audit_event WHERE action = 'guardian_invitation.created' AND actor_id = ? AND recorded_at >= ?`,
        [ADMIN, new Date(Date.now() - 60_000).toISOString()],
      );
      // Find the invitation for this new guardian email
      const g = await db.get<{ id: string }>(`SELECT id FROM app_user WHERE email = ?`, [email]);
      assert.ok(g, 'imported guardian');
      const inv = await db.get<{ id: string }>(
        `SELECT id FROM guardian_invitation WHERE guardian_user_id = ? AND school_id = ? ORDER BY created_at DESC`,
        [g!.id, OAK],
      );
      assert.ok(inv, 'imported invitation');
      const crow = (await audits('guardian_invitation.created', String(inv!.id))).at(-1);
      assert.ok(crow, 'import create audit');
      assert.equal(String(crow!.actor_id), ADMIN);
      assert.equal(String(crow!.reason), 'invitation_created');
      assert.equal(crow!.session_id, null);
      assertNoSecrets(crow!, 'import created');

      const csv2 = [
        'student_external_id,student_display_name,classroom_id,guardian_external_id,guardian_display_name,guardian_email,guardian_phone_e164,permissions',
        `${ext},Kilo Synthetic,room-101,${gext},Kilo Guardian,${email},+15555550999,view_today|request_plan_change`,
      ].join('\n');
      const create2 = await post('/v1/imports', ADMIN, { csv: csv2, filename: 'kilo-2.csv' });
      assert.equal(create2.statusCode, 201, create2.body);
      const commit2 = await post(`/v1/imports/${create2.json().importId}/commit`, ADMIN, {});
      assert.equal(commit2.statusCode, 200, commit2.body);
      const urows = await audits('guardian_invitation.updated', String(inv!.id));
      assert.equal(urows.length, 1, `expected one updated audit, got ${urows.length}`);
      const u = urows[0]!;
      assert.equal(String(u.actor_id), ADMIN);
      assert.equal(String(u.reason), 'invitation_updated');
      assert.equal(u.session_id, null);
      assertKeys(parseState(u.before_state), ['state', 'version'], 'updated before');
      assertKeys(parseState(u.after_state), ['state', 'version', 'actorRole'], 'updated after');
      assertNoSecrets(u, 'import updated');
      const blob = JSON.stringify(u);
      assert.equal(blob.includes('kilo-2.csv'), false);
      assert.equal(blob.includes('request_plan_change'), false);
    });
  });
}
