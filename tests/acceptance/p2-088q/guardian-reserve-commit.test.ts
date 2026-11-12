/**
 * TASK-P2-088q — independent QA oracle for the Enhanced guardian reserve/commit path (NF-1 fix).
 * Expectations come ONLY from docs/architecture/ENHANCED_GUARDIAN_RESERVE_COMMIT_PROPOSAL.md
 * (APPROVED D1–D9 option (a), Chandra Oct 16 2026 9:37 AM CT) — section refs inline as [§n] / [Dn].
 * Black-box over HTTP (app.inject); DB used only for fixtures and "nothing written" snapshots.
 * Synthetic only. RG-016 / SEC-004 / NF-1 status not changed by this file.
 * Driver: P2088Q_DRIVER=sqljs (default) | pglite | pg (throwaway via tcp-pg-harness). Unknown -> throw. No fallback.
 */
import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { openCloudDb, type DbClient } from '../../../services/cloud-api/src/db/client.js';
import { seedSyntheticFixture, SEED_SCHOOL_DATE } from '../../../services/cloud-api/src/db/seed.js';
import { IDS } from '../../../services/cloud-api/src/db/ids.js';
import { buildApp } from '../../../services/cloud-api/src/app.js';
import { headers } from '../helpers.ts';

const DRIVER = (process.env.P2088Q_DRIVER ?? 'sqljs').toLowerCase();
if (!['sqljs', 'pglite', 'pg'].includes(DRIVER)) throw new Error(`P2088Q_DRIVER=${DRIVER} refused`);
const PICKUP = IDS.userOakExceptionCover; // pickup_staff [§3 roles]
const BODIES = process.env.P2088Q_BODIES; // optional jsonl file of key response bodies

type Ctx = { db: DbClient; app: FastifyInstance; dispose?: () => Promise<void> };
let c: Ctx | undefined;
async function open(): Promise<Ctx> {
  let db: DbClient; let dispose: (() => Promise<void>) | undefined;
  if (DRIVER === 'pg') {
    process.env.CLOUD_DB_DRIVER = 'pg';
    const { openTcpPgStore } = await import('../tcp-pg-harness.ts');
    const r = await openTcpPgStore(); db = r.db; dispose = r.info.dropDatabase;
  } else if (DRIVER === 'pglite') {
    db = await openCloudDb({ driver: 'pglite', pgliteMemory: true, seed: seedSyntheticFixture });
  } else {
    db = await openCloudDb({ driver: 'sqljs', filePath: null, seed: seedSyntheticFixture });
  }
  assert.equal(db.driver, DRIVER, 'no silent driver fallback');
  const app = await buildApp(db); await app.ready();
  return (c = { db, app, dispose });
}
afterEach(async () => { if (c) { await c.app.close(); await c.db.close(); await c.dispose?.(); c = undefined; } });

async function rec(label: string, res: { statusCode: number; body: string }) {
  console.log(`[${DRIVER}] ${label} -> ${res.statusCode} ${res.body}`);
  if (BODIES) { const fs = await import('node:fs'); fs.appendFileSync(BODIES, JSON.stringify({ driver: DRIVER, label, status: res.statusCode, body: res.body }) + '\n'); }
  return res;
}
const call = (method: 'POST' | 'GET', url: string, actor: string, body?: unknown, school: string = IDS.schoolOak, idem: string = randomUUID()) =>
  c!.app.inject({ method, url, headers: headers(actor, school, idem), payload: body as object | undefined });
const reserveV = (visit: string, opts: { actor?: string; school?: string; session?: string; student?: string; extra?: object; idem?: string } = {}) =>
  call('POST', `/v1/visits/${visit}/students/${opts.student ?? IDS.studentJordan}/reserve-release`, opts.actor ?? PICKUP,
    { sessionId: opts.session ?? IDS.sessionOakEnhanced, edgeEpoch: 1, ...(opts.extra ?? {}) }, opts.school, opts.idem);
