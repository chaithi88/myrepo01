/**
 * TASK-P2-080 — independent QA oracle for Option A guardian arrival (ADR-012, contracts P2-076/076b).
 * Black-box over HTTP (app.inject) against seeded synthetic Oakridge/Pinecrest data; DB used only for
 * fixtures and "nothing written" counts. Expectations come from the contract tables in
 * TASK-P2-076 / TASK-P2-076b, not from the implementation. RG-016 / SEC-004 stay open.
 * Drivers: sql.js + PGlite (in-memory). Never touches demo DB/ports.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { openCloudDb, type DbClient } from '../../../services/cloud-api/src/db/client.js';
import { seedSyntheticFixture, SEED_SCHOOL_DATE } from '../../../services/cloud-api/src/db/seed.js';
import { IDS } from '../../../services/cloud-api/src/db/ids.js';
import { buildApp } from '../../../services/cloud-api/src/app.js';
import { headers } from '../helpers.ts';

const FLAGS = ['grantsPickupAuthority', 'confirmsHandoff', 'clearsHolds', 'authorizesExit', 'marksCollected'];
const ALLOWED_GUARDIAN_KEYS = new Set(['guardianUserId', 'displayName', 'restricted', 'confirmable', 'arrivalConfirmed', 'displayHint']);
const drivers = (process.env.P2080_DRIVERS ?? 'sqljs,pglite').split(',') as Array<'sqljs' | 'pglite'>;

for (const driver of drivers) {
  describe(`P2-080 QA guardian arrival (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    const call = (method: 'GET' | 'POST', url: string, actor: string, body?: unknown, school: string = IDS.schoolOak) =>
      app.inject({ method, url, headers: headers(actor, school, randomUUID()), payload: body as object | undefined });
    const arrive = (visit: string, guardian: string, actor: string = IDS.userOakExceptionCover, student: string = IDS.studentJordan, school?: string) =>
      call('POST', `/v1/visits/${visit}/guardian-arrival`, actor, { studentId: student, guardianUserId: guardian }, school);
    const list = (visit: string, actor: string = IDS.userOakExceptionCover, student: string = IDS.studentJordan, school?: string) =>
      call('GET', `/v1/visits/${visit}/students/${student}/guardians`, actor, undefined, school);
    const n = async (sql: string, p: unknown[] = []) => Number((await db.get<{ c: number }>(sql, p as never))?.c ?? 0);
    const snapshot = async () => JSON.stringify({
      party: await n('SELECT COUNT(*) AS c FROM visit_party'),
      audit: await n('SELECT COUNT(*) AS c FROM audit_event'),
      outbox: await n('SELECT COUNT(*) AS c FROM outbox_event'),
      dismissals: await db.all('SELECT id, state, version FROM student_dismissal ORDER BY id'),
      visits: await db.all('SELECT id, state, version FROM vehicle_visit ORDER BY id'),
    });
    async function visit(opts: { session?: string; school?: string; student?: string | null; state?: string } = {}) {
      const id = randomUUID();
      await db.run(
        `INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version)
         VALUES (?, ?, ?, ?, 'L1', NULL, NULL, ?, 1)`,
        [id, IDS.tenant, opts.school ?? IDS.schoolOak, opts.session ?? IDS.sessionOakEnhanced, opts.state ?? 'queued'],
      );
      const s = opts.student === undefined ? IDS.studentJordan : opts.student;
      if (s) {
        await db.run('INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)', [id, s]);
        // Fixture: bind the student's dismissal on this session to the fresh visit (otherwise the
        // contract's "dismissal bound to another visit" VISIT_MISMATCH applies — harness, not product).
        await db.run('UPDATE student_dismissal SET visit_id = ? WHERE session_id = ? AND student_id = ?',
          [id, opts.session ?? IDS.sessionOakEnhanced, s]);
      }
      return id;
    }
    async function delegationWithQr(student: string) {
      const del = randomUUID();
      const token = `p2080-qr-${randomUUID()}`;
      const now = Date.now();
      await db.run(
        `INSERT INTO delegation (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date,
           window_start, window_end, creator_user_id, authorization_revision, state, version)
         VALUES (?, ?, ?, ?, 'P2-080 Synthetic Delegate', '+15555550880', ?, ?, ?, ?, 1, 'active', 1)`,
        [del, IDS.tenant, IDS.schoolOak, student, SEED_SCHOOL_DATE, new Date(now - 3600e3).toISOString(),
          new Date(now + 7 * 864e5).toISOString(), IDS.userOakGuardianAvery],
      );
      await db.run(
        'INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, ?, 1)',
        [randomUUID(), del, createHash('sha256').update(token).digest('hex'), '2099-01-01T00:00:00.000Z'],
      );
      return { del, token };
    }
    const reserve = (del: string, visitId: string) =>
      call('POST', `/v1/delegations/${del}/reserve-release`, IDS.userOakRcc, {
        studentId: IDS.studentJordan, sessionId: IDS.sessionOakEnhanced, visitId, authorizationRevision: 1, edgeEpoch: 1,
      });
    async function expectErr(res: Awaited<ReturnType<typeof call>>, status: number, codes: string[], before: string) {
      assert.equal(res.statusCode, status, res.body);
      assert.ok(codes.includes(res.json().code), `code ${res.json().code} not in ${codes}`);
      assert.equal(await snapshot(), before, 'error path must write nothing');
    }

    before(async () => {
      db = driver === 'sqljs'
        ? await openCloudDb({ driver: 'sqljs', filePath: null, seed: seedSyntheticFixture })
        : await openCloudDb({ driver: 'pglite', pgliteMemory: true, seed: seedSyntheticFixture });
      assert.equal(db.driver, driver, 'no silent driver fallback');
      app = await buildApp(db);
      await app.ready();
    });
    after(async () => { await app?.close(); await db?.close(); });

    it('C1 ROLE_DENIED: classroom_staff, school_admin, guardian, Pine RCC — POST and GET, nothing written', async () => {
      const v = await visit();
      for (const actor of [IDS.userOakTeacher, IDS.userOakAdmin, IDS.userOakGuardianAvery, IDS.userOakGuardianCasey]) {
        const before = await snapshot();
        await expectErr(await arrive(v, IDS.userOakGuardianAvery, actor), 403, ['ROLE_DENIED'], before);
        await expectErr(await list(v, actor), 403, ['ROLE_DENIED'], before);
      }
      const before = await snapshot();
      // Pine staff presenting their own school header against an Oak visit
      await expectErr(await arrive(v, IDS.userOakGuardianAvery, IDS.userPineRcc, IDS.studentJordan, IDS.schoolPine), 403, ['ROLE_DENIED', 'CROSS_SCHOOL_DENIED'], before);
      // allowed roles: pickup_staff, enhanced_verifier, multi-role rcc+pickup can list
      for (const actor of [IDS.userOakExceptionCover, IDS.userOakVerifier, IDS.userOakRcc]) {
        assert.equal((await list(v, actor)).statusCode, 200);
      }
    });

    it('C2 restricted guardian is opaque in list and POST', async () => {
      const v = await visit();
      const res = await list(v);
      assert.equal(res.statusCode, 200, res.body);
      const body = res.json();
      assert.deepEqual(Object.keys(body).sort(), ['guardians', 'partyRecorded', 'studentId', 'visitId']);
      const raw = res.body;
      for (const leak of ['synthetic-restricted-visibility', 'restriction', '@synthetic.invalid', 'permissions', 'view_today', 'email', 'phone']) {
        assert.ok(!raw.includes(leak) || leak === 'restriction' && !/restriction(Ref|Detail|_ref)/.test(raw), `leak: ${leak}`);
      }
      for (const g of body.guardians) for (const k of Object.keys(g)) assert.ok(ALLOWED_GUARDIAN_KEYS.has(k), `extra key ${k}`);
      const casey = body.guardians.find((g: any) => g.guardianUserId === IDS.userOakGuardianCasey);
      const avery = body.guardians.find((g: any) => g.guardianUserId === IDS.userOakGuardianAvery);
      assert.ok(casey && avery, 'both linked guardians listed');
      assert.deepEqual([casey.restricted, casey.confirmable, casey.arrivalConfirmed, casey.displayHint], [true, false, false, 'See office']);
      assert.deepEqual([avery.restricted, avery.confirmable, avery.arrivalConfirmed, avery.displayHint], [false, true, false, undefined]);
      assert.ok(!body.guardians.some((g: any) => g.guardianUserId === IDS.userPineGuardian), 'unlinked guardian absent');
      const before = await snapshot();
      const p = await arrive(v, IDS.userOakGuardianCasey);
      await expectErr(p, 409, ['PICKUP_RESTRICTED'], before);
      assert.ok(!p.body.includes('synthetic-restricted-visibility') && !p.body.includes('restrictionDetail'));
    });

    it('C3 authority flags false after confirm; holds/dismissals/visit state untouched; idempotent repeat', async () => {
      const v = await visit();
      const dismissBefore = JSON.stringify(await db.all('SELECT id, state, version FROM student_dismissal ORDER BY id'));
      const visitBefore = JSON.stringify(await db.all('SELECT state, version FROM vehicle_visit WHERE id = ?', [v]));
      const a = await arrive(v, IDS.userOakGuardianAvery, IDS.userOakVerifier);
      assert.equal(a.statusCode, 200, a.body);
      const b = a.json();
      for (const f of FLAGS) assert.equal(b[f], false, f);
      assert.equal(b.created, true);
      assert.equal(b.visitParty.guardianUserId, IDS.userOakGuardianAvery);
      assert.equal(b.visitParty.delegationId, null);
      assert.equal(b.visitParty.actorRole, 'enhanced_verifier');
      assert.equal(JSON.stringify(await db.all('SELECT id, state, version FROM student_dismissal ORDER BY id')), dismissBefore);
      assert.equal(JSON.stringify(await db.all('SELECT state, version FROM vehicle_visit WHERE id = ?', [v])), visitBefore);
      const l = (await list(v)).json();
      assert.equal(l.partyRecorded, 'guardian');
      assert.equal(l.guardians.find((g: any) => g.guardianUserId === IDS.userOakGuardianAvery).arrivalConfirmed, true);
      // duplicate: same guardian, different staff -> 200 created:false, nothing written
      const before = await snapshot();
      const again = await arrive(v, IDS.userOakGuardianAvery, IDS.userOakExceptionCover);
      assert.equal(again.statusCode, 200, again.body);
      assert.equal(again.json().created, false);
      for (const f of FLAGS) assert.equal(again.json()[f], false, f);
      assert.equal(again.json().visitParty.id, b.visitParty.id);
      assert.equal(await snapshot(), before);
      assert.equal(await n('SELECT COUNT(*) AS c FROM visit_party WHERE visit_id = ?', [v]), 1);
      // GET is read-only
      await list(v); await list(v);
      assert.equal(await snapshot(), before);
    });

    // P2-088q: C4 updated to the approved NF-1 behaviour.
    // Source: docs/architecture/ENHANCED_GUARDIAN_RESERVE_COMMIT_PROPOSAL.md §2 invariant 2, §3 R-A (D2a),
    // §6 error table (no/ineligible arriving party -> 409 VISIT_MISMATCH; D5a), §9 NF-1 + D4(a): a guardian
    // visit_party row no longer unlocks the DELEGATION route; the guardian path is the party-neutral visit route.
    const reserveVisit = (visitId: string, actor: string = IDS.userOakRcc) =>
      call('POST', `/v1/visits/${visitId}/students/${IDS.studentJordan}/reserve-release`, actor,
        { sessionId: IDS.sessionOakEnhanced, edgeEpoch: 1 });
    it('C4 Enhanced family-match unlock only via staff confirm (not via list GET, not self-confirm); guardian row unlocks the visit route only, never the delegation route (NF-1/D4)', async () => {
      const { del } = await delegationWithQr(IDS.studentJordan);
      const v = await visit();
      const r0 = await reserve(del, v);
      assert.equal(r0.statusCode, 409, r0.body);
      assert.equal(r0.json().code, 'VISIT_MISMATCH');
      const g0 = await reserveVisit(v);
      assert.equal(g0.statusCode, 409, g0.body);
      assert.equal(g0.json().code, 'VISIT_MISMATCH', 'proposal §6: no arriving party');
      await list(v);
      await arrive(v, IDS.userOakGuardianAvery, IDS.userOakGuardianAvery); // guardian self-confirm -> denied
      const g1 = await reserveVisit(v);
      assert.equal(g1.statusCode, 409, g1.body);
      assert.equal(g1.json().code, 'VISIT_MISMATCH', 'list/self-confirm must not unlock');
      assert.equal((await arrive(v, IDS.userOakGuardianAvery)).statusCode, 200);
      // §9 NF-1 / D4(a): delegation route now requires visit_party.delegation_id = :delegationId
      const before = await snapshot();
      const r2 = await reserve(del, v);
      await expectErr(r2, 409, ['VISIT_MISMATCH'], before);
      assert.equal((await db.get<{ state: string }>('SELECT state FROM delegation WHERE id = ?', [del]))?.state, 'active');
      // §3 R-A + §5: staff-confirmed guardian unlocks the party-neutral visit route; partyType guardian (D7a)
      const g2 = await reserveVisit(v);
      assert.equal(g2.statusCode, 200, `staff confirm should unlock visit-route reserve: ${g2.body}`);
      assert.equal(g2.json().partyType, 'guardian');
      assert.equal(g2.json().delegationId, null);
      assert.ok(!('guardianUserId' in g2.json()), 'D7a: guardianUserId not echoed');
    });

    it('C5 QR validate overwrite unchanged: delegate QR replaces guardian-arrival row', async () => {
      const { del, token } = await delegationWithQr(IDS.studentJordan);
      const v = await visit();
      assert.equal((await arrive(v, IDS.userOakGuardianAvery)).statusCode, 200);
      const q = await call('POST', '/v1/qr-presentations/validate', IDS.userOakVerifier, { opaqueToken: token, visitId: v });
      assert.equal(q.statusCode, 200, q.body);
      const rows = await db.all<{ guardian_user_id: string | null; delegation_id: string | null }>(
        'SELECT guardian_user_id, delegation_id FROM visit_party WHERE visit_id = ?', [v]);
      assert.equal(rows.length, 1);
      assert.equal(rows[0].guardian_user_id, null);
      assert.equal(String(rows[0].delegation_id), del);
      // after delegate party: list says delegate, Avery not confirmable, POST -> VISIT_PARTY_CONFLICT
      const l = (await list(v)).json();
      assert.equal(l.partyRecorded, 'delegate');
      assert.equal(l.guardians.find((g: any) => g.guardianUserId === IDS.userOakGuardianAvery).confirmable, false);
      assert.ok(!JSON.stringify(l).includes('P2-080 Synthetic Delegate'), 'delegate identity not returned');
      const before = await snapshot();
      await expectErr(await arrive(v, IDS.userOakGuardianAvery), 409, ['VISIT_PARTY_CONFLICT'], before);
    });

    it('C6 wrong-school scope: Oak staff on a Pine visit; Pine student on Oak visit', async () => {
      const pineSession = randomUUID();
      await db.run(`INSERT INTO dismissal_session (id, tenant_id, school_id, school_date, mode, policy_revision, status, version)
        VALUES (?, ?, ?, ?, 'ENHANCED_SECURITY', 1, 'active', 1)`, [pineSession, IDS.tenant, IDS.schoolPine, SEED_SCHOOL_DATE]);
      const before = await snapshot();
      {
        const pv = await visit({ school: IDS.schoolPine, session: pineSession, student: IDS.studentCarol });
        const b2 = await snapshot();
        await expectErr(await arrive(pv, IDS.userPineGuardian, IDS.userOakExceptionCover, IDS.studentCarol), 403, ['CROSS_SCHOOL_DENIED'], b2);
        await expectErr(await list(pv, IDS.userOakExceptionCover, IDS.studentCarol), 403, ['CROSS_SCHOOL_DENIED'], b2);
      }
      const v = await visit({ student: null });
      const b3 = await snapshot();
      await expectErr(await arrive(v, IDS.userPineGuardian, IDS.userOakExceptionCover, IDS.studentCarol), 403, ['CROSS_SCHOOL_DENIED'], b3);
      // Oak guardian not linked to student -> VISIT_MISMATCH
      const v2 = await visit({ student: IDS.studentRiley });
      const b4 = await snapshot();
      await expectErr(await arrive(v2, IDS.userOakGuardianCasey, IDS.userOakExceptionCover, IDS.studentRiley), 409, ['VISIT_MISMATCH'], b4);
      void before;
    });

    it('C7 stale/terminal visit, unknown visit, bad body', async () => {
      for (const state of ['exited', 'cancelled']) {
        const v = await visit({ state });
        const b = await snapshot();
        await expectErr(await arrive(v, IDS.userOakGuardianAvery), 409, ['INVALID_TRANSITION'], b);
        await expectErr(await list(v), 409, ['INVALID_TRANSITION'], b);
      }
      const b = await snapshot();
      await expectErr(await arrive(randomUUID(), IDS.userOakGuardianAvery), 404, ['NOT_FOUND'], b);
      const v = await visit();
      const b2 = await snapshot();
      const extra = await call('POST', `/v1/visits/${v}/guardian-arrival`, IDS.userOakExceptionCover,
        { studentId: IDS.studentJordan, guardianUserId: IDS.userOakGuardianAvery, schoolId: IDS.schoolOak });
      await expectErr(extra, 422, ['VALIDATION'], b2);
    });
  });
}
