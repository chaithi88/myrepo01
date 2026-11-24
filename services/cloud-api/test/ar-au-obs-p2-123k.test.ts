/**
 * P2-123k-a: AR-1/2/3 (C1, C5), INV-AR-TERMINAL (C3), C8 no-audit-on-refusal,
 * C11 canonical audit ids, C13 invitation sweep ORDER BY id, OBS-10 lock key.
 * authorizationRevision stays OPTIONAL (C9 held for Chandra).
 * Drivers: sql.js + PGlite; RG_TEST_TCP_PG=1 adds throwaway TCP pg (races on pg).
 * Synthetic only. No contract, route, role, migration, or QA edits.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import type { DbClient } from '../src/db/client.js';
import { buildApp } from '../src/app.js';
import { IDS } from '../src/db/ids.js';
import { SEED_SCHOOL_DATE } from '../src/db/seed.js';
import { authHeaders } from './helpers/authHeaders.js';
import { TEST_DRIVERS, openTestDb } from './helpers/testDrivers.js';
import { expireOpenInvitations } from '../src/services/guardianService.js';

const MSG = 'authorizationRevision must be an integer from 1 to 2147483647';
const FORBIDDEN = new Set([
  'claimToken', 'acceptToken', 'opaqueToken', 'tokenHash', 'token_hash', 'accept_token_hash',
  'delegateName', 'delegate_name', 'delegateContact', 'delegate_contact',
  'guardianUserId', 'guardian_user_id', 'note', 'permissions', 'plate', 'custodyDetail',
  'email', 'phone', 'address', 'nonceHash', 'nonce_hash', 'qrPayload', 'claimId', 'claim_id',
  'acceptTokenHash', 'delegateDisplayName',
]);
const J = IDS.studentJordan;
const S = IDS.sessionOakEnhanced;
const OAK = IDS.schoolOak;
const SRC = join(dirname(fileURLToPath(import.meta.url)), '../src');
const DATABASE = join(dirname(fileURLToPath(import.meta.url)), '../../../database');

function schoolDateOffset(days: number): string {
  const [y, m, d] = SEED_SCHOOL_DATE.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}


function walkTs(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walkTs(p));
    else if (name.endsWith('.ts')) out.push(p);
  }
  return out;
}

function walkSql(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) {
        if (!/node_modules|dist|\.git/.test(name)) walk(p);
      } else if (/\.sql$/.test(name)) out.push(p);
    }
  };
  walk(dir);
  return out;
}


function parseState(v: unknown): Record<string, unknown> | null {
  if (v == null) return null;
  if (typeof v === 'object') return v as Record<string, unknown>;
  return JSON.parse(String(v)) as Record<string, unknown>;
}

for (const driver of TEST_DRIVERS) {
  describe(`P2-123k-a AR/AU/OBS (${driver})`, { concurrency: 1 }, () => {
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

    const post = (url: string, payload: object | string, key = randomUUID(), actor = IDS.userOakVerifier) =>
      app.inject({
        method: 'POST',
        url,
        headers: {
          ...authHeaders(actor, OAK, key),
          ...(typeof payload === 'string' ? { 'content-type': 'application/json' } : {}),
        },
        payload,
      });

    const count = async (sql: string, params: unknown[] = []) =>
      Number((await db.get<{ c: number }>(sql, params as never[]))?.c ?? 0);

    async function snapshot() {
      return JSON.stringify({
        verifications: await db.all(`SELECT * FROM driver_verification ORDER BY id`),
        audit: await db.all(`SELECT * FROM audit_event ORDER BY id`),
        idem: await db.all(`SELECT * FROM idempotency_record ORDER BY actor_id, route, target, key`),
        reservations: await db.all(`SELECT id, student_id, authorization_revision FROM release_reservation ORDER BY id`),
      });
    }

    async function fixture(kind: 'guardian' | 'delegate' = 'delegate') {
      await db.run(`DELETE FROM release_reservation WHERE student_id = ?`, [J]);
      await db.run(`DELETE FROM student_dismissal WHERE student_id = ?`, [J]);
      const visit = randomUUID(), dis = randomUUID(), g = randomUUID();
      await db.run(`INSERT INTO app_user(id,display_name,email) VALUES (?,'P2-123k guardian',?)`, [g, `${g}@synthetic.invalid`]);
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
        const r = await post(`/v1/visits/${visit}/guardian-arrival`, { studentId: J, guardianUserId: g });
        assert.equal(r.statusCode, 200, r.body);
      } else {
        delegation = randomUUID();
        person = delegation;
        const token = `opaque-${randomUUID()}`, now = Date.now();
        await db.run(
          `INSERT INTO delegation(id,tenant_id,school_id,student_id,delegate_name,delegate_contact,school_date,window_start,window_end,creator_user_id,authorization_revision,state,version) VALUES (?,?,?,?,'Synthetic actual delegate','synthetic.invalid',?,?,?,?,1,'active',1)`,
          [delegation, IDS.tenant, OAK, J, SEED_SCHOOL_DATE, new Date(now - 3600000).toISOString(), new Date(now + 3600000).toISOString(), IDS.userOakGuardianAvery],
        );
        await db.run(`INSERT INTO qr_presentation(id,delegation_id,nonce_hash,expires_at,key_version) VALUES (?,?,?,'2099-01-01T00:00:00.000Z',1)`, [randomUUID(), delegation, createHash('sha256').update(token).digest('hex')]);
        const r = await post('/v1/qr-presentations/validate', { opaqueToken: token, visitId: visit });
        assert.equal(r.statusCode, 200, r.body);
        assert.equal(r.json().valid, true, r.body);
      }
      return { visit, dis, g, person, delegation };
    }

    function verifyPayload(person: string, rev: unknown, extra: Record<string, unknown> = {}) {
      const body: Record<string, unknown> = { driverPersonId: person, approvedMethod: 'staff_visual_id_check', expectedVersion: 1, ...extra };
      if (rev !== undefined && !extra.omitRevision) body.authorizationRevision = rev;
      delete body.omitRevision;
      return body;
    }

    it('C5: present-but-invalid authorizationRevision is 422 VALIDATION (fixed message, no echo), nothing written', async () => {
      const v = await fixture('delegate');
      const before = await snapshot();
      const cases: Array<{ label: string; payload: object | string }> = [
        { label: 'null', payload: verifyPayload(v.person, null) },
        { label: '-5', payload: verifyPayload(v.person, -5) },
        { label: '0', payload: verifyPayload(v.person, 0) },
        { label: '1.5', payload: verifyPayload(v.person, 1.5) },
        { label: '2147483648', payload: verifyPayload(v.person, 2147483648) },
        { label: '2^53', payload: verifyPayload(v.person, 2 ** 53) },
        { label: 'string 7', payload: verifyPayload(v.person, '7') },
        { label: 'empty string', payload: verifyPayload(v.person, '') },
        { label: 'true', payload: verifyPayload(v.person, true) },
        { label: 'array', payload: verifyPayload(v.person, [7]) },
        { label: 'object', payload: verifyPayload(v.person, {}) },
        { label: 'Infinity string', payload: verifyPayload(v.person, 'Infinity') },
      ];
      for (const c of cases) {
        const r = await post(`/v1/visits/${v.visit}/driver-verifications`, c.payload);
        assert.equal(r.statusCode, 422, `${c.label}: ${r.body}`);
        assert.equal(r.json().code, 'VALIDATION', c.label);
        assert.equal(r.json().message, MSG, c.label);
        assert.equal(String(r.body).includes('7') && c.label === 'string 7' ? String(r.json().message) === MSG : true, true);
        assert.equal(String(r.json().message).includes('1.5'), false, c.label);
        assert.equal(String(r.json().message).includes('Infinity'), false, c.label);
      }
      // Raw JSON 1e400 and -0 (JSON.parse → Infinity / 0, must not be coerced into a stored revision)
      const raw400 = JSON.stringify({ driverPersonId: v.person, approvedMethod: 'staff_visual_id_check', expectedVersion: 1 }).replace('}', ',"authorizationRevision":1e400}');
      const r400 = await post(`/v1/visits/${v.visit}/driver-verifications`, raw400);
      assert.equal(r400.statusCode, 422, r400.body);
      assert.equal(r400.json().code, 'VALIDATION');
      assert.equal(r400.json().message, MSG);
      assert.equal(String(r400.body).includes('1e400') || String(r400.json().message).toLowerCase().includes('infinity'), false, r400.body);
      const rawNeg0 = JSON.stringify({ driverPersonId: v.person, approvedMethod: 'staff_visual_id_check', expectedVersion: 1 }).replace('}', ',"authorizationRevision":-0}');
      const rNeg0 = await post(`/v1/visits/${v.visit}/driver-verifications`, rawNeg0);
      assert.equal(rNeg0.statusCode, 422, rNeg0.body);
      assert.equal(rNeg0.json().code, 'VALIDATION');
      assert.equal(rNeg0.json().message, MSG);
      assert.equal(await snapshot(), before);
      assert.equal(await count(`SELECT COUNT(*) AS c FROM driver_verification WHERE visit_id = ?`, [v.visit]), 0);
    });

    it('C5: JSON 1.0 is accepted; omitted derives the grant revision; stored/echoed value is the grant\'s, never the client\'s', async () => {
      const v = await fixture('delegate');
      const omitted = await post(`/v1/visits/${v.visit}/driver-verifications`, verifyPayload(v.person, undefined, { omitRevision: true }));
      assert.equal(omitted.statusCode, 201, omitted.body);
      assert.equal(omitted.json().authorizationRevision, 1);
      const row = await db.get<{ authorization_revision: number; person_ref: string }>(`SELECT authorization_revision, person_ref FROM driver_verification WHERE id = ?`, [omitted.json().verificationId]);
      assert.equal(Number(row?.authorization_revision), 1);
      assert.equal(String(row?.person_ref), v.delegation);

      const v2 = await fixture('delegate');
      const one = await post(`/v1/visits/${v2.visit}/driver-verifications`, verifyPayload(v2.person, 1.0));
      assert.equal(one.statusCode, 201, one.body);
      assert.equal(one.json().authorizationRevision, 1);
    });

    it('C1: sent matching revision is 201 and stores the grant value; sent mismatch is 409 STALE_AUTHORIZATION after binding, nothing written', async () => {
      const v = await fixture('delegate');
      const ok = await post(`/v1/visits/${v.visit}/driver-verifications`, verifyPayload(v.person, 1));
      assert.equal(ok.statusCode, 201, ok.body);
      assert.equal(ok.json().authorizationRevision, 1);
      const stored = await db.get<{ authorization_revision: number }>(`SELECT authorization_revision FROM driver_verification WHERE id = ?`, [ok.json().verificationId]);
      assert.equal(Number(stored?.authorization_revision), 1);

      const v2 = await fixture('delegate');
      const before = await snapshot();
      for (const rev of [99, 2]) {
        const r = await post(`/v1/visits/${v2.visit}/driver-verifications`, verifyPayload(v2.person, rev));
        assert.equal(r.statusCode, 409, `${rev}: ${r.body}`);
        assert.equal(r.json().code, 'STALE_AUTHORIZATION');
        assert.equal(r.json().message, 'Authorization revision mismatch');
        // Do not inspect requestId: it can coincidentally contain digits from the sent value.
        assert.equal(String(r.json().message).includes(String(rev)), false);
        assert.equal(String(r.json().code).includes(String(rev)), false);
      }
      assert.equal(await snapshot(), before);
    });

    it('C1: guardian stores 0 and ignores a sent valid revision; person_ref is the guardian', async () => {
      const v = await fixture('guardian');
      const r = await post(`/v1/visits/${v.visit}/driver-verifications`, verifyPayload(v.person, 7));
      assert.equal(r.statusCode, 201, r.body);
      assert.equal(r.json().authorizationRevision, 0);
      assert.equal(r.json().driverPersonId, v.g);
      const row = await db.get<{ authorization_revision: number; person_ref: string }>(`SELECT authorization_revision, person_ref FROM driver_verification WHERE id = ?`, [r.json().verificationId]);
      assert.equal(Number(row?.authorization_revision), 0);
      assert.equal(String(row?.person_ref), v.g);
    });

    it('C1: 404 / ENHANCED_ONLY / binding 403 precede 422 and 409; revoked grant is 403 not STALE_AUTHORIZATION', async () => {
      const v = await fixture('delegate');
      const missing = await post(`/v1/visits/${randomUUID()}/driver-verifications`, verifyPayload(v.person, 1.5));
      assert.equal(missing.statusCode, 404, missing.body);

      const stdId = randomUUID();
      const stdVisit = randomUUID();
      await db.run(
        `INSERT INTO dismissal_session (id, tenant_id, school_id, school_date, mode, policy_revision, status, version)
         VALUES (?, ?, ?, ?, 'STANDARD', 1, 'active', 1)`,
        [stdId, IDS.tenant, OAK, schoolDateOffset(1)],
      );
      await db.run(`INSERT INTO vehicle_visit(id,tenant_id,school_id,session_id,lane_id,state,version) VALUES (?,?,?,?,'L1','queued',1)`, [stdVisit, IDS.tenant, OAK, stdId]);
      const stdOnly = await post(`/v1/visits/${stdVisit}/driver-verifications`, verifyPayload(v.person, 1.5));
      assert.equal(stdOnly.statusCode, 403, stdOnly.body);
      assert.equal(stdOnly.json().code, 'ENHANCED_ONLY');

      const revoked = await post(`/v1/delegations/${v.delegation}/revoke`, { expectedVersion: 1, reason: 'Synthetic revoke for C1 order' }, randomUUID(), IDS.userOakGuardianAvery);
      assert.equal(revoked.statusCode, 200, revoked.body);
      const before = await snapshot();
      const r = await post(`/v1/visits/${v.visit}/driver-verifications`, verifyPayload(v.person, 99));
      assert.equal(r.statusCode, 403, r.body);
      assert.equal(r.json().code, 'AUTHORIZATION_INVALID');
      assert.equal(await snapshot(), before);

      const v3 = await fixture('delegate');
      const mismatch = await post(`/v1/visits/${v3.visit}/driver-verifications`, verifyPayload(randomUUID(), 99));
      assert.ok(mismatch.statusCode === 422 || mismatch.statusCode === 403, mismatch.body);
      assert.ok(['DRIVER_PERSON_MISMATCH', 'AUTHORIZATION_INVALID'].includes(String(mismatch.json().code)), mismatch.body);
    });

    it('C3 / INV-AR-TERMINAL: every production UPDATE of delegation.authorization_revision also sets a terminal state; revoke is the sole bump', async () => {
      // P2-123l: match Security P2-125s5 static breadth so Backend C3 also kills MA/MB/MC/MF/MG
      // (alias, quoted table, JS concat of authorization+_revision, writers outside a bare "UPDATE delegation SET").
      const files = [...walkTs(SRC), ...walkSql(DATABASE)];
      const writers: string[] = [];
      const bad: string[] = [];
      const other: string[] = [];
      const upd = /\bUPDATE\b([\s\S]{0,120}?)\bSET\b([\s\S]*?)(?=\bWHERE\b|\bRETURNING\b|`|;|\)\s*;|$)/gi;
      const concatRev = /["']authorization["']\s*\+\s*["']_revision["']/;
      const writesRevision = (setClause: string) =>
        /authorization_revision/i.test(setClause) || concatRev.test(setClause);
      for (const file of files) {
        const text = readFileSync(file, 'utf8');
        let m: RegExpExecArray | null;
        const re = new RegExp(upd);
        while ((m = re.exec(text))) {
          const setClause = m[2];
          if (!writesRevision(setClause)) continue;
          const where = `${file}: UPDATE${m[1]}SET${setClause.replace(/\s+/g, ' ').slice(0, 200)}`;
          writers.push(where);
          if (!/\bstate\s*=\s*'revoked'/i.test(setClause)) bad.push(where);
        }
        if (/CREATE\s+(OR\s+REPLACE\s+)?TRIGGER[\s\S]{0,600}authorization_revision|ON\s+CONFLICT[\s\S]{0,200}DO\s+UPDATE[\s\S]{0,300}authorization_revision/i.test(text)) {
          other.push(file);
        }
      }
      assert.equal(bad.length, 0, `INV-AR-TERMINAL: revision UPDATE must set state='revoked' in the same SET: ${bad.join(' | ')}`);
      assert.equal(writers.length, 1, `expected exactly one production revision UPDATE (revoke); found ${writers.length}: ${writers.join(' | ')}`);
      assert.equal(other.length, 0, `INV-AR-TERMINAL: no trigger / upsert may write authorization_revision: ${other.join(' | ')}`);

      const v = await fixture('delegate');
      const beforeRev = Number((await db.get<{ authorization_revision: number }>(`SELECT authorization_revision FROM delegation WHERE id = ?`, [v.delegation]))?.authorization_revision);
      const rv = await post(`/v1/delegations/${v.delegation}/revoke`, { expectedVersion: 1, reason: 'INV-AR-TERMINAL revoke' }, randomUUID(), IDS.userOakGuardianAvery);
      assert.equal(rv.statusCode, 200, rv.body);
      const after = await db.get<{ authorization_revision: number; state: string }>(`SELECT authorization_revision, state FROM delegation WHERE id = ?`, [v.delegation]);
      assert.equal(after?.state, 'revoked');
      assert.equal(Number(after?.authorization_revision), beforeRev + 1);

      const v2 = await fixture('delegate');
      await db.run(`UPDATE delegation SET window_end = ? WHERE id = ?`, [new Date(Date.now() - 1000).toISOString(), v2.delegation]);
      const touch = await post(`/v1/visits/${v2.visit}/driver-verifications`, verifyPayload(v2.person, 1));
      // expiry may 403 the verify; regardless, consume/expiry must not bump revision on a still-recorded grant
      const exp = await db.get<{ authorization_revision: number; state: string }>(`SELECT authorization_revision, state FROM delegation WHERE id = ?`, [v2.delegation]);
      if (exp?.state === 'expired') assert.equal(Number(exp.authorization_revision), 1);
      if (exp?.state === 'active') assert.equal(Number(exp.authorization_revision), 1);
      void touch;
    });

    it('C8: 422/409 verification refusals and already_committed revoke write no audit, no idempotency, no verification row', async () => {
      const v = await fixture('delegate');
      const beforeAudit = await count(`SELECT COUNT(*) AS c FROM audit_event`);
      const beforeIdem = await count(`SELECT COUNT(*) AS c FROM idempotency_record`);
      const bad = await post(`/v1/visits/${v.visit}/driver-verifications`, verifyPayload(v.person, 99));
      assert.equal(bad.statusCode, 409, bad.body);
      assert.equal(await count(`SELECT COUNT(*) AS c FROM driver_verification WHERE visit_id = ?`, [v.visit]), 0);
      assert.equal(await count(`SELECT COUNT(*) AS c FROM audit_event`), beforeAudit);
      assert.equal(await count(`SELECT COUNT(*) AS c FROM idempotency_record`), beforeIdem);

      const v2 = await fixture('delegate');
      const first = await post(`/v1/delegations/${v2.delegation}/revoke`, { expectedVersion: 1, reason: 'first revoke' }, randomUUID(), IDS.userOakGuardianAvery);
      assert.equal(first.statusCode, 200, first.body);
      const revokedAudits = await count(`SELECT COUNT(*) AS c FROM audit_event WHERE action = 'delegation.revoked' AND entity_id = ?`, [v2.delegation]);
      assert.equal(revokedAudits, 1);
      const second = await post(`/v1/delegations/${v2.delegation}/revoke`, { expectedVersion: 1, reason: 'already committed retry' }, randomUUID(), IDS.userOakGuardianAvery);
      assert.ok(second.statusCode === 200 || second.statusCode === 409, second.body);
      if (second.statusCode === 200) {
        assert.equal(second.json().revocationStatus, 'already_committed');
      }
      assert.equal(await count(`SELECT COUNT(*) AS c FROM audit_event WHERE action = 'delegation.revoked' AND entity_id = ?`, [v2.delegation]), 1);
    });

    it('C11: delegation-route release.reserve audit studentId is the grant row value, not a client alias', async () => {
      const v = await fixture('delegate');
      const grantId = await db.get<{ student_id: string }>(`SELECT student_id FROM delegation WHERE id = ?`, [v.delegation]);
      const canonical = String(grantId?.student_id);
      const r = await post(
        `/v1/delegations/${v.delegation}/reserve-release`,
        { studentId: J, sessionId: S, visitId: v.visit, authorizationRevision: 1, edgeEpoch: 1 },
        randomUUID(),
        IDS.userOakRcc,
      );
      assert.equal(r.statusCode, 200, r.body);
      const aud = await db.get<{ after_state: unknown }>(
        `SELECT after_state FROM audit_event WHERE action = 'release.reserve' AND entity_id = ?`,
        [r.json().reservationId],
      );
      const after = parseState(aud?.after_state);
      assert.ok(after, 'reserve audit after_state');
      assert.equal(after!.studentId, canonical);
      for (const k of Object.keys(after!)) assert.equal(FORBIDDEN.has(k), false, `forbidden ${k}`);
      // Source must take the id from the grant row, not body.studentId (C11).
      const proto = readFileSync(join(SRC, 'services/authorizationProtocolService.ts'), 'utf8');
      const idx = proto.indexOf("await auditRelease(db, actor, 'release.reserve', reservationId, body.sessionId");
      assert.ok(idx >= 0, 'delegation-route reserve auditRelease call');
      const snippet = proto.slice(idx, idx + 450);
      assert.match(snippet, /studentId:\s*String\(grant\.student_id\)/);
      assert.equal(/studentId:\s*body\.studentId/.test(snippet), false);
    });

    it('C13: expireOpenInvitations SELECT is ordered by id; two sweeps write one expiry audit and do not deadlock', async () => {
      const src = readFileSync(join(SRC, 'services/guardianService.ts'), 'utf8');
      const start = src.indexOf('export async function expireOpenInvitations');
      const fn = src.slice(start, start + 1800);
      assert.match(fn, /ORDER BY id/);
      const idA = randomUUID(), idB = randomUUID();
      const past = new Date(Date.now() - 60_000).toISOString();
      const permsCol = db.driver === 'sqljs' ? 'permissions_json' : 'permissions';
      const perms = db.driver === 'sqljs' ? JSON.stringify(['view_today']) : ['view_today'];
      const gA = randomUUID(), gB = randomUUID();
      await db.run(`INSERT INTO app_user(id,display_name,email) VALUES (?,'P2-123k inv A',?)`, [gA, `${gA}@synthetic.invalid`]);
      await db.run(`INSERT INTO app_user(id,display_name,email) VALUES (?,'P2-123k inv B',?)`, [gB, `${gB}@synthetic.invalid`]);
      for (const [id, guardian] of [[idB, gB], [idA, gA]] as const) {
        await db.run(
          `INSERT INTO guardian_invitation (id, tenant_id, school_id, family_id, guardian_user_id, student_id, issued_by_user_id, state, version, ${permsCol}, note, accept_token_hash, expires_at)
           VALUES (?, ?, ?, NULL, ?, ?, ?, 'proposed', 1, ?, 'do-not-audit', ?, ?)`,
          [id, IDS.tenant, OAK, guardian, J, IDS.userOakAdmin, perms, `hash-${id}`, past],
        );
      }
      if (driver === 'pg') {
        const rounds = 8;
        for (let i = 0; i < rounds; i++) {
          await Promise.all([expireOpenInvitations(db, OAK), expireOpenInvitations(db, OAK)]);
        }
      } else {
        await expireOpenInvitations(db, OAK);
        await expireOpenInvitations(db, OAK);
      }
      const a = await count(`SELECT COUNT(*) AS c FROM audit_event WHERE action = 'guardian_invitation.expired' AND entity_id = ?`, [idA]);
      const b = await count(`SELECT COUNT(*) AS c FROM audit_event WHERE action = 'guardian_invitation.expired' AND entity_id = ?`, [idB]);
      assert.equal(a, 1);
      assert.equal(b, 1);
    });

    it('OBS-10: lockStudentRelease advisory key lower-cases studentId (stable across case variants; NF-20 order unchanged)', () => {
      const src = readFileSync(join(SRC, 'services/studentDateRelease.ts'), 'utf8');
      assert.match(src, /export async function lockStudentRelease/);
      assert.match(src, /studentId\.toLowerCase\(\)/);
      const proto = readFileSync(join(SRC, 'services/authorizationProtocolService.ts'), 'utf8');
      assert.match(proto, /advisory student lock first/);
      const firstStudent = proto.indexOf('await lockStudentRelease');
      const firstParty = proto.indexOf('await lockVisitParty', firstStudent);
      assert.ok(firstStudent >= 0 && firstParty > firstStudent, 'NF-20: advisory student lock still precedes the visit-party row lock');
    });
  });
}