const commitR = (rid: string, opts: { actor?: string; school?: string; idem?: string } = {}) =>
  call('POST', `/v1/release-reservations/${rid}/commit-consumption`, opts.actor ?? PICKUP, {}, opts.school, opts.idem);
const arrive = (visit: string, guardian: string = IDS.userOakGuardianAvery, student: string = IDS.studentJordan) =>
  call('POST', `/v1/visits/${visit}/guardian-arrival`, PICKUP, { studentId: student, guardianUserId: guardian });
const delReserve = (del: string, visitId: string) =>
  call('POST', `/v1/delegations/${del}/reserve-release`, PICKUP,
    { studentId: IDS.studentJordan, sessionId: IDS.sessionOakEnhanced, visitId, authorizationRevision: 1, edgeEpoch: 1 });

async function snap() {
  const db = c!.db;
  const n = async (sql: string) => Number((await db.get<{ c: number }>(sql))?.c ?? 0);
  return JSON.stringify({
    reservations: await db.all('SELECT id, release_commit_id FROM release_reservation ORDER BY id'),
    delegations: await db.all('SELECT id, state, version, consumption_release_commit_id FROM delegation ORDER BY id'),
    dismissals: await db.all('SELECT id, state, version, release_commit_id FROM student_dismissal ORDER BY id'),
    party: await n('SELECT COUNT(*) AS c FROM visit_party'),
    audit: await n('SELECT COUNT(*) AS c FROM audit_event'),
    outbox: await n('SELECT COUNT(*) AS c FROM outbox_event'),
  });
}
async function refused(res: { statusCode: number; body: string; json: () => any }, status: number, codes: string[], before: string, what: string) {
  await rec(what, res);
  assert.equal(res.statusCode, status, `${what}: ${res.body}`);
  assert.ok(codes.includes(res.json().code), `${what}: code ${res.json().code} not in ${codes}`);
  for (const leak of ['synthetic-restricted-visibility', 'restrictionDetail', 'restriction_ref']) assert.ok(!res.body.includes(leak), `${what}: leak ${leak}`); // [§2.5]
  assert.equal(await snap(), before, `${what}: refusal must write nothing`);
}
/** Fresh Enhanced visit carrying Jordan; Jordan's Enhanced dismissal bound to it (fixture). */
async function visit(opts: { session?: string; school?: string; student?: string } = {}) {
  const id = randomUUID(); const db = c!.db; const student = opts.student ?? IDS.studentJordan;
  await db.run(`INSERT INTO vehicle_visit (id, tenant_id, school_id, session_id, lane_id, vehicle_id, family_id, state, version)
    VALUES (?, ?, ?, ?, 'L1', NULL, NULL, 'queued', 1)`, [id, IDS.tenant, opts.school ?? IDS.schoolOak, opts.session ?? IDS.sessionOakEnhanced]);
  await db.run('INSERT INTO visit_student (visit_id, student_id) VALUES (?, ?)', [id, student]);
  await db.run('UPDATE student_dismissal SET visit_id = ? WHERE session_id = ? AND student_id = ?', [id, opts.session ?? IDS.sessionOakEnhanced, student]);
  return id;
}
async function delegationWithQr(creator: string = IDS.userOakGuardianAvery) {
  const del = randomUUID(); const token = `p2088q-qr-${randomUUID()}`; const now = Date.now();
  await c!.db.run(`INSERT INTO delegation (id, tenant_id, school_id, student_id, delegate_name, delegate_contact, school_date,
      window_start, window_end, creator_user_id, authorization_revision, state, version)
    VALUES (?, ?, ?, ?, 'P2-088q Synthetic Delegate', '+15555550888', ?, ?, ?, ?, 1, 'active', 1)`,
  [del, IDS.tenant, IDS.schoolOak, IDS.studentJordan, SEED_SCHOOL_DATE, new Date(now - 3600e3).toISOString(), new Date(now + 7 * 864e5).toISOString(), creator]);
  await c!.db.run('INSERT INTO qr_presentation (id, delegation_id, nonce_hash, expires_at, key_version) VALUES (?, ?, ?, ?, 1)',
    [randomUUID(), del, createHash('sha256').update(token).digest('hex'), '2099-01-01T00:00:00.000Z']);
  return { del, token };
}
async function restrictAvery() { // fixture: give Avery->Jordan the same restriction shape as seeded Casey
  const col = DRIVER === 'sqljs' ? 'permissions_json' : 'permissions';
  const casey = await c!.db.get<Record<string, unknown>>(`SELECT ${col} AS p, restriction_ref AS r FROM guardian_student_relationship WHERE id = ?`, [IDS.relCaseyJordan]);
  await c!.db.run(`UPDATE guardian_student_relationship SET ${col} = ?, restriction_ref = ? WHERE id = ?`,
    [typeof casey!.p === 'string' || DRIVER === 'sqljs' ? casey!.p : JSON.stringify(casey!.p), casey!.r, IDS.relAveryJordan]);
}
async function verification(visitId: string) {
  // Recorded decisions5/12, P2-120a§8: valid guardian-bound server verification, not free text.
  const r=await call('POST',`/v1/visits/${visitId}/driver-verifications`,IDS.userOakVerifier,
    {expectedVersion:1,driverPersonId:IDS.userOakGuardianAvery,approvedMethod:'staff_visual_id_check',authorizationRevision:1});
  assert.equal(r.statusCode,201,r.body);
  assert.equal((await c!.db.get<{person_ref:string}>('SELECT person_ref FROM driver_verification WHERE id=?',[r.json().verificationId]))?.person_ref,IDS.userOakGuardianAvery);
  return r.json().verificationId as string;
}
async function handoff(visitId: string, extra: {verificationId?:string} = {}) {
  const d = await c!.db.get<{ version: number }>('SELECT version FROM student_dismissal WHERE id = ?', [IDS.dismissalJordanEnhanced]);
  return call('POST', `/v1/dismissals/${IDS.dismissalJordanEnhanced}/handoff`, PICKUP,
    { expectedVersion: Number(d!.version), visitId, verificationId: extra.verificationId ?? await verification(visitId), ...extra });
}

