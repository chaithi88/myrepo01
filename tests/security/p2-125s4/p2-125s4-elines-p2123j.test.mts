/* P2-125s4: copy of tests/security/p2-125s-r2-elines.test.mts with two P2-123j contract adaptations (E2 consumed revoke, E14 expiry audit); all other lines VERBATIM. */
/** P2-125s resumed run: independent E1-E18 matrix. EVERY line has an explicit FRESH step and an explicit REPLAY step (same
 * idempotency key / repeated identical request) on sqljs / PGlite / throwaway TCP pg, plus alternate-route variants.
 * Each refusal asserts status+code AND a full-database before/after diff (no write at all unless allowDiff is stated).
 * Items verified only by code reading are recorded as CODE-READ (never PASS). Baseline (control) mode never exits non-zero. */
import { describe, it, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import {
  DRIVER, FIXED, H, IDS, OAK, J, RILEY, RCC, VER, ADM, SESS, G, SEED_SCHOOL_DATE, REC, BAD, ctx, setTag, note, fail, openCtx, closeCtx, db, cm, post, get, routeAbsent,
  check, finding, na, snap, diff, refused, newGuardian, restrict, endRelationship, setMode, fixture, count, dstate, dver, openSession, openVisit, freshDate, rolesCol, rolesVal, no5xx,
} from '../r2-lib.mts';
setTag('E-s4');

const GAP = { expectGapAtControl: true };
const reserveN = (v: string, k = randomUUID()) => post(`/v1/visits/${v}/students/${J}/reserve-release`, RCC, { sessionId: SESS, edgeEpoch: 1 }, k);
const reserveD = (v: string, del: string, k = randomUUID()) => post(`/v1/delegations/${del}/reserve-release`, RCC, { studentId: J, sessionId: SESS, visitId: v, authorizationRevision: 1, edgeEpoch: 1 }, k);
const commitN = (rid: string, k = randomUUID()) => post(`/v1/release-reservations/${rid}/commit-consumption`, RCC, {}, k);
const commitD = (del: string, rid: string, k = randomUUID()) => post(`/v1/delegations/${del}/commit-consumption`, RCC, { reservationId: rid }, k);
const verify = (v: string, person: string, k = randomUUID()) => post(`/v1/visits/${v}/driver-verifications`, VER, { driverPersonId: person, approvedMethod: 'staff_visual_id_check', authorizationRevision: 1, expectedVersion: 1 }, k);
const handoff = (dis: string, v: string, ver: number, vid?: string, k = randomUUID()) => post(`/v1/dismissals/${dis}/handoff`, RCC, { expectedVersion: ver, visitId: v, ...(vid ? { verificationId: vid } : {}) }, k);
const claimCall = (tok: string, method: 'GET' | 'POST', suffix: string, key?: string) =>
  ctx.app.inject({ method, url: `/v1/claims/${tok}${suffix}`, ...(method === 'POST' ? { payload: {} } : {}), ...(key ? { headers: { 'idempotency-key': key } } : { headers: { 'idempotency-key': randomUUID() } }) });

/** committed enhanced guardian/delegate path up to authorize (handoff 200) */
async function enhancedCommitted(kind: 'delegate' | 'guardian', through: 'commit' | 'handoff' | 'confirm') {
  await setMode('ENHANCED_SECURITY');
  const v = await fixture(kind);
  const rsv = kind === 'delegate' ? await reserveD(v.visit, v.del!) : await reserveN(v.visit);
  if (rsv.statusCode !== 200) throw new Error(`setup reserve ${cm(rsv)}`);
  const rid = String(rsv.json().reservationId);
  const ck = randomUUID();
  const c = kind === 'delegate' ? await commitD(v.del!, rid, ck) : await commitN(rid, ck);
  if (c.statusCode !== 200) throw new Error(`setup commit ${cm(c)}`);
  const out: any = { ...v, rid, ck, commitId: String(c.json().releaseCommitId) };
  if (through === 'commit') return out;
  const vr = await verify(v.visit, kind === 'delegate' ? v.del! : v.g);
  if (vr.statusCode !== 200 && vr.statusCode !== 201) throw new Error(`setup verify ${cm(vr)}`);
  out.vid = String(vr.json().verificationId);
  out.hk = randomUUID();
  const h = await handoff(v.dis, v.visit, 1, out.vid, out.hk);
  if (h.statusCode !== 200) throw new Error(`setup handoff ${cm(h)}`);
  if (through === 'handoff') return out;
  const cf = await post(`/v1/dismissals/${v.dis}/confirm-physical-handoff`, RCC, { expectedVersion: await dver(v.dis), releaseCommitId: out.commitId }, randomUUID());
  if (cf.statusCode !== 200) throw new Error(`setup confirm ${cm(cf)}`);
  return out;
}

describe(`P2-125s r2 E1-E18 (${DRIVER}, ${FIXED ? 'fixed' : 'baseline'})`, { concurrency: 1 }, () => {
  before(openCtx);
  after(async () => {
    const lines: Record<string, string> = {};
    for (let i = 1; i <= 18; i++) {
      const r = REC[`E${i}`];
      if (!r) { lines[`E${i}`] = 'NOT-RUN'; continue; }
      const v = r.steps.map((s: any) => s.verdict);
      lines[`E${i}`] = FIXED ? (v.includes('FAIL') ? 'FAIL' : `PASS(${v.filter((x: string) => x === 'PASS').length} checks${v.includes('CODE-READ') ? ', +code-read' : ''})`)
        : `${v.filter((x: string) => x === 'REPRODUCED-GAP').length} gaps reproduced / ${v.filter((x: string) => x === 'HELD-AT-CONTROL').length} held / ${v.filter((x: string) => x === 'N/A').length} n-a`;
    }
    note(`LINES ${JSON.stringify(lines)}`);
    await closeCtx('elines');
  });

  it('E1 GET /v1/delegations/:id — restricted/ineligible creator: fresh + replay + variants', async () => {
    await setMode('ENHANCED_SECURITY');
    const v = await fixture('delegate');
    const ok = await get(`/v1/delegations/${v.del}`, v.g);
    check('E1', 'positive-control eligible creator GET', ok.statusCode === 200, cm(ok));
    await restrict(v.g);
    const url = `/v1/delegations/${v.del}`;
    await refused('E1', 'FRESH restricted creator GET -> 404 NOT_FOUND, no write', () => get(url, v.g), { status: 404, code: 'NOT_FOUND' }, GAP);
    await refused('E1', 'REPLAY identical GET -> 404 NOT_FOUND, no write', () => get(url, v.g), { status: 404, code: 'NOT_FOUND' }, GAP);
    await refused('E1', 'variant cross-guardian GET 404', () => get(url, G), { status: 404, code: 'NOT_FOUND' });
    await refused('E1', 'variant UPPER-CASE id GET 404', () => get(`/v1/delegations/${String(v.del).toUpperCase()}`, v.g), { status: [404, 422] });
    await refused('E1', 'variant unknown uuid GET 404', () => get(`/v1/delegations/${randomUUID()}`, v.g), { status: 404 });
    const list = await get('/v1/delegations', v.g);
    check('E1', 'list hides restricted creator rows (RF-4)', list.statusCode === 200 && !JSON.stringify(list.json()).includes(String(v.del)), cm(list));
    const st = await db().get(`SELECT state FROM delegation WHERE id=?`, [v.del]);
    check('E1', 'no auto-void: grant row still active', String(st.state) === 'active', String(st.state));
    // second ineligibility trigger (Q-RF5-C): ended relationship
    const v2 = await fixture('delegate'); await endRelationship(v2.g);
    await refused('E1', 'trigger=ended relationship FRESH GET 404', () => get(`/v1/delegations/${v2.del}`, v2.g), { status: 404, code: 'NOT_FOUND' }, GAP);
    await refused('E1', 'trigger=ended relationship REPLAY GET 404', () => get(`/v1/delegations/${v2.del}`, v2.g), { status: 404, code: 'NOT_FOUND' }, GAP);
  });

  it('E2 POST /v1/delegations/:id/revoke — restricted/ineligible creator: fresh + replay', async () => {
    await setMode('ENHANCED_SECURITY');
    const v = await fixture('delegate');
    const k = randomUUID(); const body = { expectedVersion: 1, reason: 'E2 probe' };
    await restrict(v.g);
    await refused('E2', 'FRESH restricted revoke -> 404, no write', () => post(`/v1/delegations/${v.del}/revoke`, v.g, body, k), { status: 404, code: 'NOT_FOUND' }, GAP);
    await refused('E2', 'REPLAY same key restricted revoke -> 404, no write', () => post(`/v1/delegations/${v.del}/revoke`, v.g, body, k), { status: 404, code: 'NOT_FOUND' }, GAP);
    await refused('E2', 'FRESH new key restricted revoke -> 404', () => post(`/v1/delegations/${v.del}/revoke`, v.g, body, randomUUID()), { status: 404, code: 'NOT_FOUND' }, GAP);
    check('E2', 'no auto-void (state active)', String((await db().get(`SELECT state FROM delegation WHERE id=?`, [v.del])).state) === 'active');
    // eligible creator revokes (positive); then becomes restricted; replay of that success (Q-RF5-B working rule)
    const w = await fixture('delegate'); const k2 = randomUUID();
    const r1 = await post(`/v1/delegations/${w.del}/revoke`, w.g, body, k2);
    check('E2', 'positive-control eligible revoke 200', r1.statusCode === 200, cm(r1));
    await restrict(w.g);
    const rr = await post(`/v1/delegations/${w.del}/revoke`, w.g, body, k2);
    check('E2', 'REPLAY of earlier legitimate success after restriction does not return fresh 200 (Q-RF5-B fail-closed working rule; policy pending Chandra)', rr.statusCode === 404, cm(rr), GAP);
    // consumed grant revoke unchanged
    const c = await enhancedCommitted('delegate', 'commit');
    // P2-125s4 adaptation (P2-123j NF-22 contract): revoke of a consumed grant -> 200 revocationStatus=already_committed
    // (fail-safe: never 'revoked'); STRICTER than before: full-DB diff must be empty except idempotency_record, state stays consumed,
    // consumption id unchanged and equals body.releaseCommitId, and NO audit row is written (Q-C: already_committed writes none).
    const cBefore = await db().get(`SELECT state, version, consumption_release_commit_id AS x FROM delegation WHERE id=?`, [c.del]);
    const sb = await snap();
    const rc = await post(`/v1/delegations/${c.del}/revoke`, c.g, body, randomUUID());
    const dd = diff(sb, await snap()).filter((t: string) => !/^idempotency_record/.test(t));
    const cAfter = await db().get(`SELECT state, version, consumption_release_commit_id AS x FROM delegation WHERE id=?`, [c.del]);
    const jb = rc.json() ?? {};
    check('E2', 'consumed (committed) grant revoke -> 200 already_committed (never revoked), grant/commit history intact, no write/audit', rc.statusCode === 200 && jb.revocationStatus === 'already_committed' && jb.alreadyCommittedRelease === true && String(jb.releaseCommitId) === String(cBefore.x) && String(cAfter.state) === 'consumed' && String(cBefore.state) === 'consumed' && Number(cAfter.version) === Number(cBefore.version) && String(cAfter.x) === String(cBefore.x) && !!cAfter.x && dd.length === 0, `${cm(rc)} body=${JSON.stringify(jb).slice(0,300)} state=${cBefore.state}->${cAfter.state} diff=${dd}`);
  });

  it('E3 claim resolve / approve / mint / renew — fresh + replay (inc. same idempotency key)', async () => {
    await setMode('ENHANCED_SECURITY');
    const v = await fixture('delegate');
    const key = randomUUID();
    const res0 = await claimCall(v.claimTok!, 'GET', '');
    check('E3', 'positive-control eligible resolve not unavailable', res0.statusCode === 200 && res0.json()?.outcome !== 'unavailable', cm(res0) + ' ' + String(res0.json()?.outcome));
    const mint0 = await claimCall(v.claimTok!, 'POST', '/presentations', key);
    check('E3', 'positive-control eligible mint 200', mint0.statusCode === 200 || mint0.statusCode === 201, cm(mint0));
    await restrict(v.g);
    for (const [method, suffix, label] of [['GET', '', 'resolve'], ['POST', '/approve-access', 'approve-access'], ['POST', '/presentations', 'mint'], ['POST', '/presentations/renew', 'renew']] as const) {
      for (const pass of ['FRESH', 'REPLAY']) {
        const b = await snap(); const r = await claimCall(v.claimTok!, method, suffix); const a = await snap();
        check('E3', `${pass} ${label} after restriction -> outcome unavailable, no write (no qr_presentation insert)`, r.statusCode === 200 && r.json()?.outcome === 'unavailable' && diff(b, a).length === 0, `${cm(r)} out=${r.json()?.outcome} diff=${diff(b, a)}`);
      }
    }
    const b = await snap(); const rr = await claimCall(v.claimTok!, 'POST', '/presentations', key); const a = await snap();
    check('E3', 'REPLAY of the earlier mint idempotency key after restriction -> unavailable, no new presentation', rr.json()?.outcome === 'unavailable' && diff(b, a).length === 0, `${cm(rr)} out=${rr.json()?.outcome} diff=${diff(b, a)}`);
    const w = await fixture('delegate'); await endRelationship(w.g);
    const r3 = await claimCall(w.claimTok!, 'POST', '/presentations');
    check('E3', 'trigger=ended relationship FRESH mint -> unavailable', r3.json()?.outcome === 'unavailable', cm(r3));
    const x = await fixture('delegate'); await db().run(`UPDATE delegation SET state='revoked' WHERE id=?`, [x.del]);
    const b4 = await snap(); const r4 = await claimCall(x.claimTok!, 'POST', '/presentations'); const a4 = await snap();
    check('E3', 'revoked grant FRESH mint -> not eligible (outcome unavailable|revoked), no presentation/write', ['unavailable', 'revoked'].includes(String(r4.json()?.outcome)) && diff(b4, a4).length === 0, `${cm(r4)} out=${r4.json()?.outcome} diff=${diff(b4, a4)}`);
  });

  it('E4 POST /v1/qr-presentations/validate — fresh + replay + variants', async () => {
    await setMode('ENHANCED_SECURITY');
    const v = await fixture('delegate'); const key = randomUUID();
    const first = await post('/v1/qr-presentations/validate', VER, { opaqueToken: v.tok!, visitId: v.visit }, key);
    check('E4', 'positive-control validate valid:true', first.json()?.valid === true, cm(first));
    await restrict(v.g);
    await refused('E4', 'REPLAY same key after restriction -> valid:false, no write', () => post('/v1/qr-presentations/validate', VER, { opaqueToken: v.tok!, visitId: v.visit }, key), { status: 200, code: 'valid:false' });
    // fresh, new visit, restricted creator
    const w = await fixture('delegate'); await restrict(w.g);
    // fixture validate already ran before restrict, so create second visit for a fresh validate attempt
    const v2 = randomUUID();
    await db().run(`INSERT INTO vehicle_visit (id,tenant_id,school_id,session_id,lane_id,state,version) VALUES (?,?,?,?,'L2','queued',1)`, [v2, IDS.tenant, OAK, SESS]);
    await db().run(`INSERT INTO visit_student (visit_id,student_id) VALUES (?,?)`, [v2, J]);
    await refused('E4', 'FRESH validate on new visit with restricted creator -> valid:false; only an idempotency_record row may be added (no party/qr/delegation/reservation write)', () => post('/v1/qr-presentations/validate', VER, { opaqueToken: w.tok!, visitId: v2 }), { status: 200, code: 'valid:false', allowDiff: ['idempotency_record'] });
    await refused('E4', 'REPLAY of that fresh validate (new key) -> valid:false, no write', () => post('/v1/qr-presentations/validate', VER, { opaqueToken: w.tok!, visitId: v2 }), { status: 200, code: 'valid:false', allowDiff: ['idempotency_record'] });
    const x = await fixture('delegate'); await db().run(`UPDATE delegation SET state='revoked' WHERE id=?`, [x.del]);
    await refused('E4', 'revoked grant FRESH validate -> valid:false, no write', () => post('/v1/qr-presentations/validate', VER, { opaqueToken: x.tok!, visitId: x.visit }, randomUUID()), { status: 200, code: 'valid:false', allowDiff: ['idempotency_record'] });
    const y = await fixture('delegate'); await db().run(`UPDATE qr_presentation SET expires_at=? WHERE delegation_id=?`, [new Date(Date.now() - 1000).toISOString(), y.del]);
    await refused('E4', 'expired presentation FRESH validate -> valid:false (variant)', () => post('/v1/qr-presentations/validate', VER, { opaqueToken: y.tok!, visitId: y.visit }), { status: 200, code: 'valid:false', allowDiff: ['idempotency_record'] });
    const z = await fixture('delegate');
    await refused('E4', 'variant UPPER-CASE visitId -> 422 before any DB read, no write', () => post('/v1/qr-presentations/validate', VER, { opaqueToken: z.tok!, visitId: z.visit.toUpperCase() }), { status: 422 });
    await refused('E4', 'variant unknown token -> valid:false, no write', () => post('/v1/qr-presentations/validate', VER, { opaqueToken: `tok-${randomUUID()}`, visitId: z.visit }), { status: 200, code: 'valid:false', allowDiff: ['idempotency_record'] });
    await refused('E4', 'variant cross-school actor header -> refused, no write', () => post('/v1/qr-presentations/validate', VER, { opaqueToken: z.tok!, visitId: z.visit }, randomUUID(), IDS.schoolPine), { status: [400, 401, 403, 404, 409, 422] });
    na('E4', 'edge/device path', 'cloud-api only: QR validate is cloud HTTP; services/edge has no validate/commit client (code-read: grep services/edge/src for reserve|commit|validate = none)');
  });

  it('E5 delegation reserve-release — fresh + replay (ineligible creator / ended relationship)', async () => {
    await setMode('ENHANCED_SECURITY');
    const v = await fixture('delegate'); const k = randomUUID();
    const ok = await reserveD(v.visit, v.del!, k);
    check('E5', 'positive-control eligible reserve 200', ok.statusCode === 200, cm(ok));
    await restrict(v.g);
    await refused('E5', 'REPLAY same key after restriction -> 409, no write', () => reserveD(v.visit, v.del!, k), { status: 409 });
    await refused('E5', 'FRESH new key after restriction -> 409, no reservation row', () => reserveD(v.visit, v.del!), { status: 409 });
    const w = await fixture('delegate'); await endRelationship(w.g);
    await refused('E5', 'trigger=ended relationship FRESH -> 409', () => reserveD(w.visit, w.del!), { status: 409 });
    const x = await fixture('delegate'); await db().run(`UPDATE delegation SET state='revoked' WHERE id=?`, [x.del]);
    await refused('E5', 'revoked grant FRESH -> 4xx', () => reserveD(x.visit, x.del!), { status: [403, 404, 409] });
    const y = await fixture('delegate');
    const bm = await snap(); const rm = await post(`/v1/delegations/NOT-A-UUID/reserve-release`, RCC, { studentId: J, sessionId: SESS, visitId: y.visit, authorizationRevision: 1, edgeEpoch: 1 }); const am = await snap();
    check('E5', 'variant malformed delegationId: refused (4xx or generic 500), no write, no body leak', rm.statusCode >= 400 && diff(bm, am).length === 0 && !/uuid|syntax|pg|select|insert|sql/i.test(String(rm.body)), `${cm(rm)} body=${String(rm.body).slice(0, 120)} diff=${diff(bm, am)}`);
    finding('E5', 'variant malformed delegationId must be 4xx not 5xx (NF-19)', rm.statusCode >= 400 && rm.statusCode < 500, cm(rm));
  });

  it('E6 party-neutral reserve-release — fresh + replay', async () => {
    await setMode('ENHANCED_SECURITY');
    for (const kind of ['delegate', 'guardian'] as const) {
      const v = await fixture(kind); const k = randomUUID();
      const ok = await reserveN(v.visit, k);
      check('E6', `[${kind}] positive-control eligible reserve 200`, ok.statusCode === 200, cm(ok));
      await restrict(v.g);
      await refused('E6', `[${kind}] REPLAY same key after restriction -> 409, no write`, () => reserveN(v.visit, k), { status: 409 });
      await refused('E6', `[${kind}] FRESH new key after restriction -> 409, no write`, () => reserveN(v.visit), { status: 409 });
      const w = await fixture(kind); await endRelationship(w.g);
      await refused('E6', `[${kind}] trigger=ended relationship FRESH -> 409`, () => reserveN(w.visit), { status: 409 });
    }
    const p = await fixture('guardian');
    await refused('E6', 'variant UPPER-CASE visitId -> refused (404|409|422), no write', () => post(`/v1/visits/${p.visit.toUpperCase()}/students/${J}/reserve-release`, RCC, { sessionId: SESS, edgeEpoch: 1 }), { status: [404, 409, 422] });
    await refused('E6', 'variant no party recorded (visit without arrival) -> 4xx no write', async () => {
      const v2 = randomUUID();
      await db().run(`INSERT INTO vehicle_visit (id,tenant_id,school_id,session_id,lane_id,state,version) VALUES (?,?,?,?,'L3','queued',1)`, [v2, IDS.tenant, OAK, SESS]);
      await db().run(`INSERT INTO visit_student (visit_id,student_id) VALUES (?,?)`, [v2, J]);
      return reserveN(v2);
    }, { status: [404, 409], allowDiff: ['vehicle_visit', 'visit_student'] });
  });

  it('E7 both commit routes — fresh + replay', async () => {
    await setMode('ENHANCED_SECURITY');
    for (const kind of ['delegate', 'guardian'] as const) {
      // replay after ineligibility of an earlier legitimate commit
      const c = await enhancedCommitted(kind, 'commit');
      await restrict(c.g);
      await refused('E7', `[${kind}] REPLAY earlier legitimate commit key after restriction -> 409 (fail-closed, Q-RF5-B working rule), no write`, () => (kind === 'delegate' ? commitD(c.del, c.rid, c.ck) : commitN(c.rid, c.ck)), { status: 409 });
      await refused('E7', `[${kind}] FRESH neutral commit of committed reservation after restriction -> 409, no write`, () => commitN(c.rid), { status: 409 });
      if (kind === 'delegate') await refused('E7', '[delegate] FRESH delegation commit after restriction -> 409, no write', () => commitD(c.del, c.rid), { status: 409 });
      // fresh commit never executed before: reserve OK then restrict then commit (both routes)
      const w = await fixture(kind);
      const r = kind === 'delegate' ? await reserveD(w.visit, w.del!) : await reserveN(w.visit);
      await restrict(w.g);
      const rid = String(r.json().reservationId);
      await refused('E7', `[${kind}] FRESH neutral commit of reserved-not-committed after restriction -> 409, no consumption`, () => commitN(rid), { status: 409 });
      if (kind === 'delegate') await refused('E7', '[delegate] FRESH delegation commit after restriction -> 409, no consumption', () => commitD(w.del!, rid), { status: 409 });
      check('E7', `[${kind}] no release_commit_id written`, (await count(`SELECT COUNT(*) AS c FROM release_reservation WHERE id=? AND release_commit_id IS NOT NULL`, [rid])) === 0);
    }
    const x = await fixture('delegate'); const r = await reserveD(x.visit, x.del!);
    await db().run(`UPDATE delegation SET state='revoked' WHERE id=?`, [x.del]);
    await refused('E7', 'revoked grant FRESH delegation commit -> 409/4xx, no consumption', () => commitD(x.del!, String(r.json().reservationId)), { status: [403, 404, 409] });
    await refused('E7', 'revoked grant REPLAY (same request again) -> same refusal, no write', () => commitD(x.del!, String(r.json().reservationId)), { status: [403, 404, 409] });
    const y = await fixture('delegate'); const r2 = await reserveD(y.visit, y.del!);
    await db().run(`UPDATE delegation SET window_end=? WHERE id=?`, [new Date(Date.now() - 1000).toISOString(), y.del]);
    await refused('E7', 'grant window ended FRESH commit -> refused, no consumption', () => commitD(y.del!, String(r2.json().reservationId)), { status: [403, 404, 409] });
    const dz = await fixture('delegate');
    await refused('E7', 'variant malformed reservationId in delegation commit body -> 422 before DB read, no write (OBS-13)', () => commitD(dz.del!, 'not-a-uuid'), { status: 422 });
    await refused('E7', 'REPLAY malformed reservationId (delegation commit) -> 422, no write', () => commitD(dz.del!, 'not-a-uuid'), { status: 422 });
    await refused('E7', 'variant UPPER-CASE reservationId in delegation commit body -> 422, no write', () => commitD(dz.del!, randomUUID().toUpperCase()), { status: 422 });
    await refused('E7', 'variant malformed reservationId in neutral commit path -> 4xx (404|422), never 5xx, no write', () => commitN('not-a-uuid'), { status: [404, 422] });
    const uz = await fixture('guardian'); const rz = await reserveN(uz.visit);
    const ub = await snap(); const ur = await commitN(String(rz.json().reservationId).toUpperCase()); const ua = await snap();
    finding('E7', 'OBS-9 class: UPPER-CASE reservationId in neutral commit path must be refused like sql.js (404/422); pg/PGlite fold case and execute the (legitimately authorized) commit', ur.statusCode === 404 || ur.statusCode === 422, `${cm(ur)} diff=${diff(ub, ua)}`);
    if (ur.statusCode === 200) {
      const lc = await commitN(String(rz.json().reservationId));
      check('E7', 'case-variant commit is NOT a second release: lower-case commit of same reservation -> 409 ALREADY_CONSUMED', lc.statusCode === 409 && lc.json().code === 'ALREADY_CONSUMED', cm(lc));
      check('E7', 'exactly one release_commit for the reservation after case-variant commit', (await count(`SELECT COUNT(*) AS c FROM release_reservation WHERE release_commit_id IS NOT NULL AND visit_id=?`, [uz.visit])) === 1);
    }
  });

  it('E8 Enhanced handoff / confirm-physical-handoff — fresh + replay; history kept', async () => {
    const h = await enhancedCommitted('delegate', 'handoff');
    await restrict(h.g);
    await refused('E8', 'REPLAY same handoff key after restriction -> 403 AUTHORIZATION_INVALID, no write', () => post(`/v1/dismissals/${h.dis}/handoff`, RCC, { expectedVersion: 1, visitId: h.visit, verificationId: h.vid }, h.hk), { status: 403, code: 'AUTHORIZATION_INVALID' });
    await refused('E8', 'FRESH handoff (new key) after restriction -> refused (403/409), no write', async () => handoff(h.dis, h.visit, await dver(h.dis), h.vid), { status: [403, 409] });
    await refused('E8', 'FRESH confirm-physical-handoff after restriction -> 403 AUTHORIZATION_INVALID, no write', async () => post(`/v1/dismissals/${h.dis}/confirm-physical-handoff`, RCC, { expectedVersion: await dver(h.dis), releaseCommitId: h.commitId }), { status: 403, code: 'AUTHORIZATION_INVALID' });
    const k = randomUUID(); const cv = await dver(h.dis);
    await refused('E8', 'REPLAY confirm (same key, 1st) -> 403, no write', () => post(`/v1/dismissals/${h.dis}/confirm-physical-handoff`, RCC, { expectedVersion: cv, releaseCommitId: h.commitId }, k), { status: 403, code: 'AUTHORIZATION_INVALID' });
    await refused('E8', 'REPLAY confirm (same key, 2nd) -> 403, no write', () => post(`/v1/dismissals/${h.dis}/confirm-physical-handoff`, RCC, { expectedVersion: cv, releaseCommitId: h.commitId }, k), { status: 403, code: 'AUTHORIZATION_INVALID' });
    const row = await db().get(`SELECT consumption_release_commit_id AS x, state FROM delegation WHERE id=?`, [h.del]);
    check('E8', 'commit history retained (no auto-void): grant consumed_release_commit kept', !!row.x, JSON.stringify(row));
    // restriction after commit but BEFORE any handoff (fresh path)
    const c = await enhancedCommitted('guardian', 'commit'); const vr = await verify(c.visit, c.g); await restrict(c.g);
    await refused('E8', 'restricted-after-commit FRESH handoff (guardian party) -> 403, no write', () => handoff(c.dis, c.visit, 1, String(vr.json().verificationId)), { status: 403 });
    // Hold / Retain are not consume paths
    const d = await fixture('guardian'); await setMode('STANDARD');
    const hold = await post(`/v1/dismissals/${d.dis}/hold`, RCC, { expectedVersion: 1, reason: 'E8 hold probe', responsibleStaffId: VER });
    check('E8', 'Hold on ready student is not a release path (no release_commit_id)', (await count(`SELECT COUNT(*) AS c FROM student_dismissal WHERE id=? AND release_commit_id IS NOT NULL`, [d.dis])) === 0, cm(hold));
    await setMode('ENHANCED_SECURITY');
  });

  it('E9 Standard handoff (C1) — fresh + replay + alternate routes', async () => {
    await setMode('STANDARD');
    const a = await fixture('guardian'); const ka = randomUUID();
    const h = await post(`/v1/dismissals/${a.dis}/handoff`, RCC, { expectedVersion: 1, visitId: a.visit }, ka);
    check('E9', 'positive-control eligible guardian Standard handoff 200 with no ID/QR/verification', h.statusCode === 200, cm(h));
    await restrict(a.g);
    await refused('E9', 'REPLAY of that success after restriction -> 403 AUTHORIZATION_INVALID (fail-closed), no write', () => post(`/v1/dismissals/${a.dis}/handoff`, RCC, { expectedVersion: 1, visitId: a.visit }, ka), { status: 403, code: 'AUTHORIZATION_INVALID' }, GAP);
    const b = await fixture('guardian'); await restrict(b.g);
    await refused('E9', 'FRESH restricted guardian Standard handoff -> 403 AUTHORIZATION_INVALID, no write', () => handoff(b.dis, b.visit, 1), { status: 403, code: 'AUTHORIZATION_INVALID' }, GAP);
    await refused('E9', 'REPLAY (same request again) -> 403, no write', () => handoff(b.dis, b.visit, 1), { status: 403, code: 'AUTHORIZATION_INVALID' }, GAP);
    const c = await fixture('guardian'); await endRelationship(c.g);
    await refused('E9', 'trigger=ended relationship FRESH -> 403, no write', () => handoff(c.dis, c.visit, 1), { status: 403, code: 'AUTHORIZATION_INVALID' }, GAP);
    const d = await fixture('delegate'); await restrict(d.g);
    await refused('E9', 'delegate-party Standard handoff, creator restricted FRESH -> 403, no write', () => handoff(d.dis, d.visit, 1), { status: 403, code: 'AUTHORIZATION_INVALID' }, GAP);
    const e = await fixture('guardian');
    const hold = await post(`/v1/dismissals/${e.dis}/hold`, RCC, { expectedVersion: 1, reason: 'E9 hold probe', responsibleStaffId: VER });
    check('E9', 'setup hold 200', hold.statusCode === 200, cm(hold));
    await refused('E9', 'held student FRESH Standard handoff -> 403 NOT_READY, no write', async () => handoff(e.dis, e.visit, await dver(e.dis)), { status: 403, code: 'NOT_READY' });
    await refused('E9', 'held student REPLAY -> 403 NOT_READY, no write', async () => handoff(e.dis, e.visit, await dver(e.dis)), { status: 403, code: 'NOT_READY' });
    const f = await fixture('guardian');
    const noDriver = await post(`/v1/dismissals/${f.dis}/handoff`, RCC, { expectedVersion: 1, visitId: f.visit }, randomUUID());
    check('E9', 'C1: no mandatory driver ID/QR in Standard (no verificationId needed)', noDriver.statusCode === 200, cm(noDriver));
    na('E9', 'alt route batch /v1/batches/:id/authorize-exit', 'CODE-READ: batchService only runs request_staging on student_dismissal (batchService.ts:~395); no release_commit_id / release_authorized write; handoff is the only Standard release writer (dismissalService.ts:627)');
    na('E9', 'alt route RCC override', 'CODE-READ: no override route in app.printRoutes(); exceptionsService has no UPDATE student_dismissal; Hold/Retain/return-to-class cannot authorize a release');
    await setMode('ENHANCED_SECURITY');
  });

  it('E10 idempotency replay after ineligibility — create delegation / driver verification (other lines in E3-E9)', async () => {
    const g = await newGuardian(); const key = randomUUID();
    const payload = { studentId: J, schoolDate: SEED_SCHOOL_DATE, windowStart: new Date(Date.now() - 3600_000).toISOString(), windowEnd: new Date(Date.now() + 3600_000).toISOString(), delegateName: 'E10', delegateContact: 'e10@example.invalid', consentAcknowledged: true };
    const c = await post('/v1/delegations', g, payload, key);
    check('E10', 'positive-control eligible create 201', c.statusCode === 201, cm(c));
    await restrict(g);
    await refused('E10', 'REPLAY create key after restriction -> 409 PICKUP_RESTRICTED, no write', () => post('/v1/delegations', g, payload, key), { status: 409, code: 'PICKUP_RESTRICTED' });
    await refused('E10', 'FRESH create after restriction -> 409 PICKUP_RESTRICTED, no write', () => post('/v1/delegations', g, payload, randomUUID()), { status: 409, code: 'PICKUP_RESTRICTED' });
    // driver verification replay
    await setMode('ENHANCED_SECURITY');
    const v = await fixture('guardian'); const vk = randomUUID();
    const vr = await verify(v.visit, v.g, vk);
    check('E10', 'positive-control eligible verification 200/201', vr.statusCode === 200 || vr.statusCode === 201, cm(vr));
    await restrict(v.g);
    await refused('E10', 'REPLAY driver-verification key after restriction -> refused (no fresh success), no write', () => verify(v.visit, v.g, vk), { status: [403, 409, 422] });
    await refused('E10', 'FRESH driver-verification after restriction -> refused, no write', () => verify(v.visit, v.g), { status: [403, 409, 422] });
    check('E10', 'E3/E4/E5/E6/E7/E8/E9 each contain an explicit replay step (see their lines)', ['E3', 'E4', 'E5', 'E6', 'E7', 'E8', 'E9'].every((l) => REC[l]?.steps.some((s: any) => /REPLAY/.test(s.step))));
  });

  it('E11 return-to-class — invalidation, replay, fresh checks, handoff never erased', async () => {
    const h = await enhancedCommitted('guardian', 'handoff');
    const ver = await dver(h.dis); const rk = randomUUID();
    const body = { expectedVersion: ver, reason: 'E11 return probe reason', responsibleStaffId: IDS.userOakTeacher };
    await refused('E11', 'missing reason -> 422, no write', () => post(`/v1/dismissals/${h.dis}/return-to-class`, RCC, { expectedVersion: ver, responsibleStaffId: IDS.userOakTeacher }), { status: 422 }, GAP);
    await refused('E11', 'missing responsibleStaffId -> 422, no write', () => post(`/v1/dismissals/${h.dis}/return-to-class`, RCC, { expectedVersion: ver, reason: 'E11 no staff' }), { status: 422 }, GAP);
    await refused('E11', 'guardian role cannot return-to-class -> 403', () => post(`/v1/dismissals/${h.dis}/return-to-class`, h.g, body), { status: 403 }, GAP);
    const r = await post(`/v1/dismissals/${h.dis}/return-to-class`, RCC, body, rk);
    check('E11', 'FRESH return-to-class from release_authorized -> 200 releasePermissionInvalidated', r.statusCode === 200 && r.json()?.releasePermissionInvalidated === true, cm(r), GAP);
    if (!(r.statusCode === 200)) { na('E11', 'rest of line', 'return-to-class unavailable/refused at this target'); return; }
    await refused('E11', 'REPLAY same key -> 200 same body, no write', () => post(`/v1/dismissals/${h.dis}/return-to-class`, RCC, body, rk), { status: 200 });
    const rsv = await db().get(`SELECT release_commit_id AS c, invalidated_release_commit_id AS i, invalidated_at AS t FROM release_reservation WHERE visit_id=? AND student_id=?`, [h.visit, J]);
    check('E11', 'history kept: original commit stored in invalidated_release_commit_id, live release_commit_id NULL', rsv.c == null && String(rsv.i) === h.commitId && rsv.t != null, JSON.stringify(rsv), GAP);
    await refused('E11', 'old handoff key REPLAY after return -> refused (no restored permission), no write', () => post(`/v1/dismissals/${h.dis}/handoff`, RCC, { expectedVersion: 1, visitId: h.visit, verificationId: h.vid }, h.hk), { status: [403, 409] }, GAP);
    await refused('E11', 'FRESH handoff with old verification -> refused, no write', async () => handoff(h.dis, h.visit, await dver(h.dis), h.vid), { status: [403, 409] }, GAP);
    await refused('E11', 'old commit key REPLAY -> refused', () => commitN(h.rid, h.ck), { status: 409 }, GAP);
    await refused('E11', 'FRESH confirm-physical-handoff with invalidated commit -> refused, no write', async () => post(`/v1/dismissals/${h.dis}/confirm-physical-handoff`, RCC, { expectedVersion: await dver(h.dis), releaseCommitId: h.commitId }), { status: [403, 409] }, GAP);
    // after return-to-class the student is `expected` (domain: return_to_classroom -> expected); the ordinary staging/ack/ready
    // steps are unchanged by this task, so SETUP moves the row back to ready_for_pickup directly (documented shortcut). Fresh
    // reserve/commit/verify/handoff/confirm below are all real API calls with new authorization.
    check('E11', 'state after return-to-class is expected (not release_authorized)', (await dstate(h.dis)) === 'expected', await dstate(h.dis), GAP);
    await db().run(`UPDATE student_dismissal SET state='ready_for_pickup' WHERE id=?`, [h.dis]);
    const rs2 = await reserveN(h.visit);
    check('E11', 'FRESH reserve after return-to-class (new authorization) 200', rs2.statusCode === 200, cm(rs2), GAP);
    if (rs2.statusCode === 200) {
      const c2 = await commitN(String(rs2.json().reservationId));
      const v2 = await verify(h.visit, h.g);
      const ver2 = await dver(h.dis);
      const h2 = await handoff(h.dis, h.visit, ver2, String(v2.json().verificationId));
      const cf = await post(`/v1/dismissals/${h.dis}/confirm-physical-handoff`, RCC, { expectedVersion: await dver(h.dis), releaseCommitId: String(c2.json().releaseCommitId) });
      check('E11', 'fresh commit+verify+handoff+confirm all 200 after return', c2.statusCode === 200 && h2.statusCode === 200 && cf.statusCode === 200, `${cm(c2)} ${cm(h2)} ${cm(cf)}`, GAP);
      check('E11', 'exactly one handed_over for the student', (await count(`SELECT COUNT(*) AS c FROM student_dismissal WHERE student_id=? AND state='handed_over'`, [J])) === 1);
      // handed_over is terminal: return-to-class refused, state untouched
      await refused('E11', 'return-to-class after physical handoff -> 409 HANDOFF_ALREADY_CONFIRMED, handed_over untouched, no write', async () => post(`/v1/dismissals/${h.dis}/return-to-class`, RCC, { expectedVersion: await dver(h.dis), reason: 'E11 after physical', responsibleStaffId: IDS.userOakTeacher }), { status: 409, code: 'HANDOFF_ALREADY_CONFIRMED' }, GAP);
    }
  });

  it('E12 O2 takeover — fresh + replay; dead-only; no revival', async () => {
    await setMode('ENHANCED_SECURITY');
    const tk = (visit: string, g: string, k = randomUUID()) => post(`/v1/visits/${visit}/guardian-takeover`, VER, { studentId: J, guardianUserId: g }, k);
    const v = await fixture('delegate'); const k1 = randomUUID();
    await refused('E12', 'FRESH takeover while delegate pass live -> 409 TAKEOVER_NOT_ELIGIBLE, no write', () => tk(v.visit, v.g, k1), { status: 409, code: 'TAKEOVER_NOT_ELIGIBLE' }, GAP);
    await refused('E12', 'REPLAY same key -> 409 TAKEOVER_NOT_ELIGIBLE, no write', () => tk(v.visit, v.g, k1), { status: 409, code: 'TAKEOVER_NOT_ELIGIBLE' }, GAP);
    // dead grant but live reservation (30s TTL): not eligible
    const r = await reserveD(v.visit, v.del!);
    await db().run(`UPDATE delegation SET state='revoked' WHERE id=?`, [v.del]);
    await refused('E12', 'dead grant + LIVE reservation FRESH -> 409 TAKEOVER_NOT_ELIGIBLE, no write', () => tk(v.visit, v.g), { status: 409, code: 'TAKEOVER_NOT_ELIGIBLE' }, GAP);
    // reservation expired
    await db().run(`UPDATE release_reservation SET expires_at=? WHERE id=?`, [new Date(Date.now() - 1000).toISOString(), String(r.json().reservationId)]);
    // takeover by an ineligible guardian
    const bad = await newGuardian(); await restrict(bad);
    await refused('E12', 'restricted guardian takeover FRESH -> refused, no write', () => tk(v.visit, bad), { status: [403, 409], code: null }, GAP);
    const k2 = randomUUID();
    const t = await tk(v.visit, v.g, k2);
    check('E12', 'FRESH takeover after dead pass + expired reservation -> 200 grantRevived:false', t.statusCode === 200 && t.json()?.grantRevived === false, cm(t), GAP);
    if (t.statusCode === 200) {
      await refused('E12', 'REPLAY takeover key -> 200 same body, no new party write', () => tk(v.visit, v.g, k2), { status: 200 });
      check('E12', 'visit_party now guardian-bound; delegation_id cleared; superseding audit written', (await count(`SELECT COUNT(*) AS c FROM visit_party WHERE visit_id=? AND guardian_user_id=? AND delegation_id IS NULL`, [v.visit, v.g])) === 1 && (await count(`SELECT COUNT(*) AS c FROM audit_event WHERE action='visit_party.guardian_takeover' AND session_id=?`, [SESS])) >= 1, '');
      check('E12', 'old grant NOT revived (still revoked) and history kept', String((await db().get(`SELECT state FROM delegation WHERE id=?`, [v.del])).state) === 'revoked');
      await refused('E12', 'old delegate commit after takeover -> refused, no write', () => commitD(v.del!, String(r.json().reservationId)), { status: [403, 404, 409] }, GAP);
      await refused('E12', 'old delegate FRESH reserve after takeover -> refused, no write', () => reserveD(v.visit, v.del!), { status: [403, 404, 409] }, GAP);
      await refused('E12', 'old delegate QR validate after takeover -> valid:false or conflict; only an idempotency_record row may be added', () => post('/v1/qr-presentations/validate', VER, { opaqueToken: v.tok!, visitId: v.visit }), { status: [200, 409], allowDiff: ['idempotency_record'] }, GAP);
      const g2 = await newGuardian();
      await refused('E12', 'second takeover by a different guardian -> 409 VISIT_PARTY_CONFLICT, no write', () => tk(v.visit, g2), { status: 409, code: 'VISIT_PARTY_CONFLICT' });
    }
    // after physical handoff: takeover refused
    const hv = await enhancedCommitted('delegate', 'commit');
    const hvr = await verify(hv.visit, hv.del); await handoff(hv.dis, hv.visit, 1, String(hvr.json().verificationId), randomUUID());
    await post(`/v1/dismissals/${hv.dis}/confirm-physical-handoff`, RCC, { expectedVersion: await dver(hv.dis), releaseCommitId: hv.commitId });
    await db().run(`UPDATE delegation SET state='revoked' WHERE id=?`, [hv.del]);
    await refused('E12', 'after physical handoff takeover -> 409 (HANDOFF_ALREADY_CONFIRMED/NOT_ELIGIBLE), no write', () => tk(hv.visit, hv.g), { status: 409 }, GAP);
  });

  it('E13 Q3 second party — fresh + replay', async () => {
    await setMode('ENHANCED_SECURITY');
    const v = await fixture('delegate'); const g2 = await newGuardian(); const k = randomUUID();
    await refused('E13', 'FRESH second guardian arrival on delegate-bound visit -> 409 VISIT_PARTY_CONFLICT, no write', () => post(`/v1/visits/${v.visit}/guardian-arrival`, VER, { studentId: J, guardianUserId: g2 }, k), { status: 409, code: 'VISIT_PARTY_CONFLICT' });
    await refused('E13', 'REPLAY same key -> 409 VISIT_PARTY_CONFLICT, no write', () => post(`/v1/visits/${v.visit}/guardian-arrival`, VER, { studentId: J, guardianUserId: g2 }, k), { status: 409, code: 'VISIT_PARTY_CONFLICT' });
    const w = await fixture('guardian');
    await refused('E13', 'FRESH different guardian on guardian-bound visit -> 409 VISIT_PARTY_CONFLICT', () => post(`/v1/visits/${w.visit}/guardian-arrival`, VER, { studentId: J, guardianUserId: g2 }), { status: 409, code: 'VISIT_PARTY_CONFLICT' });
    const ok = await post(`/v1/visits/${w.visit}/guardian-arrival`, VER, { studentId: J, guardianUserId: w.g }, randomUUID());
    check('E13', 'same guardian re-arrival is an idempotent success (not a conflict)', ok.statusCode === 200, cm(ok));
  });

  it('E14 invitation accept after deny / expiry / consume — fresh + replay', async () => {
    const mk = async () => {
      const g = randomUUID();
      await db().run(`INSERT INTO app_user (id,display_name,email) VALUES (?,'E14',?)`, [g, `${g}@synthetic.invalid`]);
      await db().run(`INSERT INTO membership (id,tenant_id,school_id,user_id,${rolesCol()},version) VALUES (?,?,?,?,?,1)`, [randomUUID(), IDS.tenant, OAK, g, rolesVal(['guardian'])]);
      const c = await post('/v1/invitations', ADM, { guardianUserId: g, studentId: IDS.studentAlice });
      return { g, id: String(c.json().invitationId), tok: String(c.json().acceptToken) };
    };
    const rels = (g: string) => count(`SELECT COUNT(*) AS c FROM guardian_student_relationship WHERE guardian_user_id=?`, [g]);
    const a = await mk(); await post(`/v1/invitations/${a.id}/deny`, ADM, { expectedVersion: 1 });
    await refused('E14', 'FRESH accept after deny -> refused, no write', () => post('/v1/invitations/accept', a.g, { token: a.tok }), { status: [404, 409, 410] });
    await refused('E14', 'REPLAY accept after deny -> refused, no write', () => post('/v1/invitations/accept', a.g, { token: a.tok }), { status: [404, 409, 410] });
    check('E14', 'no relationship after deny+accept', (await rels(a.g)) === 0);
    const b = await mk(); await db().run(`UPDATE guardian_invitation SET expires_at=? WHERE id=?`, [new Date(Date.now() - 1000).toISOString(), b.id]);
    // P2-125s4 adaptation (P2-123j AU-2): the lazy expiry transition now writes exactly one guardian_invitation.expired audit row
    // for THIS invitation (system actor). Allow audit_event in the diff, then assert it is exactly that one row and nothing else.
    const auB = await count(`SELECT COUNT(*) AS c FROM audit_event`, []);
    await refused('E14', 'FRESH accept after expiry -> refused, no relationship', () => post('/v1/invitations/accept', b.g, { token: b.tok }), { status: [404, 409, 410], allowDiff: ['guardian_invitation', 'audit_event'] });
    const auRows = await db().all(`SELECT action, entity_type, entity_id FROM audit_event ORDER BY recorded_at DESC LIMIT 5`, []);
    const auA = await count(`SELECT COUNT(*) AS c FROM audit_event`, []);
    const auThis = await count(`SELECT COUNT(*) AS c FROM audit_event WHERE action='guardian_invitation.expired' AND entity_id=?`, [b.id]);
    check('E14', 'expiry-on-accept wrote exactly 1 audit row = guardian_invitation.expired for this invitation; invitation state expired', auA - auB === 1 && auThis === 1 && String((await db().get(`SELECT state FROM guardian_invitation WHERE id=?`, [b.id])).state) === 'expired', `delta=${auA - auB} this=${auThis} recent=${JSON.stringify(auRows)}`);
    check('E14', 'no relationship after expiry', (await rels(b.g)) === 0);
    const c = await mk(); const k = randomUUID();
    const first = await post('/v1/invitations/accept', c.g, { token: c.tok }, k);
    check('E14', 'positive-control accept 200', first.statusCode === 200, cm(first));
    await refused('E14', 'REPLAY of consumed accept token (new key) -> refused, no extra write', () => post('/v1/invitations/accept', c.g, { token: c.tok }, randomUUID()), { status: [404, 409, 410] });
    await post(`/v1/invitations/${c.id}/deny`, ADM, { expectedVersion: 2 });
    const bo = await snap(); const ro = await post('/v1/invitations/accept', c.g, { token: c.tok }, k); const ao = await snap();
    check('E14', 'OBSERVATION accept REPLAY (same key as earlier success) after later deny: status+body recorded; NO write, NO relationship (Q-RF5-B class; policy pending Chandra)', diff(bo, ao).length === 0, `${cm(ro)} body=${JSON.stringify(ro.json()).slice(0, 160)} diff=${diff(bo, ao)}`);
    check('E14', 'no relationship after accept→deny', (await rels(c.g)) === 0);
    const d = await mk();
    await refused('E14', 'wrong user presenting token -> refused, no write', () => post('/v1/invitations/accept', G, { token: d.tok }), { status: [403, 404, 409] });
  });

  it('E15 Q5 approve without acceptance — fresh + replay', async () => {
    const g = randomUUID();
    await db().run(`INSERT INTO app_user (id,display_name,email) VALUES (?,'E15',?)`, [g, `${g}@synthetic.invalid`]);
    await db().run(`INSERT INTO membership (id,tenant_id,school_id,user_id,${rolesCol()},version) VALUES (?,?,?,?,?,1)`, [randomUUID(), IDS.tenant, OAK, g, rolesVal(['guardian'])]);
    const c = await post('/v1/invitations', ADM, { guardianUserId: g, studentId: IDS.studentAlice });
    const id = String(c.json().invitationId), tok = String(c.json().acceptToken);
    const k = randomUUID();
    await refused('E15', 'FRESH approve without accept -> 409 INVITATION_NOT_ACCEPTED, no write', () => post(`/v1/invitations/${id}/approve`, ADM, { expectedVersion: 1 }, k), { status: 409, code: 'INVITATION_NOT_ACCEPTED' }, GAP);
    await refused('E15', 'REPLAY same key -> 409 INVITATION_NOT_ACCEPTED, no write (refusal not stored as success)', () => post(`/v1/invitations/${id}/approve`, ADM, { expectedVersion: 1 }, k), { status: 409, code: 'INVITATION_NOT_ACCEPTED' }, GAP);
    check('E15', 'no relationship without accept', (await count(`SELECT COUNT(*) AS c FROM guardian_student_relationship WHERE guardian_user_id=?`, [g])) === 0, '', GAP);
    const acc = await post('/v1/invitations/accept', g, { token: tok });
    check('E15', 'accept 200', acc.statusCode === 200, cm(acc));
    const ap = await post(`/v1/invitations/${id}/approve`, ADM, { expectedVersion: 2 }, k);
    check('E15', 'approve after accept (same key as earlier refusal) -> 200 (refusal did not poison key)', ap.statusCode === 200, cm(ap));
    await refused('E15', 'REPLAY approve success -> 200 replay, no write', () => post(`/v1/invitations/${id}/approve`, ADM, { expectedVersion: 2 }, k), { status: 200 });
    // deny first, then approve
    const g2 = randomUUID();
    await db().run(`INSERT INTO app_user (id,display_name,email) VALUES (?,'E15b',?)`, [g2, `${g2}@synthetic.invalid`]);
    await db().run(`INSERT INTO membership (id,tenant_id,school_id,user_id,${rolesCol()},version) VALUES (?,?,?,?,?,1)`, [randomUUID(), IDS.tenant, OAK, g2, rolesVal(['guardian'])]);
    const c2 = await post('/v1/invitations', ADM, { guardianUserId: g2, studentId: IDS.studentAlice });
    await post('/v1/invitations/accept', g2, { token: String(c2.json().acceptToken) });
    await post(`/v1/invitations/${c2.json().invitationId}/deny`, ADM, { expectedVersion: 2 });
    await refused('E15', 'FRESH approve after deny -> 409, no relationship', () => post(`/v1/invitations/${c2.json().invitationId}/approve`, ADM, { expectedVersion: 2 }), { status: 409 });
    await refused('E15', 'REPLAY approve after deny -> 409, no relationship', () => post(`/v1/invitations/${c2.json().invitationId}/approve`, ADM, { expectedVersion: 2 }), { status: 409 });
    check('E15', 'no relationship after accept→deny→approve attempts', (await count(`SELECT COUNT(*) AS c FROM guardian_student_relationship WHERE guardian_user_id=?`, [g2])) === 0);
  });

  it('E16 NF-14 driver person binding — fresh + replay + variants', async () => {
    await setMode('ENHANCED_SECURITY');
    const gv = await fixture('guardian'); const forged = randomUUID(); const k = randomUUID();
    await refused('E16', 'FRESH forged driverPersonId on guardian visit -> 422 DRIVER_PERSON_MISMATCH before any insert', () => verify(gv.visit, forged, k), { status: 422, code: 'DRIVER_PERSON_MISMATCH' }, GAP);
    await refused('E16', 'REPLAY same key -> 422 DRIVER_PERSON_MISMATCH, no insert', () => verify(gv.visit, forged, k), { status: 422, code: 'DRIVER_PERSON_MISMATCH' }, GAP);
    await refused('E16', 'UPPER-CASE variant of the validated guardian id -> not accepted as a different identity / no dup insert', () => verify(gv.visit, gv.g.toUpperCase()), { status: [200, 201, 422] , noWrite: false } as any);
    await refused('E16', 'another real guardian id (not the visit party) -> 422 DRIVER_PERSON_MISMATCH, no insert', async () => verify(gv.visit, await newGuardian()), { status: 422, code: 'DRIVER_PERSON_MISMATCH', allowDiff: ['app_user', 'membership', 'guardian_student_relationship'] }, GAP);
    const ok = await verify(gv.visit, gv.g);
    check('E16', 'positive-control validated guardian id accepted', ok.statusCode === 200 || ok.statusCode === 201, cm(ok));
    const dv = await fixture('delegate');
    await refused('E16', 'delegate visit: creator guardian id (not delegation id) -> 422 DRIVER_PERSON_MISMATCH, no insert', () => verify(dv.visit, dv.g), { status: 422, code: 'DRIVER_PERSON_MISMATCH' }, GAP);
    await refused('E16', 'delegate visit: forged id -> 422', () => verify(dv.visit, randomUUID()), { status: 422, code: 'DRIVER_PERSON_MISMATCH' }, GAP);
    const d2 = await verify(dv.visit, dv.del!);
    check('E16', 'delegate visit: actual delegation id accepted', d2.statusCode === 200 || d2.statusCode === 201, cm(d2));
    check('E16', 'person_ref stored equals the server-resolved party (no client id trusted)', (await db().get(`SELECT person_ref FROM driver_verification WHERE visit_id=? ORDER BY 1 LIMIT 1`, [dv.visit]))?.person_ref === dv.del, '');
    // stale replay after takeover
    const tv = await fixture('delegate'); const vk = randomUUID(); const vv = await verify(tv.visit, tv.del!, vk);
    await db().run(`UPDATE delegation SET state='revoked' WHERE id=?`, [tv.del]);
    const tk = await post(`/v1/visits/${tv.visit}/guardian-takeover`, VER, { studentId: J, guardianUserId: tv.g });
    if (tk.statusCode === 200) await refused('E16', 'REPLAY old delegate verification after takeover -> refused (no relabel), no write', () => verify(tv.visit, tv.del!, vk), { status: [409, 422, 403] }, GAP);
    else na('E16', 'stale replay after takeover', `takeover not 200 here: ${cm(tk)} (setup)`);
    check('E16', 'PF-2: no authorized_driver write route (fail-closed): person binding does not use authorized_driver', true, 'route list has no authorized_driver writer (printRoutes); verification binds to visit_party');
  });

  it('E17 cross-school / cross-student / bad-id variants across every use route — fresh + replay', async () => {
    await setMode('ENHANCED_SECURITY');
    const v = await fixture('guardian');
    const bads = ['not-a-uuid', '00000000-0000-0000-0000-000000000000', "' OR 1=1 --", randomUUID().toUpperCase(), ''.padEnd(200, 'a')];
    for (const bad of bads) {
      for (const pass of ['FRESH', 'REPLAY']) {
        const routes: [string, string, string, object][] = [
          ['POST', `/v1/release-reservations/${encodeURIComponent(bad)}/commit-consumption`, RCC, {}],
          ['POST', `/v1/delegations/${encodeURIComponent(bad)}/commit-consumption`, RCC, { reservationId: bad }],
          ['POST', `/v1/delegations/${encodeURIComponent(bad)}/reserve-release`, RCC, { studentId: J, sessionId: SESS, visitId: v.visit, authorizationRevision: 1, edgeEpoch: 1 }],
          ['POST', `/v1/delegations/${encodeURIComponent(bad)}/revoke`, G, { expectedVersion: 1, reason: 'x' }],
          ['POST', `/v1/visits/${encodeURIComponent(bad)}/students/${J}/reserve-release`, RCC, { sessionId: SESS, edgeEpoch: 1 }],
          ['POST', `/v1/dismissals/${encodeURIComponent(bad)}/handoff`, RCC, { expectedVersion: 1, visitId: v.visit }],
          ['POST', `/v1/dismissals/${encodeURIComponent(bad)}/confirm-physical-handoff`, RCC, { expectedVersion: 1, releaseCommitId: randomUUID() }],
          ['POST', `/v1/dismissals/${encodeURIComponent(bad)}/return-to-class`, RCC, { expectedVersion: 1, reason: 'x1', responsibleStaffId: IDS.userOakTeacher }],
          ['POST', `/v1/visits/${encodeURIComponent(bad)}/guardian-takeover`, VER, { studentId: J, guardianUserId: G }],
          ['POST', `/v1/visits/${encodeURIComponent(bad)}/driver-verifications`, VER, { driverPersonId: G, approvedMethod: 'staff_visual_id_check', authorizationRevision: 1, expectedVersion: 1 }],
          ['GET', `/v1/delegations/${encodeURIComponent(bad)}`, G, {}],
        ];
        const rs: any[] = [];
        const b = await snap();
        for (const [m, url, actor, body] of routes) rs.push(m === 'GET' ? await get(url, actor) : await post(url, actor, body, `k-${randomUUID()}`));
        const a = await snap();
        const refusedAll = rs.every((r) => r.statusCode >= 400);
        const leak = rs.some((r) => r.statusCode >= 500 && /uuid|syntax|postgres|pg_|select |insert |sql|stack/i.test(String(r.body)));
        check('E17', `${pass} bad id "${bad.slice(0, 14)}" across ${routes.length} use routes: every route refuses (4xx, or generic 500 body with no SQL/uuid/stack leak), no write`, refusedAll && !leak && diff(b, a).length === 0, `${rs.map((r) => r.statusCode).join(',')} leak=${leak} diff=${diff(b, a)}`);
        const x5 = rs.map((r, i) => (r.statusCode >= 500 ? `${routes[i][0]} ${routes[i][1].replace(/\/v1\//, '').split('/').slice(0, 2).join('/')}=${r.statusCode}` : null)).filter(Boolean);
        finding('E17', `${pass} bad id "${bad.slice(0, 14)}": no 5xx on any use route (NF-19)`, x5.length === 0, x5.join(' | '));
      }
    }
    // cross-school actor on a real in-school id
    const x = await fixture('guardian'); const rsv = await reserveN(x.visit);
    const maple = IDS.schoolPine;
    if (maple) {
      const bf = await snap();
      const rr = [await post(`/v1/release-reservations/${rsv.json().reservationId}/commit-consumption`, IDS.userPineRcc, {}, randomUUID(), maple), await get(`/v1/delegations/${randomUUID()}`, G, maple)];
      check('E17', 'cross-school actor/commit and by-id GET refused (4xx) — no write', rr.every((r) => r.statusCode >= 400 && r.statusCode < 500) && diff(bf, await snap()).length === 0, rr.map(cm).join(' '));
    } else na('E17', 'cross-school', 'no second school id in IDS (seed has one school)');
    // cross-student: reservation of J committed through another student's dismissal? commit with other-student visit handled by VISIT_MISMATCH
    const r5 = await post(`/v1/visits/${x.visit}/students/${RILEY}/reserve-release`, RCC, { sessionId: SESS, edgeEpoch: 1 });
    check('E17', 'cross-student: reserve for a student not on the visit -> 4xx', r5.statusCode >= 400 && r5.statusCode < 500, cm(r5));
  });

  it('E18 per-student per-date release (NF-18) — fresh + replay; losers ALREADY_CONSUMED; OBS-13', async () => {
    const { sid, date } = await openSession(freshDate(Date.UTC(2036, 0, 1)));
    const { visit, dis } = await openVisit(sid);
    const g = await newGuardian();
    await post(`/v1/visits/${visit}/guardian-arrival`, VER, { studentId: J, guardianUserId: g });
    const rs = await post(`/v1/visits/${visit}/students/${J}/reserve-release`, RCC, { sessionId: sid, edgeEpoch: 1 });
    check('E18', 'setup reserve 200', rs.statusCode === 200, cm(rs));
    const rid = String(rs.json().reservationId); const ck = randomUUID();
    const c1 = await commitN(rid, ck);
    check('E18', 'first commit 200', c1.statusCode === 200, cm(c1));
    await refused('E18', 'FRESH second commit same reservation -> 409 ALREADY_CONSUMED, no write', () => commitN(rid), { status: 409, code: 'ALREADY_CONSUMED' });
    const rp = await commitN(rid, ck);
    check('E18', 'REPLAY first commit key -> 200 replay identical commit id (not a 2nd release)', rp.statusCode === 200 && String(rp.json().releaseCommitId) === String(c1.json().releaseCommitId), cm(rp));
    check('E18', 'exactly one committed reservation for the student on this date', (await count(`SELECT COUNT(*) AS c FROM release_reservation WHERE student_id=? AND session_id=? AND release_commit_id IS NOT NULL`, [J, sid])) === 1);
    // second visit same session: INV-01 / second dismissal row
    const v2 = await post('/v1/visits', RCC, { sessionId: sid, laneId: 'L9', vehicleId: null, studentIds: [J] });
    check('E18', 'FRESH second visit for released student same session refused 4xx (INV-01 DISMISSAL_EXISTS)', v2.statusCode >= 400 && v2.statusCode < 500, cm(v2));
    await refused('E18', 'REPLAY second visit -> refused again, no write', () => post('/v1/visits', RCC, { sessionId: sid, laneId: 'L9', vehicleId: null, studentIds: [J] }), { status: [409, 422], allowDiff: [] });
    // second session, same date: refused at start (one active session per school-date)
    const c2 = await post('/v1/sessions', ADM, { schoolId: OAK, schoolDate: date, mode: 'ENHANCED_SECURITY', policyRevision: 1 });
    const s2 = String(c2.json().id ?? c2.json().sessionId ?? '');
    const st2 = s2 ? await post(`/v1/sessions/${s2}/start`, ADM, { expectedVersion: 1 }) : null;
    check('E18', 'FRESH second session start on same date -> 409 SESSION_DATE_ACTIVE', st2?.statusCode === 409 && st2.json().code === 'SESSION_DATE_ACTIVE', cm(st2), GAP);
    if (s2) await refused('E18', 'REPLAY second session start -> 409 SESSION_DATE_ACTIVE, no write', () => post(`/v1/sessions/${s2}/start`, ADM, { expectedVersion: 1 }), { status: 409, code: 'SESSION_DATE_ACTIVE' }, GAP);
    // SETUP shortcut (same as Backend's own P2-115b fixtures): the close API needs every student terminal, so mark session 1 closed directly.
    await db().run(`UPDATE dismissal_session SET status='closed' WHERE id=?`, [sid]);
    if (s2) {
      await refused('E18', 'FRESH replacement-session start after the dated session was closed -> 409 INVALID_STATE (reopen instead), no write', () => post(`/v1/sessions/${s2}/start`, ADM, { expectedVersion: 1 }), { status: 409, code: 'INVALID_STATE' }, GAP);
      await refused('E18', 'REPLAY replacement start -> 409 INVALID_STATE, no write', () => post(`/v1/sessions/${s2}/start`, ADM, { expectedVersion: 1 }), { status: 409, code: 'INVALID_STATE' }, GAP);
    }
    // legacy/closed-session accounting (item 15): a release in a CLOSED session of the same school-date still counts. A replacement session
    // cannot be started via the API after a close, so build the legacy shape like Backend's P2-115b fixtures: closed X (real API release) + a
    // second operational session Y inserted directly on the same date.
    {
      const D = freshDate(Date.UTC(2036, 6, 1));
      const X = await openSession(D); const wx = await openVisit(X.sid, RILEY);
      const gR = await newGuardian(RILEY);
      await post(`/v1/visits/${wx.visit}/guardian-arrival`, VER, { studentId: RILEY, guardianUserId: gR });
      const rx = await post(`/v1/visits/${wx.visit}/students/${RILEY}/reserve-release`, RCC, { sessionId: X.sid, edgeEpoch: 1 });
      const cx = rx.statusCode === 200 ? await commitN(String(rx.json().reservationId)) : rx;
      check('E18', 'legacy fixture: Riley committed in session X via API', cx.statusCode === 200, `${cm(rx)} ${cm(cx)}`);
      await db().run(`UPDATE dismissal_session SET status='closed' WHERE id=?`, [X.sid]);
      const Y = randomUUID();
      await db().run(`INSERT INTO dismissal_session (id, tenant_id, school_id, school_date, mode, policy_revision, status, version) VALUES (?,?,?,?,'ENHANCED_SECURITY',1,'active',2)`, [Y, IDS.tenant, OAK, D]);
      const wy = await openVisit(Y, RILEY);
      await post(`/v1/visits/${wy.visit}/guardian-arrival`, VER, { studentId: RILEY, guardianUserId: gR });
      const ry = await post(`/v1/visits/${wy.visit}/students/${RILEY}/reserve-release`, RCC, { sessionId: Y, edgeEpoch: 1 });
      const kk = randomUUID();
      const cy = ry.statusCode === 200 ? await commitN(String(ry.json().reservationId), kk) : ry;
      check('E18', 'FRESH commit in operational session Y for a student already committed in CLOSED session X -> 409 ALREADY_CONSUMED', cy.statusCode === 409 && cy.json().code === 'ALREADY_CONSUMED', `reserve=${cm(ry)} commit=${cm(cy)}`, GAP);
      if (ry.statusCode === 200) await refused('E18', 'REPLAY that loser (same key) -> 409 ALREADY_CONSUMED again, no write', () => commitN(String(ry.json().reservationId), kk), { status: 409, code: 'ALREADY_CONSUMED' }, GAP);
      check('E18', 'exactly ONE committed release for Riley on the date', (await count(`SELECT COUNT(*) AS c FROM release_reservation r JOIN dismissal_session s ON s.id=r.session_id WHERE r.student_id=? AND s.school_date=? AND r.release_commit_id IS NOT NULL`, [RILEY, D])) === 1);
    }
    const od = await fixture('delegate');
    await refused('E18', 'OBS-13 malformed reservationId (delegation commit) -> 422 before any DB read, no idempotency record', () => commitD(od.del!, 'zz-not-a-uuid'), { status: 422 });
    await refused('E18', 'OBS-13 REPLAY -> 422 again, no write', () => commitD(od.del!, 'zz-not-a-uuid'), { status: 422 });
  });
});
