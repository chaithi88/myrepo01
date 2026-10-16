/**
 * TASK-P2-077b — GET /v1/visits/{visitId}/students/{studentId}/guardians (listVisitStudentGuardians,
 * contract P2-076b). Read-only staff list for the guardian-arrival UI. Shares the POST's
 * eligibility/restriction helper; `confirmable` is cross-checked against the real POST outcome.
 * Local synthetic only. RG-016 / SEC-004 stay open.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import { seedSyntheticFixture, SEED_SCHOOL_DATE } from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { authHeaders } from './helpers/authHeaders.js';

const U = (n: string) => `33333333-3333-4333-8333-33333307b0${n}`;
const PICKUP = U('01');
const VERIFIER = U('02');
const RCC_ONLY = U('03');
const ADMIN = U('04');
const EXOP = U('05');
const CLASSROOM = U('06');
const G2 = U('07'); // second unrestricted guardian of Jordan
const G_EXPIRED = U('08'); // ended relationship
const G_FUTURE = U('09'); // relationship starts in the future
const GUARDIAN_KEYS = new Set(['guardianUserId', 'displayName', 'restricted', 'confirmable', 'arrivalConfirmed', 'displayHint']);

for (const driver of ['sqljs', 'pglite'] as const) {
  describe(`P2-077b list visit-student guardians (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    const req = (method: 'GET' | 'POST', url: string, actor: string, body?: unknown) =>
      app.inject({ method, url, headers: authHeaders(actor, IDS.schoolOak, randomUUID()), payload: body as object | undefined });
    const list = (visit: string, student = IDS.studentJordan, actor = PICKUP) => req('GET', `/v1/visits/${visit}/students/${student}/guardians`, actor);
    const arrive = (visit: string, guardianUserId: string, student = IDS.studentJordan) =>
      req('POST', `/v1/visits/${visit}/guardian-arrival`, PICKUP, { studentId: student, guardianUserId });
    const count = async (sql: string) => Number((await db.get<{ c: number }>(sql))?.c ?? 0);
    const globals = async () => JSON.stringify({
      party: await count(`SELECT COUNT(*) AS c FROM visit_party`),
      audit: await count(`SELECT COUNT(*) AS c FROM audit_event`),
      outbox: await count(`SELECT COUNT(*) AS c FROM outbox_event`),
      idem: await count(`SELECT COUNT(*) AS c FROM idempotency_record`),
    });
    const permsCol = driver === 'sqljs' ? 'permissions_json' : 'permissions';
    const permVal = (p: string[]) => (driver === 'sqljs' ? JSON.stringify(p) : p);
    async function insertUser(id: string, roles: string[], name = `P2-077b ${roles.join('+') || 'guardian'}`) {
      await db.run(`INSERT INTO app_user (id, display_name, email) VALUES (?, ?, ?)`, [id, name, `${id.slice(-8)}@synthetic.invalid`]);
      if (roles.length) {
        await db.run(`INSERT INTO membership (id, tenant_id, school_id, user_id, roles_json, version) VALUES (?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, id, JSON.stringify(roles)]);
      }
    }
    async function insertRel(guardian: string, student: string, from: string, to: string | null = null) {
      await db.run(
        `INSERT INTO guardian_student_relationship (id, tenant_id, school_id, guardian_user_id, student_id, source, ${permsCol}, effective_from, effective_to, restriction_ref)
         VALUES (?, ?, ?, ?, ?, 'school_roster', ?, ?, ?, NULL)`,
        [randomUUID(), IDS.tenant, IDS.schoolOak, guardian, student, permVal(['view_today']), from, to],
      );
    }
    async function newSession(status = 'active', school = IDS.schoolOak) {
      const id = randomUUID();
      await db.run(`INSERT INTO dismissal_session (id, tenant_id, school_id, school_date, mode, policy_revision, status, version) VALUES (?, ?, ?, ?, 'ENHANCED_SECURITY', 1, ?, 1)`, [id, IDS.tenant, school, SEED_SCHOOL_DATE, status]);
      return id;
    }
    async function newVisit(sessionId: string, studentId: string | null, opts: { state?: string; school?: string } = {}) {
      const id = randomUUID();
      await db.run(`INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version) VALUES (?, ?, ?, ?, 'L1', NULL, NULL, ?, 1)`, [id, IDS.tenant, opts.school ?? IDS.schoolOak, sessionId, opts.state ?? 'queued']);
      if (studentId) await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [id, studentId]);
      await db.run(`UPDATE student_dismissal SET visit_id = ? WHERE session_id = ? AND student_id = ?`, [id, sessionId, studentId]);
      return id;
    }
    async function delegateParty(visit: string) {
      const del = randomUUID();
      const now = Date.now();
      await db.run(
        `INSERT INTO delegation (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date, window_start, window_end, creator_user_id, authorization_revision, state, version)
         VALUES (?, ?, ?, ?, 'P2077b Delegate', '+15555550771', ?, ?, ?, ?, 1, 'active', 1)`,
        [del, IDS.tenant, IDS.schoolOak, IDS.studentJordan, SEED_SCHOOL_DATE, new Date(now - 3600_000).toISOString(), new Date(now + 86400_000).toISOString(), IDS.userOakGuardianAvery],
      );
      await db.run(`INSERT INTO visit_party (id, tenant_id, school_id, visit_id, student_id, guardian_user_id, delegation_id, recorded_at, actor_id) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)`, [randomUUID(), IDS.tenant, IDS.schoolOak, visit, IDS.studentJordan, del, new Date().toISOString(), IDS.userOakVerifier]);
    }
    const byId = (body: { guardians: Array<{ guardianUserId: string }> }) => new Map(body.guardians.map((g) => [g.guardianUserId, g as Record<string, unknown>]));

    before(async () => {
      db = driver === 'sqljs'
        ? await openCloudDb({ driver: 'sqljs', filePath: null, seed: seedSyntheticFixture })
        : await openCloudDb({ driver: 'pglite', pgliteMemory: true, seed: seedSyntheticFixture });
      await insertUser(PICKUP, ['pickup_staff']);
      await insertUser(VERIFIER, ['enhanced_verifier']);
      await insertUser(RCC_ONLY, ['rcc_operator']);
      await insertUser(ADMIN, ['school_admin']);
      await insertUser(EXOP, ['exception_operator']);
      await insertUser(CLASSROOM, ['classroom_staff']);
      await insertUser(G2, [], 'Synthetic Guardian Two');
      await insertUser(G_EXPIRED, [], 'Synthetic Expired');
      await insertUser(G_FUTURE, [], 'Synthetic Future');
      await insertRel(G2, IDS.studentJordan, '2026-09-01T00:00:00.000Z');
      await insertRel(G_EXPIRED, IDS.studentJordan, '2026-01-01T00:00:00.000Z', '2026-02-01T00:00:00.000Z');
      await insertRel(G_FUTURE, IDS.studentJordan, '2099-01-01T00:00:00.000Z');
      app = await buildApp(db);
      await app.ready();
    });
    after(async () => {
      await app.close();
      await db.close();
    });

    it('lists linked active guardians (names only); unlinked/expired/future excluded; restricted is opaque "See office"', async () => {
      const visit = await newVisit(IDS.sessionOakEnhanced, IDS.studentJordan);
      const r = await list(visit);
      assert.equal(r.statusCode, 200, r.body);
      const b = r.json();
      assert.deepEqual(Object.keys(b).sort(), ['guardians', 'partyRecorded', 'studentId', 'visitId']);
      assert.equal(b.visitId, visit);
      assert.equal(b.studentId, IDS.studentJordan);
      assert.equal(b.partyRecorded, 'none');
      const m = byId(b);
      assert.deepEqual([...m.keys()].sort(), [IDS.userOakGuardianAvery, IDS.userOakGuardianCasey, G2].sort());
      for (const g of b.guardians) for (const k of Object.keys(g)) assert.ok(GUARDIAN_KEYS.has(k), `unexpected key ${k}`);
      assert.deepEqual(m.get(IDS.userOakGuardianCasey), {
        guardianUserId: IDS.userOakGuardianCasey, displayName: m.get(IDS.userOakGuardianCasey)!.displayName,
        restricted: true, confirmable: false, arrivalConfirmed: false, displayHint: 'See office',
      });
      const avery = m.get(IDS.userOakGuardianAvery)!;
      assert.equal(avery.restricted, false);
      assert.equal(avery.confirmable, true);
      assert.equal(avery.arrivalConfirmed, false);
      assert.equal('displayHint' in avery, false);
      assert.doesNotMatch(r.body, /restrictionDetail|restriction_ref|synthetic-restricted|PICKUP_RESTRICTED|custody|email|phone|@synthetic/i);
    });

    it('enhanced_verifier allowed; other roles → 403 ROLE_DENIED; nothing written', async () => {
      const visit = await newVisit(IDS.sessionOakEnhanced, IDS.studentJordan);
      assert.equal((await list(visit, IDS.studentJordan, VERIFIER)).statusCode, 200);
      const before = await globals();
      for (const actor of [RCC_ONLY, ADMIN, EXOP, CLASSROOM, IDS.userOakGuardianAvery]) {
        const r = await list(visit, IDS.studentJordan, actor);
        assert.equal(r.statusCode, 403, r.body);
        assert.equal(r.json().code, 'ROLE_DENIED');
      }
      assert.equal(await globals(), before);
    });

    it('arrivalConfirmed / partyRecorded before and after a POST; delegate party → partyRecorded delegate', async () => {
      const visit = await newVisit(IDS.sessionOakEnhanced, IDS.studentJordan);
      const pre = (await list(visit)).json();
      assert.equal(pre.partyRecorded, 'none');
      assert.ok(pre.guardians.every((g: { arrivalConfirmed: boolean }) => g.arrivalConfirmed === false));
      assert.equal((await arrive(visit, IDS.userOakGuardianAvery)).statusCode, 200);
      const post = (await list(visit)).json();
      assert.equal(post.partyRecorded, 'guardian');
      const m = byId(post);
      assert.equal(m.get(IDS.userOakGuardianAvery)!.arrivalConfirmed, true);
      assert.equal(m.get(IDS.userOakGuardianAvery)!.confirmable, true); // POST would be idempotent 200
      assert.equal(m.get(G2)!.arrivalConfirmed, false);
      assert.equal(m.get(G2)!.confirmable, false); // POST would be VISIT_PARTY_CONFLICT
      const dv = await newVisit(IDS.sessionOakEnhanced, IDS.studentJordan);
      await delegateParty(dv);
      const d = (await list(dv)).json();
      assert.equal(d.partyRecorded, 'delegate');
      assert.ok(d.guardians.every((g: { confirmable: boolean; arrivalConfirmed: boolean }) => !g.confirmable && !g.arrivalConfirmed));
      assert.doesNotMatch(JSON.stringify(d), /delegation|P2077b Delegate|\+1555/);
    });

    it('confirmable agrees with the real POST outcome for every guardian state (none / guardian party / delegate party)', async () => {
      const candidates = [IDS.userOakGuardianAvery, IDS.userOakGuardianCasey, G2, G_EXPIRED, G_FUTURE];
      for (const setup of ['none', 'guardian', 'delegate'] as const) {
        for (const g of candidates) {
          const visit = await newVisit(IDS.sessionOakEnhanced, IDS.studentJordan);
          if (setup === 'guardian') assert.equal((await arrive(visit, IDS.userOakGuardianAvery)).statusCode, 200);
          if (setup === 'delegate') await delegateParty(visit);
          const listed = byId((await list(visit)).json()).get(g);
          const post = await arrive(visit, g);
          const accepted = post.statusCode === 200;
          if (!listed) {
            assert.equal(accepted, false, `${setup}/${g}: unlisted guardian was accepted by POST`);
            assert.equal(post.json().code, 'VISIT_MISMATCH');
          } else {
            assert.equal(listed.confirmable, accepted, `${setup}/${g}: confirmable=${listed.confirmable} but POST ${post.statusCode} ${post.body}`);
            if (listed.restricted) assert.equal(post.json().code, 'PICKUP_RESTRICTED');
          }
        }
      }
    });

    it('cross-school / wrong visit or student / state errors use the contract codes; nothing written', async () => {
      const before = await globals();
      const pineSession = await newSession('active', IDS.schoolPine);
      const pineVisit = await newVisit(pineSession, IDS.studentCarol, { school: IDS.schoolPine });
      const oakVisit = await newVisit(IDS.sessionOakEnhanced, IDS.studentJordan);
      const b0 = await globals();
      const expect = async (r: Awaited<ReturnType<typeof list>>, status: number, code: string) => {
        assert.equal(r.statusCode, status, r.body);
        assert.equal(r.json().code, code);
      };
      await expect(await list(pineVisit), 403, 'CROSS_SCHOOL_DENIED');
      await expect(await list(oakVisit, IDS.studentCarol), 403, 'CROSS_SCHOOL_DENIED');
      await expect(await list(randomUUID()), 404, 'NOT_FOUND');
      await expect(await list(oakVisit, randomUUID()), 404, 'NOT_FOUND');
      await expect(await list(oakVisit, IDS.studentRiley), 409, 'VISIT_MISMATCH');
      const closedVisit = await newVisit(await newSession('closed'), IDS.studentJordan);
      await expect(await list(closedVisit), 409, 'SESSION_CLOSED');
      const exited = await newVisit(IDS.sessionOakEnhanced, IDS.studentJordan, { state: 'exited' });
      await expect(await list(exited), 409, 'INVALID_TRANSITION');
      const dis = await newVisit(IDS.sessionOakEnhanced, IDS.studentJordan);
      await db.run(`INSERT INTO visit_disassociation (id, tenant_id, school_id, session_id, visit_id, actor_id, visit_version) VALUES (?, ?, ?, ?, ?, ?, 1)`, [randomUUID(), IDS.tenant, IDS.schoolOak, IDS.sessionOakEnhanced, dis, IDS.userOakRcc]);
      const b1 = await globals();
      await expect(await list(dis), 409, 'VISIT_DISASSOCIATED');
      assert.equal(await globals(), b1);
      assert.ok(before.length > 0 && b0.length > 0);
    });

    it('GET writes nothing (repeated calls, all states)', async () => {
      const visit = await newVisit(IDS.sessionOakEnhanced, IDS.studentJordan);
      const before = await globals();
      for (let i = 0; i < 3; i++) assert.equal((await list(visit)).statusCode, 200);
      assert.equal(await globals(), before);
    });
  });
}