describe(`P2-088q guardian reserve/commit (${DRIVER})`, { concurrency: 1 }, () => {
  it('Q1 happy path [D1a,D2a,§5,D7a,D8a]: arrival -> visit reserve -> commit -> handoff 200; no delegation consumed', async () => {
    await open(); const v = await visit();
    assert.equal((await rec('Q1 arrival', await arrive(v))).statusCode, 200);
    const delsBefore = JSON.stringify(await c!.db.all('SELECT id, state, version FROM delegation ORDER BY id'));
    // authorizationRevision sent as 7: Architect answer B (relayed, evidence/handoffs/TASK-P2-088.md "Round 2")
    // says guardian rows always store 0 and ignore the request value. §5 alone leaves it undefined.
    const r = await rec('Q1 reserve', await reserveV(v, { extra: { authorizationRevision: 7 } }));
    assert.equal(r.statusCode, 200, r.body);
    const rb = r.json();
    for (const k of ['reservationId', 'partyType', 'delegationId', 'studentId', 'visitId', 'sessionId', 'edgeEpoch', 'expiresAt', 'releaseCommitId', 'replay']) assert.ok(k in rb, `reserve key ${k} [§5]`);
    assert.deepEqual([rb.partyType, rb.delegationId, rb.studentId, rb.visitId, rb.sessionId, rb.releaseCommitId, rb.replay],
      ['guardian', null, IDS.studentJordan, v, IDS.sessionOakEnhanced, null, false]);
    assert.ok(!('guardianUserId' in rb) && !r.body.includes(IDS.userOakGuardianAvery), 'D7a: guardian identity not echoed');
    // §5 expiresAt; repo contract convention is RFC 3339 date-time (as on the delegation-route reserve).
    assert.match(String(rb.expiresAt), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/, `expiresAt must be ISO 8601 UTC: ${rb.expiresAt}`);
    const rev = await c!.db.get<{ r: number }>('SELECT authorization_revision AS r FROM release_reservation WHERE id = ?', [rb.reservationId]);
    assert.equal(Number(rev?.r), 0, 'Architect answer B: guardian reservation authorization_revision = 0');
    const k = randomUUID();
    const cm = await rec('Q1 commit', await commitR(rb.reservationId, { idem: k }));
    assert.equal(cm.statusCode, 200, cm.body);
    const cb = cm.json();
    for (const key of ['releaseCommitId', 'reservationId', 'partyType', 'delegationId', 'studentId', 'visitId', 'delegationState', 'replay', 'staffAlertRecommended']) assert.ok(key in cb, `commit key ${key} [§5]`);
    assert.ok(cb.releaseCommitId);
    assert.deepEqual([cb.reservationId, cb.partyType, cb.delegationId, cb.delegationState, cb.replay], [rb.reservationId, 'guardian', null, null, false]);
    assert.ok(!('guardianUserId' in cb), 'D7a');
    assert.equal(JSON.stringify(await c!.db.all('SELECT id, state, version FROM delegation ORDER BY id')), delsBefore, '§4: guardian path consumes no grant');
    const audits = await c!.db.all<{ action: string }>("SELECT action FROM audit_event WHERE action IN ('release.reserve','release.commit')");
    assert.ok(audits.some((a) => a.action === 'release.reserve') && audits.some((a) => a.action === 'release.commit'), 'D8a / §8 audit rows');
    const h = await rec('Q1 handoff', await handoff(v));
    assert.equal(h.statusCode, 200, `§5: handoff finds a committed guardian reservation: ${h.body}`);
  });

  it('Q2 idempotency / double commit [§7, invariant 3]: replay same key; new key 409; second reservation commit 409; reserve after commit 409', async () => {
    await open(); const v = await visit(); await arrive(v);
    const rk = randomUUID();
    const r = (await rec('Q2 reserve first', await reserveV(v, { idem: rk }))).json();
    assert.equal(r.replay, false);
    const rr = await rec('Q2 reserve replay same key', await reserveV(v, { idem: rk }));
    assert.equal(rr.statusCode, 200, rr.body); assert.equal(rr.json().reservationId, r.reservationId); assert.equal(rr.json().replay, true, '§5 replay flag');
    const k = randomUUID();
    const c1 = (await commitR(r.reservationId, { idem: k })).json();
    assert.equal(c1.replay, false);
    const rp = await rec('Q2 commit replay same key', await commitR(r.reservationId, { idem: k }));
    assert.equal(rp.statusCode, 200, rp.body);
    assert.equal(rp.json().releaseCommitId, c1.releaseCommitId); assert.equal(rp.json().replay, true);
    let before = await snap();
    await refused(await commitR(r.reservationId), 409, ['ALREADY_CONSUMED'], before, 'Q2 commit new key');
    before = await snap();
    const r2 = await rec('Q2 reserve after commit', await reserveV(v));
    if (r2.statusCode === 200) { // §6 does not say whether reserve itself refuses; commit must (§7)
      const before2 = await snap();
      await refused(await commitR(r2.json().reservationId), 409, ['ALREADY_CONSUMED'], before2, 'Q2 commit second reservation');
    } else {
      assert.equal(r2.statusCode, 409, r2.body); assert.equal(r2.json().code, 'ALREADY_CONSUMED', '§6 already committed');
      assert.equal(await snap(), before);
    }
    assert.equal(Number((await c!.db.get<{ c: number }>('SELECT COUNT(*) AS c FROM release_reservation WHERE visit_id = ? AND release_commit_id IS NOT NULL', [v]))?.c), 1, 'one committed consumption');
  });

  it('Q3 delegation-route denial [§9 NF-1, D4a, D5a]: guardian arrival cannot spend an unrelated delegate grant', async () => {
    await open(); const v = await visit(); await arrive(v);
    const { del } = await delegationWithQr(IDS.userOakGuardianCasey); // grant by another party, never QR-presented
    const before = await snap();
    await refused(await delReserve(del, v), 409, ['VISIT_MISMATCH'], before, 'Q3 delegation reserve on guardian visit');
    // guardian reservation cannot be committed through a delegation route either
    const r = (await reserveV(v)).json(); const b2 = await snap();
    const dc = await rec('Q3 delegation commit with guardian reservation', await call('POST', `/v1/delegations/${del}/commit-consumption`, PICKUP, { reservationId: r.reservationId }));
    // AMB-2 decided by Architect P2-088c (evidence/handoffs/TASK-P2-088c.md "QA P2-088q ambiguities", ba2c85f;
    // openapi commitDelegationConsumption 409): 409 DELEGATION_MISMATCH.
    assert.equal(dc.statusCode, 409, dc.body);
    assert.equal(dc.json().code, 'DELEGATION_MISMATCH', dc.body);
    assert.equal(await snap(), b2, 'nothing written');
    assert.equal((await c!.db.get<{ state: string }>('SELECT state FROM delegation WHERE id = ?', [del]))?.state, 'active');
  });

  it('Q4 delegate party on the party-neutral route [§3 R-A, §9]: QR-recorded delegate reserves + commits; grant consumed', async () => {
    await open(); const { del, token } = await delegationWithQr(); const v = await visit();
    const q = await call('POST', '/v1/qr-presentations/validate', IDS.userOakVerifier, { opaqueToken: token, visitId: v });
    assert.equal(q.statusCode, 200, q.body); assert.equal(q.json().valid, true, q.body);
    const r = await rec('Q4 reserve delegate', await reserveV(v));
    assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().partyType, 'delegate'); assert.equal(r.json().delegationId, del);
    const cm = await rec('Q4 commit delegate', await commitR(r.json().reservationId));
    assert.equal(cm.statusCode, 200, cm.body); assert.equal(cm.json().delegationState, 'consumed'); assert.equal(cm.json().delegationId, del);
  });

  it('Q5 cross-school / other session [§6]', async () => {
    await open(); const v = await visit(); await arrive(v);
    let before = await snap();
    // AMB-3 decided by Architect P2-088c (TASK-P2-088c.md, ba2c85f; openapi reserveVisitRelease 404):
    // another school's session/visit -> opaque 404 NOT_FOUND; 403 CROSS_SCHOOL_DENIED is only the
    // X-School-Id membership check (runs first).
    await refused(await reserveV(v, { actor: IDS.userPineRcc, school: IDS.schoolPine }), 404, ['NOT_FOUND'], before, 'Q5 Pine actor reserve Oak visit');
    before = await snap();
    await refused(await reserveV(v, { actor: PICKUP, school: IDS.schoolPine }), 403, ['CROSS_SCHOOL_DENIED'], before, 'Q5 Oak actor under Pine scope');
    const other = randomUUID();
    await c!.db.run(`INSERT INTO dismissal_session (id, tenant_id, school_id, school_date, mode, policy_revision, status, version)
      VALUES (?, ?, ?, ?, 'ENHANCED_SECURITY', 1, 'active', 1)`, [other, IDS.tenant, IDS.schoolOak, new Date(Date.parse(SEED_SCHOOL_DATE+'T12:00:00Z')+86400000).toISOString().slice(0,10)]);
    before = await snap();
    await refused(await reserveV(v, { session: other }), 409, ['VISIT_SESSION_MISMATCH'], before, 'Q5 visit in another session');
    const r = (await reserveV(v)).json(); before = await snap();
    const pc = await rec('Q5 Pine actor commit Oak reservation', await commitR(r.reservationId, { actor: IDS.userPineRcc, school: IDS.schoolPine }));
    // Same opaque convention (AMB-3) on commitReservation: 404 RESERVATION_UNKNOWN (openapi P2-088c).
    assert.equal(pc.statusCode, 404, pc.body);
    assert.equal(pc.json().code, 'RESERVATION_UNKNOWN', pc.body);
    assert.equal(await snap(), before);
  });

  it('Q6 ineligible actors and parties [§3 roles, §6, §5 additionalProperties:false]', async () => {
    await open(); const v = await visit();
    let before = await snap();
    await refused(await reserveV(v), 409, ['VISIT_MISMATCH'], before, 'Q6 no arriving party');
    await arrive(v);
    for (const actor of [IDS.userOakTeacher, IDS.userOakAdmin, IDS.userOakGuardianAvery]) {
      before = await snap();
      await refused(await reserveV(v, { actor }), 403, ['ROLE_DENIED'], before, `Q6 role ${actor.slice(-3)} reserve`);
    }
    const r = (await reserveV(v)).json();
    for (const actor of [IDS.userOakTeacher, IDS.userOakGuardianAvery]) {
      before = await snap();
      await refused(await commitR(r.reservationId, { actor }), 403, ['ROLE_DENIED'], before, `Q6 role ${actor.slice(-3)} commit`);
    }
    before = await snap();
    await refused(await reserveV(v, { extra: { guardianUserId: IDS.userOakGuardianCasey } }), 422, ['VALIDATION'], before, 'Q6 client-chosen party');
    before = await snap();
    await refused(await commitR(randomUUID()), 404, ['RESERVATION_UNKNOWN'], before, 'Q6 unknown reservation');
  });

  it('Q7 restricted guardian [§6, §7 restriction mid-flow, D3a, D9a]', async () => {
    await open();
    // (a) restricted party recorded (fixture; arrival itself refuses Casey) -> reserve 409 VISIT_MISMATCH
    const va = await visit();
    await c!.db.run(`INSERT INTO visit_party (id, tenant_id, school_id, visit_id, student_id, guardian_user_id, delegation_id, recorded_at, actor_id)
      VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?)`, [randomUUID(), IDS.tenant, IDS.schoolOak, va, IDS.studentJordan, IDS.userOakGuardianCasey, new Date().toISOString(), PICKUP]);
    let before = await snap();
    await refused(await reserveV(va), 409, ['VISIT_MISMATCH'], before, 'Q7a restricted party reserve');
    // (b) restricted between reserve and commit -> commit 409 VISIT_MISMATCH, nothing written
    const vb = await visit(); await arrive(vb);
    const rb = (await reserveV(vb)).json();
    await restrictAvery(); before = await snap();
    await refused(await commitR(rb.reservationId), 409, ['VISIT_MISMATCH'], before, 'Q7b restricted before commit');
  });

  it('Q8 restricted after commit [D3a, D9a]: handoff 403 AUTHORIZATION_INVALID; committed reservation kept', async () => {
    await open(); const v = await visit(); await arrive(v);
    const r = (await reserveV(v)).json(); const cm = (await commitR(r.reservationId)).json();
    const verificationId=await verification(v); // legitimate pre-restriction proof; eligibility must still be checked at handoff
    await restrictAvery();
    const before = await snap();
    const h = await rec('Q8 handoff after restriction', await handoff(v,{verificationId}));
    assert.equal(h.statusCode, 403, h.body); assert.equal(h.json().code, 'AUTHORIZATION_INVALID');
    const after = JSON.parse(await snap()); const b = JSON.parse(before);
    assert.deepEqual(after.dismissals, b.dismissals, 'dismissal unchanged');
    assert.ok(after.reservations.some((x: any) => x.release_commit_id === cm.releaseCommitId), 'D9a: committed reservation not voided');
  });

  // Q9 concurrent commit race. Source: proposal §7 "Races" (commit serialized by the partial unique index on
  // committed (session, student, visit); "the loser gets 409 ALREADY_CONSUMED, writes nothing, and a delegate
  // grant is not consumed"; "Also addresses the low R1-j pg mis-code (losing commit should be ALREADY_CONSUMED,
  // not VISIT_MISMATCH)") + Security P2-088s NF-4 fix as relayed by Coordinator for Backend tip 79dcd0e.
  for (const path of ['guardian', 'delegate'] as const) {
    it(`Q9-${path} concurrent commit race: exactly one 200, loser 409 ALREADY_CONSUMED [§7, NF-4]`, async () => {
      await open(); let del: string | undefined; const v = await visit();
      if (path === 'guardian') await arrive(v);
      else {
        const q = await delegationWithQr(); del = q.del;
        const val = await call('POST', '/v1/qr-presentations/validate', IDS.userOakVerifier, { opaqueToken: q.token, visitId: v });
        assert.equal(val.json().valid, true, val.body);
      }
      const resv = async () => {
        const res = path === 'guardian' ? await reserveV(v) : await delReserve(del!, v);
        assert.equal(res.statusCode, 200, res.body); return res.json().reservationId as string;
      };
      const [a, b] = [await resv(), await resv()];
      const commit = (rid: string) => path === 'guardian' ? commitR(rid)
        : call('POST', `/v1/delegations/${del}/commit-consumption`, PICKUP, { reservationId: rid });
      const res = await Promise.all([commit(a), commit(b)]);
      for (const [n, x] of res.entries()) await rec(`Q9-${path} commit ${n}`, x);
      const codes = res.map((x) => x.statusCode).sort();
      assert.deepEqual(codes, [200, 409], res.map((x) => x.body).join(' | '));
      assert.equal(res.find((x) => x.statusCode === 409)!.json().code, 'ALREADY_CONSUMED');
      const winner = res.find((x) => x.statusCode === 200)!.json();
      assert.equal(Number((await c!.db.get<{ c: number }>('SELECT COUNT(*) AS c FROM release_reservation WHERE visit_id = ? AND release_commit_id IS NOT NULL', [v]))?.c), 1);
      if (del) {
        const d = await c!.db.get<{ state: string; x: string }>('SELECT state, consumption_release_commit_id AS x FROM delegation WHERE id = ?', [del]);
        assert.equal(d?.state, 'consumed'); assert.equal(d?.x, winner.releaseCommitId, 'grant consumed exactly once, by the winner');
      }
    });
  }

  // Q10 delegation-route same-key replay [§5 `replay` field, §7 "Idempotency-Key replay returns the original
  // commit"; Coordinator UPDATE 3: delegation replays return replay:true at tip 3487425].
  it('Q10 delegation route same-key replays: reserve + commit return replay:true with the original ids', async () => {
    await open(); const { del, token } = await delegationWithQr(); const v = await visit();
    const val = await call('POST', '/v1/qr-presentations/validate', IDS.userOakVerifier, { opaqueToken: token, visitId: v });
    assert.equal(val.json().valid, true, val.body);
    const body = { studentId: IDS.studentJordan, sessionId: IDS.sessionOakEnhanced, visitId: v, authorizationRevision: 1, edgeEpoch: 1 };
    const rk = randomUUID();
    const r1 = await rec('Q10 delegation reserve', await call('POST', `/v1/delegations/${del}/reserve-release`, PICKUP, body, IDS.schoolOak, rk));
    assert.equal(r1.statusCode, 200, r1.body); assert.equal(r1.json().replay ?? false, false);
    const r2 = await rec('Q10 delegation reserve replay', await call('POST', `/v1/delegations/${del}/reserve-release`, PICKUP, body, IDS.schoolOak, rk));
    assert.equal(r2.statusCode, 200, r2.body); assert.equal(r2.json().reservationId, r1.json().reservationId); assert.equal(r2.json().replay, true);
    const ck = randomUUID(); const cb = { reservationId: r1.json().reservationId };
    const c1 = await rec('Q10 delegation commit', await call('POST', `/v1/delegations/${del}/commit-consumption`, PICKUP, cb, IDS.schoolOak, ck));
    assert.equal(c1.statusCode, 200, c1.body); assert.equal(c1.json().replay ?? false, false);
    const c2 = await rec('Q10 delegation commit replay', await call('POST', `/v1/delegations/${del}/commit-consumption`, PICKUP, cb, IDS.schoolOak, ck));
    assert.equal(c2.statusCode, 200, c2.body); assert.equal(c2.json().releaseCommitId, c1.json().releaseCommitId); assert.equal(c2.json().replay, true);
  });
});
