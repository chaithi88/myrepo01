/**
 * TASK-P2-101 — Security P2-091s NF-9 (Q3-independent parts), NF-10, NF-11.
 *
 * NF-9 (a) QR-validate party recording is atomic (no 5xx under concurrency);
 *      (b) QR validate never re-points a visit_party row referenced by a pending or committed
 *          release_reservation → 409 VISIT_PARTY_CONFLICT, nothing written;
 *      (c) every party write from QR validate is audited and stamps actor_role / source='qr_validate';
 *      (d) Q3 (bare "guardian arrived, no reservation, then QR") is left as is: the row is overwritten.
 * NF-10 Enhanced handoff accepts only a driver verification bound to the committed party context
 *       (recorded on this visit after the committed party was recorded; delegate party: same
 *       authorization revision as the committed reservation) → else 403 DRIVER_VERIFICATION_REQUIRED.
 * NF-11 delegation-route commit replay must match the caller's delegation (and reservation) as well
 *       as the key → else 409 IDEMPOTENCY_KEY_REUSE, nothing written, no foreign identifiers.
 *
 * Drivers: RG_P2101_DRIVERS (default sqljs,pglite); `pg` uses the guarded TCP harness
 * (CLOUD_DB_DRIVER=pg + RG_QA_PG_ADMIN_URL, throwaway loopback instance). Race rounds:
 * RG_P2101_RACE_ROUNDS (default 4; ≥ 20 for the pg probes). Synthetic data only.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import { seedSyntheticFixture, SEED_SCHOOL_DATE } from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { authHeaders } from './helpers/authHeaders.js';

type Driver = 'sqljs' | 'pglite' | 'pg';
const drivers: Driver[] = (process.env.RG_P2101_DRIVERS ?? 'sqljs,pglite')
  .split(',')
  .map((d) => d.trim())
  .filter((d): d is Driver => d === 'sqljs' || d === 'pglite' || d === 'pg');
const ROUNDS = Math.max(1, Number(process.env.RG_P2101_RACE_ROUNDS ?? 4));

let gSeq = 0x10;
const newUserId = () => `33333333-3333-4333-8333-3333331010${(gSeq++).toString(16).padStart(2, '0')}`;
const hash = (t: string) => createHash('sha256').update(t).digest('hex');

for (const driver of drivers) {
  describe(`P2-101 NF-9/10/11 (${driver})`, { concurrency: 1 }, () => {
    let db: DbClient;
    let app: FastifyInstance;
    let dropDb: (() => Promise<void>) | null = null;
    const isSqlite = () => db.driver === 'sqljs';
    const post = (url: string, actor: string, body: unknown, idem = randomUUID()) =>
      app.inject({ method: 'POST', url, headers: authHeaders(actor, IDS.schoolOak, idem), payload: body as object });
    const permsCol = () => (isSqlite() ? 'permissions_json' : 'permissions');
    const permVal = (p: string[]) => (isSqlite() ? JSON.stringify(p) : p);
    const count = async (sql: string, p: unknown[] = []) => Number((await db.get<{ c: number }>(sql, p as never))?.c ?? 0);
    const snapshot = async () => JSON.stringify({
      party: await db.all(`SELECT id, guardian_user_id, delegation_id, actor_id, actor_role, source, recorded_at FROM visit_party ORDER BY id`),
      audit: await count(`SELECT COUNT(*) AS c FROM audit_event`),
      outbox: await count(`SELECT COUNT(*) AS c FROM outbox_event`),
      reservations: await db.all(`SELECT id, delegation_id, guardian_user_id, visit_party_id, visit_id, release_commit_id FROM release_reservation ORDER BY id`),
      delegations: await db.all(`SELECT id, state, version, consumption_release_commit_id FROM delegation ORDER BY id`),
      dismissals: await db.all(`SELECT id, state, version, visit_id, release_commit_id FROM student_dismissal ORDER BY id`),
    });
    async function rejected(res: Awaited<ReturnType<typeof post>>, status: number, code: string, before: string, what: string) {
      assert.equal(res.statusCode, status, `${what}: ${res.body}`);
      assert.equal(res.json().code, code, what);
      assert.equal(await snapshot(), before, `${what} wrote something`);
    }

    async function newGuardian(student = IDS.studentJordan) {
      const id = newUserId();
      await db.run(`INSERT INTO app_user (id, display_name) VALUES (?, ?)`, [id, `P2101 Guardian ${id.slice(-4)}`]);
      await db.run(
        `INSERT INTO guardian_student_relationship (id, tenant_id, school_id, guardian_user_id, student_id, source, ${permsCol()}, effective_from, effective_to, restriction_ref)
         VALUES (?, ?, ?, ?, ?, 'school_roster', ?, '2026-09-01T00:00:00.000Z', NULL, NULL)`,
        [randomUUID(), IDS.tenant, IDS.schoolOak, id, student, permVal(['view_today', 'create_delegation'])],
      );
      return id;
    }
    const disOf = new Map<string, string>();
    /** Fresh Enhanced visit carrying the student(s); by default also (re)points Jordan's dismissal at it. */
    async function newVisit(students: string[] = [IDS.studentJordan], withDismissal = true) {
      const id = randomUUID();
      await db.run(`INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version) VALUES (?, ?, ?, ?, 'L1', NULL, NULL, 'queued', 1)`, [id, IDS.tenant, IDS.schoolOak, IDS.sessionOakEnhanced]);
      for (const s of students) await db.run(`INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)`, [id, s]);
      if (withDismissal) disOf.set(id, await newDismissal(id));
      return id;
    }
    async function newDismissal(visitId: string | null, student = IDS.studentJordan) {
      await db.run(`DELETE FROM student_dismissal WHERE session_id = ? AND student_id = ?`, [IDS.sessionOakEnhanced, student]);
      const id = randomUUID();
      await db.run(
        `INSERT INTO student_dismissal (id, tenant_id, school_id, session_id, student_id, visit_id, state, version) VALUES (?, ?, ?, ?, ?, ?, 'ready_for_pickup', 1)`,
        [id, IDS.tenant, IDS.schoolOak, IDS.sessionOakEnhanced, student, visitId],
      );
      return id;
    }
    /** Driver verification row; `at` overrides recorded_at (ISO). Returns its id. */
    async function verify(visitId: string, revision = 1, at?: string) {
      const id = randomUUID();
      if (at) {
        await db.run(`INSERT INTO driver_verification (id, visit_id, verifier_user_id, method, person_ref, authorization_revision, recorded_at) VALUES (?, ?, ?, 'staff_visual_id', 'driver-p2101', ?, ?)`, [id, visitId, IDS.userOakVerifier, revision, at]);
      } else {
        await db.run(`INSERT INTO driver_verification (id, visit_id, verifier_user_id, method, person_ref, authorization_revision) VALUES (?, ?, ?, 'staff_visual_id', 'driver-p2101', ?)`, [id, visitId, IDS.userOakVerifier, revision]);
      }
      return id;
    }
    async function newDelegation(creator: string) {
      const id = randomUUID();
      const now = Date.now();
      await db.run(
        `INSERT INTO delegation (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date, window_start, window_end, creator_user_id, authorization_revision, state, version)
         VALUES (?, ?, ?, ?, 'P2101 Delegate', '+15555551010', ?, ?, ?, ?, 1, 'active', 1)`,
        [id, IDS.tenant, IDS.schoolOak, IDS.studentJordan, SEED_SCHOOL_DATE, new Date(now - 3600_000).toISOString(), new Date(now + 86400_000).toISOString(), creator],
      );
      return id;
    }
    async function token(del: string) {
      const t = `tok-${randomUUID()}`;
      await db.run(`INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, '2099-01-01T00:00:00.000Z', 1)`, [randomUUID(), del, hash(t)]);
      return t;
    }
    const qr = async (del: string, visit: string) => post('/v1/qr-presentations/validate', IDS.userOakVerifier, { opaqueToken: await token(del), visitId: visit });
    async function qrOk(del: string, visit: string) {
      const v = await qr(del, visit);
      assert.equal(v.statusCode, 200, v.body);
      assert.equal(v.json().valid, true, v.body);
    }
    const arrive = (visit: string, g: string) => post(`/v1/visits/${visit}/guardian-arrival`, IDS.userOakRcc, { studentId: IDS.studentJordan, guardianUserId: g });
    async function arriveOk(visit: string, g: string) {
      const a = await arrive(visit, g);
      assert.ok(a.statusCode === 200 || a.statusCode === 201, a.body);
    }
    const vReserve = (visit: string) =>
      post(`/v1/visits/${visit}/students/${IDS.studentJordan}/reserve-release`, IDS.userOakRcc, { sessionId: IDS.sessionOakEnhanced, edgeEpoch: 1 });
    const rCommit = (reservationId: string) => post(`/v1/release-reservations/${reservationId}/commit-consumption`, IDS.userOakRcc, {});
    const dReserve = (del: string, visit: string, idem = randomUUID()) => post(`/v1/delegations/${del}/reserve-release`, IDS.userOakRcc, {
      studentId: IDS.studentJordan, sessionId: IDS.sessionOakEnhanced, visitId: visit, authorizationRevision: 1, edgeEpoch: 1,
    }, idem);
    const dCommit = (del: string, reservationId: string, idem = randomUUID()) => post(`/v1/delegations/${del}/commit-consumption`, IDS.userOakRcc, { reservationId }, idem);
    const handoff = (dis: string, visit: string, extra: Record<string, unknown> = {}) =>
      post(`/v1/dismissals/${dis}/handoff`, IDS.userOakRcc, { expectedVersion: 1, visitId: visit, ...extra });
    const partyRow = (visit: string) => db.get<{ id: string; guardian_user_id: string | null; delegation_id: string | null; actor_id: string; actor_role: string | null; source: string | null }>(
      `SELECT id, guardian_user_id, delegation_id, actor_id, actor_role, source FROM visit_party WHERE visit_id = ? AND student_id = ?`, [visit, IDS.studentJordan]);
    const partyAudits = (partyId: string) => db.all<{ action: string; actor_id: string; reason: string; before_state: string | null; after_state: string | null }>(
      `SELECT action, actor_id, reason, before_state, after_state FROM audit_event WHERE entity_type = 'visit_party' AND entity_id = ? ORDER BY recorded_at, action`, [partyId]);
    /** No reservation may point at a visit_party row naming a different party (D1/D5 binding). */
    async function mixedBindings(visit: string) {
      return count(
        `SELECT COUNT(*) AS c FROM release_reservation r JOIN visit_party p ON p.id = r.visit_party_id
         WHERE r.visit_id = ? AND NOT (
           (r.guardian_user_id IS NOT NULL AND p.guardian_user_id = r.guardian_user_id)
           OR (r.delegation_id IS NOT NULL AND p.delegation_id = r.delegation_id))`, [visit]);
    }

    before(async () => {
      if (driver === 'pg') {
        const harness = '../../../tests/acceptance/tcp-pg-harness.js';
        const { openTcpPgStore } = (await import(harness)) as { openTcpPgStore: () => Promise<{ db: DbClient; info: { dropDatabase: () => Promise<void> } }> };
        const opened = await openTcpPgStore();
        db = opened.db;
        dropDb = opened.info.dropDatabase;
      } else {
        db = driver === 'sqljs'
          ? await openCloudDb({ driver: 'sqljs', filePath: null, seed: seedSyntheticFixture })
          : await openCloudDb({ driver: 'pglite', pgliteMemory: true, seed: seedSyntheticFixture });
      }
      app = await buildApp(db);
      await app.ready();
    });
    after(async () => {
      await app.close();
      await db.close();
      if (dropDb) await dropDb();
    });

    // ================================================================== NF-9 (c) attribution + audit
    it('NF-9c: first QR recording stamps actor_role=enhanced_verifier, source=qr_validate and writes one visit_party audit row', async () => {
      const visit = await newVisit();
      const del = await newDelegation(await newGuardian());
      const auditBefore = await count(`SELECT COUNT(*) AS c FROM audit_event`);
      await qrOk(del, visit);
      const row = await partyRow(visit);
      assert.equal(String(row?.delegation_id), del);
      assert.equal(row?.guardian_user_id, null);
      assert.equal(String(row?.actor_id), IDS.userOakVerifier);
      assert.equal(row?.actor_role, 'enhanced_verifier');
      assert.equal(row?.source, 'qr_validate');
      const audits = await partyAudits(String(row!.id));
      assert.equal(audits.length, 1, JSON.stringify(audits));
      assert.equal(audits[0].action, 'visit_party.qr_validate_record');
      assert.equal(String(audits[0].actor_id), IDS.userOakVerifier);
      assert.equal(audits[0].before_state, null);
      const after = JSON.parse(String(audits[0].after_state));
      assert.equal(after.delegationId, del);
      assert.equal(after.actorRole, 'enhanced_verifier');
      assert.equal(after.source, 'qr_validate');
      assert.equal(await count(`SELECT COUNT(*) AS c FROM audit_event`), auditBefore + 1);
    });

    it('NF-9c: re-validating the SAME delegation on the visit is idempotent (200, row and attribution unchanged, no new audit row)', async () => {
      const visit = await newVisit();
      const del = await newDelegation(await newGuardian());
      await qrOk(del, visit);
      const before = await snapshot();
      await qrOk(del, visit);
      assert.equal(await snapshot(), before);
    });

    // ================================================================== NF-9 (d) Q3 direction unchanged, but attributed + audited
    it('NF-9d/Q3 unchanged + c: guardian arrived with NO reservation → QR still replaces the row (200), now with QR attribution and a replace audit row (before = guardian)', async () => {
      const g = await newGuardian();
      const visit = await newVisit();
      await arriveOk(visit, g);
      const arrived = await partyRow(visit);
      assert.equal(arrived?.source, 'checkpoint_confirm');
      const del = await newDelegation(await newGuardian());
      await qrOk(del, visit);
      const row = await partyRow(visit);
      assert.equal(String(row?.id), String(arrived?.id), 'same row (Q3 overwrite direction unchanged)');
      assert.equal(row?.guardian_user_id, null);
      assert.equal(String(row?.delegation_id), del);
      assert.equal(String(row?.actor_id), IDS.userOakVerifier);
      assert.equal(row?.actor_role, 'enhanced_verifier', 'actor_role must describe the QR recording, not the arrival');
      assert.equal(row?.source, 'qr_validate', 'source must describe the QR recording, not the arrival');
      const audits = await partyAudits(String(row!.id));
      const actions = audits.map((a) => a.action);
      assert.deepEqual(actions.sort(), ['guardian_arrival_confirm', 'visit_party.qr_validate_replace']);
      const rep = audits.find((a) => a.action === 'visit_party.qr_validate_replace')!;
      const b = JSON.parse(String(rep.before_state));
      const a = JSON.parse(String(rep.after_state));
      assert.equal(b.guardianUserId, g);
      assert.equal(b.source, 'checkpoint_confirm');
      assert.equal(a.delegationId, del);
      assert.equal(a.source, 'qr_validate');
      // Reverse direction unchanged: guardian re-arrival → 409 VISIT_PARTY_CONFLICT.
      const re = await arrive(visit, g);
      assert.equal(re.statusCode, 409, re.body);
      assert.equal(re.json().code, 'VISIT_PARTY_CONFLICT');
    });

    // ================================================================== NF-9 (b) referenced rows are never re-pointed
    it('NF-9b (S3): guardian reservation PENDING → QR 409 VISIT_PARTY_CONFLICT, nothing written; guardian then commits and hands off under the guardian party', async () => {
      const g = await newGuardian();
      const visit = await newVisit();
      const dis = disOf.get(visit)!;
      await arriveOk(visit, g);
      const r = await vReserve(visit);
      assert.equal(r.statusCode, 200, r.body);
      const del = await newDelegation(await newGuardian());
      const before = await snapshot();
      const res = await qr(del, visit);
      await rejected(res, 409, 'VISIT_PARTY_CONFLICT', before, 'QR over pending guardian reservation');
      assert.ok(!res.body.includes(g), 'guardian id leaked');
      const c = await rCommit(String(r.json().reservationId));
      assert.equal(c.statusCode, 200, c.body);
      assert.equal(c.json().partyType, 'guardian');
      await verify(visit);
      const h = await handoff(dis, visit);
      assert.equal(h.statusCode, 200, h.body);
      assert.equal(h.json().releaseCommitId, c.json().releaseCommitId);
      const row = await partyRow(visit);
      assert.equal(String(row?.guardian_user_id), g, 'party still the guardian');
      assert.equal(await mixedBindings(visit), 0);
      const d = await db.get<{ state: string }>(`SELECT state FROM delegation WHERE id = ?`, [del]);
      assert.equal(d?.state, 'active', 'delegation untouched');
    });

    it('NF-9b (S4): guardian reservation COMMITTED → QR 409 VISIT_PARTY_CONFLICT, nothing written; delegate cannot reserve on the visit', async () => {
      const g = await newGuardian();
      const visit = await newVisit();
      await arriveOk(visit, g);
      const r = await vReserve(visit);
      const c = await rCommit(String(r.json().reservationId));
      assert.equal(c.statusCode, 200, c.body);
      const del = await newDelegation(await newGuardian());
      const before = await snapshot();
      await rejected(await qr(del, visit), 409, 'VISIT_PARTY_CONFLICT', before, 'QR over committed guardian reservation');
      const dr = await dReserve(del, visit);
      assert.equal(dr.statusCode, 409, dr.body);
      assert.equal(await mixedBindings(visit), 0);
    });

    it('NF-9b: delegation A reserved (pending) → delegation B QR 409 VISIT_PARTY_CONFLICT, nothing written; A then commits 200', async () => {
      const creator = await newGuardian();
      const visit = await newVisit();
      const delA = await newDelegation(creator);
      await qrOk(delA, visit);
      const r = await dReserve(delA, visit);
      assert.equal(r.statusCode, 200, r.body);
      const delB = await newDelegation(creator);
      const before = await snapshot();
      await rejected(await qr(delB, visit), 409, 'VISIT_PARTY_CONFLICT', before, 'QR over pending delegate reservation');
      const c = await dCommit(delA, String(r.json().reservationId));
      assert.equal(c.statusCode, 200, c.body);
      assert.equal(await mixedBindings(visit), 0);
    });

    it('NF-9b: the reserved delegation itself re-validating is not a conflict (200, nothing written)', async () => {
      const visit = await newVisit();
      const del = await newDelegation(await newGuardian());
      await qrOk(del, visit);
      const r = await dReserve(del, visit);
      assert.equal(r.statusCode, 200, r.body);
      const before = await snapshot();
      await qrOk(del, visit);
      assert.equal(await snapshot(), before);
    });

    it('NF-9b/Q3 boundary: an EXPIRED, uncommitted guardian reservation is not pending → bare Q3 direction applies (QR replaces, audited)', async () => {
      const g = await newGuardian();
      const visit = await newVisit();
      await arriveOk(visit, g);
      const r = await vReserve(visit);
      await db.run(`UPDATE release_reservation SET expires_at = ? WHERE id = ?`, ['2000-01-01T00:00:00.000Z', String(r.json().reservationId)]);
      const del = await newDelegation(await newGuardian());
      await qrOk(del, visit);
      const row = await partyRow(visit);
      assert.equal(String(row?.delegation_id), del);
      assert.equal(row?.source, 'qr_validate');
    });

    // ================================================================== NF-9 (a)/(b) races
    it(`NF-9a race: fresh visit, guardian arrival vs QR (x2) and arrival vs 2 QRs (x3), ${ROUNDS} rounds each — no 5xx, one row, attribution matches party`, async () => {
      const tally = { r2: { arrival: 0, qr: 0 }, r3: { arrival: 0, qr: 0 }, ok: 0, conflicts: 0, fiveXX: 0, otherStatus: 0, rowCountBad: 0, attributionBad: 0, auditBad: 0 };
      const samples: string[] = [];
      for (let i = 0; i < ROUNDS; i++) {
        for (const shape of ['r2', 'r3'] as const) {
          const g = await newGuardian();
          const visit = await newVisit();
          const creator = await newGuardian();
          const dels = shape === 'r2' ? [await newDelegation(creator)] : [await newDelegation(creator), await newDelegation(creator)];
          const toks = await Promise.all(dels.map((d) => token(d)));
          const results = await Promise.all([
            arrive(visit, g),
            ...toks.map((t) => post('/v1/qr-presentations/validate', IDS.userOakVerifier, { opaqueToken: t, visitId: visit })),
          ]);
          for (const res of results) {
            if (res.statusCode >= 500) { tally.fiveXX++; if (samples.length < 3) samples.push(`${res.statusCode} ${res.body}`); }
            else if (res.statusCode === 409 && res.json().code === 'VISIT_PARTY_CONFLICT') tally.conflicts++;
            else if ([200, 201].includes(res.statusCode)) tally.ok++;
            else { tally.otherStatus++; if (samples.length < 3) samples.push(`${res.statusCode} ${res.body}`); }
          }
          if (await count(`SELECT COUNT(*) AS c FROM visit_party WHERE visit_id = ?`, [visit]) !== 1) { tally.rowCountBad++; continue; }
          const row = (await partyRow(visit))!;
          if (row.guardian_user_id) {
            tally[shape].arrival++;
            if (row.source !== 'checkpoint_confirm') tally.attributionBad++;
          } else {
            tally[shape].qr++;
            if (row.source !== 'qr_validate' || row.actor_role !== 'enhanced_verifier' || !dels.includes(String(row.delegation_id))) tally.attributionBad++;
          }
          // Audit trail ends with the recording that produced the current row.
          const audits = await partyAudits(String(row.id));
          const last = audits.length ? JSON.parse(String(audits[audits.length - 1].after_state ?? '{}')) : null;
          const lastOk = last && (row.guardian_user_id ? last.guardianUserId === String(row.guardian_user_id) : last.delegationId === String(row.delegation_id));
          if (!lastOk) { tally.auditBad++; if (samples.length < 3) samples.push(JSON.stringify({ row, audits })); }
        }
      }
      console.log(`[P2-101 NF-9a race ${driver}] rounds=${ROUNDS} ${JSON.stringify(tally)}${samples.length ? ' samples=' + JSON.stringify(samples) : ''}`);
      assert.equal(tally.fiveXX, 0, '5xx under race');
      assert.equal(tally.otherStatus, 0, 'unexpected status');
      assert.equal(tally.rowCountBad, 0, 'visit_party row count');
      assert.equal(tally.attributionBad, 0, 'actor_role/source vs party');
      assert.equal(tally.auditBad, 0, 'party write not audited');
    });

    it(`NF-9b race: guardian arrived; party-neutral reserve→commit vs QR→delegation-route reserve→commit, ${ROUNDS} rounds — no 5xx, 0 mixed bindings, ≤1 commit`, async () => {
      const tally = { neutralRouteCommits: 0, delegationRouteCommits: 0, qrConflict: 0, qrOverwrite: 0, mixed: 0, fiveXX: 0 };
      for (let i = 0; i < ROUNDS; i++) {
        const g = await newGuardian();
        const visit = await newVisit();
        await arriveOk(visit, g);
        const del = await newDelegation(await newGuardian());
        const t = await token(del);
        const codes: number[] = [];
        const guardianChain = async () => {
          const r = await vReserve(visit);
          codes.push(r.statusCode);
          if (r.statusCode !== 200) return;
          const c = await rCommit(String(r.json().reservationId));
          codes.push(c.statusCode);
          if (c.statusCode === 200) tally.neutralRouteCommits++;
        };
        const delegateChain = async () => {
          // Stagger the QR by 0..3 ms so it lands before, during and after the reserve transaction.
          if (i % 4) await new Promise((r) => setTimeout(r, i % 4));
          const v = await post('/v1/qr-presentations/validate', IDS.userOakVerifier, { opaqueToken: t, visitId: visit });
          codes.push(v.statusCode);
          if (v.statusCode === 409) { tally.qrConflict++; return; }
          if (v.statusCode !== 200) return;
          tally.qrOverwrite++;
          const r = await dReserve(del, visit);
          codes.push(r.statusCode);
          if (r.statusCode !== 200) return;
          const c = await dCommit(del, String(r.json().reservationId));
          codes.push(c.statusCode);
          if (c.statusCode === 200) tally.delegationRouteCommits++;
        };
        await Promise.all([guardianChain(), delegateChain()]);
        tally.fiveXX += codes.filter((c) => c >= 500).length;
        const m = await mixedBindings(visit);
        tally.mixed += m;
        assert.equal(m, 0, `mixed binding on round ${i}`);
        assert.ok(await count(`SELECT COUNT(*) AS c FROM release_reservation WHERE visit_id = ? AND release_commit_id IS NOT NULL`, [visit]) <= 1);
      }
      console.log(`[P2-101 NF-9b race ${driver}] rounds=${ROUNDS} ${JSON.stringify(tally)}`);
      assert.equal(tally.fiveXX, 0);
      assert.equal(tally.mixed, 0);
    });

    // ================================================================== NF-10
    it('NF-10 (A4a): verification of an unrelated authorization revision (999) → handoff 403 DRIVER_VERIFICATION_REQUIRED, nothing written (named and unnamed)', async () => {
      const visit = await newVisit();
      const dis = disOf.get(visit)!;
      const del = await newDelegation(await newGuardian());
      await qrOk(del, visit);
      const r = await dReserve(del, visit);
      const c = await dCommit(del, String(r.json().reservationId));
      assert.equal(c.statusCode, 200, c.body);
      const bad = await verify(visit, 999);
      const before = await snapshot();
      await rejected(await handoff(dis, visit, { delegationId: del, verificationId: bad }), 403, 'DRIVER_VERIFICATION_REQUIRED', before, 'named rev 999');
      await rejected(await handoff(dis, visit, { delegationId: del }), 403, 'DRIVER_VERIFICATION_REQUIRED', before, 'any rev 999');
      const good = await verify(visit, 1);
      const h = await handoff(dis, visit, { delegationId: del, verificationId: good });
      assert.equal(h.statusCode, 200, h.body);
      assert.equal(h.json().releaseCommitId, c.json().releaseCommitId);
    });

    it('NF-10 (A4c): verification recorded BEFORE the party arrived → 403 DRIVER_VERIFICATION_REQUIRED; a verification after arrival → 200', async () => {
      const g = await newGuardian();
      const visit = await newVisit();
      const dis = disOf.get(visit)!;
      const early = await verify(visit, 1, new Date(Date.now() - 120_000).toISOString());
      await arriveOk(visit, g);
      const r = await vReserve(visit);
      const c = await rCommit(String(r.json().reservationId));
      assert.equal(c.statusCode, 200, c.body);
      const before = await snapshot();
      await rejected(await handoff(dis, visit, { verificationId: early }), 403, 'DRIVER_VERIFICATION_REQUIRED', before, 'named pre-arrival');
      await rejected(await handoff(dis, visit), 403, 'DRIVER_VERIFICATION_REQUIRED', before, 'any pre-arrival');
      await verify(visit);
      const h = await handoff(dis, visit);
      assert.equal(h.statusCode, 200, h.body);
    });

    it('NF-10 (A4b): verification taken while the guardian was the party does not authorize the delegate after a (bare Q3) QR replace → 403; fresh verification → 200', async () => {
      const g = await newGuardian();
      const visit = await newVisit();
      const dis = disOf.get(visit)!;
      await arriveOk(visit, g);
      const guardianVer = await verify(visit, 1, new Date(Date.now() - 1_000).toISOString());
      const del = await newDelegation(await newGuardian());
      await qrOk(del, visit); // Q3: bare overwrite still allowed (no reservation yet)
      const r = await dReserve(del, visit);
      const c = await dCommit(del, String(r.json().reservationId));
      assert.equal(c.statusCode, 200, c.body);
      const before = await snapshot();
      await rejected(await handoff(dis, visit, { delegationId: del, verificationId: guardianVer }), 403, 'DRIVER_VERIFICATION_REQUIRED', before, 'guardian-era verification (named)');
      await rejected(await handoff(dis, visit, { delegationId: del }), 403, 'DRIVER_VERIFICATION_REQUIRED', before, 'guardian-era verification (any)');
      await verify(visit, 1);
      const h = await handoff(dis, visit, { delegationId: del });
      assert.equal(h.statusCode, 200, h.body);
    });

    it('NF-10 order kept: no verification → DRIVER_VERIFICATION_REQUIRED before AUTHORIZATION_INVALID; verified but no commit → AUTHORIZATION_INVALID', async () => {
      const visit = await newVisit();
      const dis = disOf.get(visit)!;
      const before = await snapshot();
      await rejected(await handoff(dis, visit), 403, 'DRIVER_VERIFICATION_REQUIRED', before, 'no verification, no commit');
      await verify(visit);
      const b2 = await snapshot();
      await rejected(await handoff(dis, visit), 403, 'AUTHORIZATION_INVALID', b2, 'verification, no commit');
    });

    it('NF-10: verification on another visit never counts (named → 403 DRIVER_VERIFICATION_REQUIRED)', async () => {
      const g = await newGuardian();
      const visit = await newVisit();
      const dis = disOf.get(visit)!;
      await arriveOk(visit, g);
      const r = await vReserve(visit);
      assert.equal((await rCommit(String(r.json().reservationId))).statusCode, 200);
      const other = await newVisit([IDS.studentJordan], false);
      const otherVer = await verify(other);
      const before = await snapshot();
      await rejected(await handoff(dis, visit, { verificationId: otherVer }), 403, 'DRIVER_VERIFICATION_REQUIRED', before, 'other visit');
    });

    // ================================================================== NF-11
    it('NF-11 (R8): commit delegation C with delegation A\'s stored scoped key → 409 IDEMPOTENCY_KEY_REUSE, nothing written, A\'s ids not disclosed', async () => {
      const creator = await newGuardian();
      const visitA = await newVisit();
      const delA = await newDelegation(creator);
      await qrOk(delA, visitA);
      const rA = await dReserve(delA, visitA);
      const cA = await dCommit(delA, String(rA.json().reservationId));
      assert.equal(cA.statusCode, 200, cA.body);
      const storedKey = String((await db.get<{ idempotency_key: string }>(`SELECT idempotency_key FROM release_reservation WHERE id = ?`, [String(rA.json().reservationId)]))?.idempotency_key);
      assert.match(storedKey, /^p2088d:/);

      const visitC = await newVisit();
      const delC = await newDelegation(creator);
      await qrOk(delC, visitC);
      const rC = await dReserve(delC, visitC);
      assert.equal(rC.statusCode, 200, rC.body);
      const before = await snapshot();
      const res = await dCommit(delC, String(rC.json().reservationId), storedKey);
      await rejected(res, 409, 'IDEMPOTENCY_KEY_REUSE', before, 'foreign scoped key');
      assert.ok(!res.body.includes(delA), 'A delegation id disclosed');
      assert.ok(!res.body.includes(cA.json().releaseCommitId), 'A commit id disclosed');
      // C can still commit with its own fresh key.
      const ok = await dCommit(delC, String(rC.json().reservationId));
      assert.equal(ok.statusCode, 200, ok.body);
      assert.equal(ok.json().delegationId, delC);
    });

    it('NF-11 (R8 legacy raw key): a committed legacy reservation stored under a raw key never replays for another delegation → 409 IDEMPOTENCY_KEY_REUSE', async () => {
      const creator = await newGuardian();
      const visitA = await newVisit();
      const delA = await newDelegation(creator);
      await qrOk(delA, visitA);
      const rA = await dReserve(delA, visitA);
      const cA = await dCommit(delA, String(rA.json().reservationId));
      assert.equal(cA.statusCode, 200, cA.body);
      const rawKey = `legacy-raw-${randomUUID()}`;
      await db.run(`UPDATE release_reservation SET idempotency_key = ? WHERE id = ?`, [rawKey, String(rA.json().reservationId)]);
      const visitC = await newVisit();
      const delC = await newDelegation(creator);
      await qrOk(delC, visitC);
      const rC = await dReserve(delC, visitC);
      const before = await snapshot();
      await rejected(await dCommit(delC, String(rC.json().reservationId), rawKey), 409, 'IDEMPOTENCY_KEY_REUSE', before, 'foreign raw key');
      // Positive: the SAME delegation + reservation with that key still replays its own commit.
      const replay = await dCommit(delA, String(rA.json().reservationId), rawKey);
      assert.equal(replay.statusCode, 200, replay.body);
      assert.equal(replay.json().replay, true);
      assert.equal(replay.json().releaseCommitId, cA.json().releaseCommitId);
    });

    it('NF-11 positive: same delegation, same Idempotency-Key, same body → 200 replay with the same commit', async () => {
      const visit = await newVisit();
      const del = await newDelegation(await newGuardian());
      await qrOk(del, visit);
      const r = await dReserve(del, visit);
      const k = randomUUID();
      const c1 = await dCommit(del, String(r.json().reservationId), k);
      const c2 = await dCommit(del, String(r.json().reservationId), k);
      assert.equal(c1.statusCode, 200, c1.body);
      assert.equal(c2.statusCode, 200, c2.body);
      assert.equal(c2.json().replay, true);
      assert.equal(c2.json().releaseCommitId, c1.json().releaseCommitId);
    });
  });
}
