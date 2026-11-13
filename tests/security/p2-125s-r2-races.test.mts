/** P2-125s resumed run: independent Security race probes (NOT Backend's tests). Local synthetic only.
 * Rounds (all drivers, same counts): 24 rounds x 2-way and 12 rounds x 3-way per race; lock stress >=150 rounds (PROBE_STRESS, default 160).
 * TTL/clock mechanism: delegation reserve-release accepts `ttlMs` (default 30_000 = the real 30s TTL, authorizationProtocolService.ts:36/725); the
 * boundary races use ttlMs=T and align the concurrent requests to reservation.expires_at +/- jitter instead of sleeping 30s. Also direct
 * expires_at / window_end setup for the deterministic cases (documented per test).
 * Asserts per round: no 5xx, no 40P01/deadlock, no hang (>15s), exact winner/loser counts+codes, losers write nothing (no idempotency row for loser keys,
 * no duplicate domain rows). Fixed mode: any violation -> exit 1. Baseline (control): outcomes recorded, never exit 1, absent routes -> N/A. */
import { describe, it, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import {
  DRIVER, FIXED, IDS, OAK, J, RILEY, RCC, VER, ADM, SESS, REC, BAD, setTag, note, fail, openCtx, closeCtx, db, cm, post, routeAbsent, check, na, finding,
  newGuardian, fixture, count, dver, dstate, openSession, openVisit, freshDate, rolesCol, rolesVal, setMode, sleep, no5xx,
} from './r2-lib.mts';
setTag('RACE');
const N2 = Number(process.env.PROBE_R2 ?? 24), N3 = Number(process.env.PROBE_R3 ?? 12), STRESS = Number(process.env.PROBE_STRESS ?? 160);
const HANG_MS = 15_000;
const JIT = Number(process.env.PROBE_JITTER ?? 8); // ms: each racer starts after a random 0..JIT ms delay so interleavings genuinely vary between rounds
const jit = () => (JIT > 0 ? sleep(Math.random() * JIT) : Promise.resolve());
const reserveD = (v: string, del: string, ttlMs?: number, k = randomUUID()) => post(`/v1/delegations/${del}/reserve-release`, RCC, { studentId: J, sessionId: SESS, visitId: v, authorizationRevision: 1, edgeEpoch: 1, ...(ttlMs != null ? { ttlMs } : {}) }, k);
const verify = (v: string, person: string, ev = 1, k = randomUUID()) => post(`/v1/visits/${v}/driver-verifications`, VER, { driverPersonId: person, approvedMethod: 'staff_visual_id_check', authorizationRevision: 1, expectedVersion: ev }, k);
const takeover = (visit: string, g: string, k = randomUUID()) => post(`/v1/visits/${visit}/guardian-takeover`, VER, { studentId: J, guardianUserId: g }, k);
const idemCount = (keys: string[]) => keys.length ? count(`SELECT COUNT(*) AS c FROM idempotency_record WHERE key IN (${keys.map(() => '?').join(',')})`, keys) : Promise.resolve(0);
const keyOf = (): string => randomUUID();

/** run `fns` concurrently, return results; asserts no 5xx/deadlock/hang */
async function race(label: string, fns: Array<() => Promise<any>>) {
  const t0 = Date.now();
  const rs = await Promise.all(fns.map(async (f) => { await jit(); return f(); }));
  if (Date.now() - t0 > HANG_MS) fail(`${label}: hang ${Date.now() - t0}ms`);
  if (FIXED) no5xx(rs, label);
  return rs;
}
const tally: Record<string, Record<string, number>> = {};
const bump = (t: string, k: string) => { (tally[t] ??= {})[k] = (tally[t][k] ?? 0) + 1; };
function roundBad(test: string, n: number, msg: string, acc: string[]) { acc.push(`#${n} ${msg}`); }
function finish(line: string, test: string, acc: string[], extra = '') {
  REC[test] = { tally: tally[test] ?? {}, badRounds: acc.length };
  check(line, `${test}: ${acc.length === 0 ? 'all rounds hold' : acc.length + ' round(s) violated: ' + acc.slice(0, 4).join(' ; ')} ${extra} outcomes=${JSON.stringify(tally[test] ?? {})}`, acc.length === 0, acc.slice(0, 6).join(' ; '), { expectGapAtControl: true });
}

describe(`P2-125s r2 races (${DRIVER}, ${FIXED ? 'fixed' : 'baseline'}) N2=${N2} N3=${N3} STRESS=${STRESS}`, { concurrency: 1 }, () => {
  before(openCtx);
  after(async () => { note(`TALLY ${JSON.stringify(tally)}`); await closeCtx('races'); });

  // ================= (a) Q5 =================
  async function mkInvite(accept = false) {
    const g = randomUUID();
    await db().run(`INSERT INTO app_user (id, display_name, email) VALUES (?, 'Q5race', ?)`, [g, `${g}@synthetic.invalid`]);
    await db().run(`INSERT INTO membership (id, tenant_id, school_id, user_id, ${rolesCol()}, version) VALUES (?,?,?,?,?,1)`, [randomUUID(), IDS.tenant, OAK, g, rolesVal(['guardian'])]);
    const c = await post('/v1/invitations', ADM, { guardianUserId: g, studentId: IDS.studentAlice });
    if (c.statusCode !== 201) throw new Error(`invite create ${cm(c)}`);
    const i = { id: String(c.json().invitationId), g, token: String(c.json().acceptToken) };
    if (accept) { const a = await post('/v1/invitations/accept', g, { token: i.token }); if (a.statusCode !== 200) throw new Error(`accept ${cm(a)}`); }
    return i;
  }
  const rels = (g: string) => count(`SELECT COUNT(*) AS c FROM guardian_student_relationship WHERE guardian_user_id=?`, [g]);
  const approve = (i: any, ev: number, k: string) => post(`/v1/invitations/${i.id}/approve`, ADM, { expectedVersion: ev }, k);
  const accept = (i: any, k: string) => post('/v1/invitations/accept', i.g, { token: i.token }, k);
  const deny = (i: any, ev: number, k: string) => post(`/v1/invitations/${i.id}/deny`, ADM, { expectedVersion: ev }, k);

  it(`(a) Q5 ${N2}x2: approve (never accepted yet) vs accept — no relationship without accept`, async () => {
    const acc: string[] = [];
    for (let n = 0; n < N2; n++) {
      const i = await mkInvite(false); const ka = keyOf(), kc = keyOf();
      const [a, c] = await race(`Q5x2#${n}`, [() => approve(i, 1, ka), () => accept(i, kc)]);
      if (routeAbsent(a)) { na('Q5', 'approve', 'route absent'); return; }
      const rel = await rels(i.g); const row = await db().get(`SELECT state, accepted_at FROM guardian_invitation WHERE id=?`, [i.id]);
      bump('q5x2', `accept=${c.statusCode} approve=${a.statusCode}/${a.json().code ?? 'ok'}`);
      if (c.statusCode !== 200) roundBad('q5x2', n, `accept not 200 ${cm(c)}`, acc);
      if (a.statusCode === 200) roundBad('q5x2', n, `approve 200 while approve carried expectedVersion=1 (pre-accept) ${cm(a)}`, acc);
      else if (!(a.statusCode === 409 && ['INVITATION_NOT_ACCEPTED', 'VERSION_CONFLICT'].includes(a.json().code))) roundBad('q5x2', n, `approve loser code ${cm(a)}`, acc);
      if (rel !== (a.statusCode === 200 ? 1 : 0)) roundBad('q5x2', n, `relationships=${rel} approve=${a.statusCode}`, acc);
      if (rel > 0 && !row.accepted_at) roundBad('q5x2', n, 'relationship without accepted_at', acc);
      if (a.statusCode !== 200 && (await idemCount([ka])) !== 0) roundBad('q5x2', n, 'approve loser stored an idempotency row', acc);
    }
    finish('Q5', 'q5x2', acc);
  });

  it(`(a) Q5 ${N2}x2: approve (expectedVersion = post-accept) vs accept`, async () => {
    const acc: string[] = [];
    for (let n = 0; n < N2; n++) {
      const i = await mkInvite(false); const ka = keyOf(), kc = keyOf();
      const [a, c] = await race(`Q5x2b#${n}`, [() => approve(i, 2, ka), () => accept(i, kc)]);
      const rel = await rels(i.g); const row = await db().get(`SELECT state, accepted_at FROM guardian_invitation WHERE id=?`, [i.id]);
      bump('q5x2b', `accept=${c.statusCode} approve=${a.statusCode}/${a.json().code ?? 'ok'}`);
      if (c.statusCode !== 200) roundBad('q5x2b', n, `accept ${cm(c)}`, acc);
      if (a.statusCode !== 200 && !(a.statusCode === 409 && ['INVITATION_NOT_ACCEPTED', 'VERSION_CONFLICT'].includes(a.json().code))) roundBad('q5x2b', n, `approve ${cm(a)}`, acc);
      if (rel !== (a.statusCode === 200 ? 1 : 0)) roundBad('q5x2b', n, `relationships=${rel} approve=${a.statusCode}`, acc);
      if (a.statusCode === 200 && !row.accepted_at) roundBad('q5x2b', n, 'approve 200 without accepted_at (Q5 violation)', acc);
      if (a.statusCode !== 200 && (await idemCount([ka])) !== 0) roundBad('q5x2b', n, 'approve loser stored idempotency', acc);
    }
    finish('Q5', 'q5x2b', acc);
  });

  it(`(a) Q5 ${N3}x3: approve vs approve vs accept (never-accepted invitation)`, async () => {
    const acc: string[] = [];
    for (let n = 0; n < N3; n++) {
      const i = await mkInvite(false); const k1 = keyOf(), k2 = keyOf(), kc = keyOf();
      const [a1, a2, c] = await race(`Q5x3#${n}`, [() => approve(i, 2, k1), () => approve(i, 2, k2), () => accept(i, kc)]);
      const wins = [a1, a2].filter((r) => r.statusCode === 200).length; const rel = await rels(i.g);
      bump('q5x3', `accept=${c.statusCode} approveWins=${wins}`);
      if (c.statusCode !== 200) roundBad('q5x3', n, `accept ${cm(c)}`, acc);
      if (wins > 1) roundBad('q5x3', n, 'two approve 200', acc);
      if (rel !== wins) roundBad('q5x3', n, `relationships=${rel} approveWins=${wins}`, acc);
      for (const [r, k] of [[a1, k1], [a2, k2]] as const) if (r.statusCode !== 200) { if (!(r.statusCode === 409)) roundBad('q5x3', n, `loser ${cm(r)}`, acc); if ((await idemCount([k])) !== 0) roundBad('q5x3', n, 'loser stored idempotency', acc); }
    }
    finish('Q5', 'q5x3', acc);
  });

  it(`(a) Q5 ${N3}x3: approve vs approve vs deny on an accepted invitation — exactly one winner, deny cannot be overridden`, async () => {
    const acc: string[] = [];
    for (let n = 0; n < N3; n++) {
      const i = await mkInvite(true); const k1 = keyOf(), k2 = keyOf(), kd = keyOf();
      const rs = await race(`Q5x3d#${n}`, [() => approve(i, 2, k1), () => approve(i, 2, k2), () => deny(i, 2, kd)]);
      const wins = rs.filter((r) => r.statusCode === 200).length; const rel = await rels(i.g);
      const row = await db().get(`SELECT state FROM guardian_invitation WHERE id=?`, [i.id]);
      const denyWon = rs[2].statusCode === 200;
      bump('q5x3d', denyWon ? 'deny-wins' : 'approve-wins');
      if (wins !== 1) roundBad('q5x3d', n, `winners=${wins} ${rs.map(cm).join(',')}`, acc);
      if (rel !== (denyWon ? 0 : 1)) roundBad('q5x3d', n, `relationships=${rel} denyWon=${denyWon} state=${row.state}`, acc);
      rs.forEach((r, k) => { if (r.statusCode !== 200 && r.statusCode !== 409) roundBad('q5x3d', n, `loser status ${cm(r)}`, acc); });
      const losersKeys = [k1, k2, kd].filter((_, k) => rs[k].statusCode !== 200);
      if ((await idemCount(losersKeys)) !== 0) roundBad('q5x3d', n, 'a loser stored an idempotency row', acc);
    }
    finish('Q5', 'q5x3d', acc);
  });

  // ================= (b) takeover =================
  /** delegate pass validated; revoked grant (dead); reservation expired by direct expires_at (deterministic case) */
  async function deadExpired() {
    await setMode('ENHANCED_SECURITY');
    const f = await fixture('delegate');
    const r = await reserveD(f.visit, f.del!);
    if (r.statusCode !== 200) throw new Error(`reserve ${cm(r)}`);
    const rid = String(r.json().reservationId);
    await db().run(`UPDATE delegation SET state='revoked' WHERE id=?`, [f.del]);
    await db().run(`UPDATE release_reservation SET expires_at=? WHERE id=?`, [new Date(Date.now() - 1500).toISOString(), rid]);
    return { ...f, rid };
  }
  const commitD = (del: string, rid: string, k = keyOf()) => post(`/v1/delegations/${del}/commit-consumption`, RCC, { reservationId: rid }, k);

  async function takeoverInvariants(test: string, n: number, f: any, acc: string[], wantTakeoverWins: 1 | null) {
    const parties = await db().all(`SELECT guardian_user_id, delegation_id FROM visit_party WHERE visit_id=? AND student_id=?`, [f.visit, J]);
    const grant = await db().get(`SELECT state, consumption_release_commit_id AS c FROM delegation WHERE id=?`, [f.del]);
    const commits = await count(`SELECT COUNT(*) AS c FROM release_reservation WHERE visit_id=? AND release_commit_id IS NOT NULL`, [f.visit]);
    const handed = await count(`SELECT COUNT(*) AS c FROM student_dismissal WHERE student_id=? AND state IN ('handed_over','release_authorized')`, [J]);
    if (parties.length !== 1) roundBad(test, n, `party rows=${parties.length}`, acc);
    if (parties[0]?.guardian_user_id && parties[0]?.delegation_id) roundBad(test, n, 'party is BOTH guardian and delegate (two released parties)', acc);
    return { parties, grant, commits, handed };
  }

  it(`(b) takeover ${N2}x2: takeover vs delegate commit (revoked grant, expired reservation, deterministic)`, async () => {
    const acc: string[] = [];
    for (let n = 0; n < N2; n++) {
      const f = await deadExpired(); const kt = keyOf(), kc = keyOf();
      const [t, c] = await race(`TKx2#${n}`, [() => takeover(f.visit, f.g, kt), () => commitD(f.del!, f.rid, kc)]);
      if (routeAbsent(t)) { na('Q3O2', 'takeover', 'route absent at this target'); return; }
      const s = await takeoverInvariants('tkx2', n, f, acc, 1);
      bump('tkx2', `takeover=${cm(t)} commit=${cm(c)}`);
      if (t.statusCode !== 200) roundBad('tkx2', n, `takeover must win exactly (dead pass + expired reservation) got ${cm(t)}`, acc);
      if (c.statusCode === 200) roundBad('tkx2', n, 'commit of REVOKED grant succeeded', acc);
      if (!(c.statusCode >= 400 && c.statusCode < 500)) roundBad('tkx2', n, `commit loser not 4xx ${cm(c)}`, acc);
      if (String(s.grant.state) !== 'revoked') roundBad('tkx2', n, `grant revived/changed to ${s.grant.state}`, acc);
      if (s.commits !== 0 || s.grant.c) roundBad('tkx2', n, 'a release commit/consumption was written', acc);
      if (!(s.parties[0]?.guardian_user_id === f.g && s.parties[0]?.delegation_id == null)) roundBad('tkx2', n, 'party not guardian-bound after takeover', acc);
      if ((await idemCount([kc])) !== 0) roundBad('tkx2', n, 'commit loser stored an idempotency row', acc);
    }
    finish('Q3O2', 'tkx2', acc);
  });

  it(`(b) takeover ${N3}x3: takeover vs takeover vs delegate commit — exactly one takeover wins`, async () => {
    const acc: string[] = [];
    for (let n = 0; n < N3; n++) {
      const f = await deadExpired(); const k1 = keyOf(), k2 = keyOf(), kc = keyOf();
      const rs = await race(`TKx3#${n}`, [() => takeover(f.visit, f.g, k1), () => takeover(f.visit, f.g, k2), () => commitD(f.del!, f.rid, kc)]);
      const s = await takeoverInvariants('tkx3', n, f, acc, 1);
      const wins = [rs[0], rs[1]].filter((r) => r.statusCode === 200).length;
      bump('tkx3', `takeoverWins=${wins} loser=${[rs[0], rs[1]].filter((r) => r.statusCode !== 200).map(cm).join('|') || '-'}`);
      if (wins !== 1) roundBad('tkx3', n, `takeover winners=${wins} ${rs.map(cm).join(',')}`, acc);
      for (const r of [rs[0], rs[1]]) if (r.statusCode !== 200 && !(r.statusCode === 409 && r.json().code === 'VISIT_PARTY_CONFLICT')) roundBad('tkx3', n, `takeover loser code ${cm(r)}`, acc);
      if (rs[2].statusCode === 200 || s.commits !== 0 || String(s.grant.state) !== 'revoked') roundBad('tkx3', n, `commit/revival ${cm(rs[2])} commits=${s.commits} grant=${s.grant.state}`, acc);
      if ((await count(`SELECT COUNT(*) AS c FROM audit_event WHERE action='visit_party.guardian_takeover' AND entity_id=?`, [String(s.parties.length ? (await db().get(`SELECT id FROM visit_party WHERE visit_id=? AND student_id=?`, [f.visit, J])).id : '')])) !== 1) roundBad('tkx3', n, 'takeover audit rows != 1', acc);
    }
    finish('Q3O2', 'tkx3', acc);
  });

  it(`(b) takeover ${N3}x3: takeover vs commit vs handoff — expired-reservation deterministic`, async () => {
    const acc: string[] = [];
    for (let n = 0; n < N3; n++) {
      const f = await deadExpired(); const kt = keyOf(), kc = keyOf(), kh = keyOf();
      const vr = await verify(f.visit, f.del!);
      const vid = vr.statusCode < 300 ? String(vr.json().verificationId) : undefined;
      const rs = await race(`TKh#${n}`, [() => takeover(f.visit, f.g, kt), () => commitD(f.del!, f.rid, kc), () => post(`/v1/dismissals/${f.dis}/handoff`, RCC, { expectedVersion: 1, visitId: f.visit, ...(vid ? { verificationId: vid } : {}) }, kh)]);
      const s = await takeoverInvariants('tkh', n, f, acc, 1);
      bump('tkh', `takeover=${rs[0].statusCode} commit=${rs[1].statusCode} handoff=${rs[2].statusCode}/${rs[2].json().code ?? 'ok'}`);
      if (rs[0].statusCode !== 200) roundBad('tkh', n, `takeover ${cm(rs[0])}`, acc);
      if (rs[1].statusCode === 200 || rs[2].statusCode === 200) roundBad('tkh', n, `commit/handoff succeeded on dead delegate ${rs.map(cm).join(',')}`, acc);
      if (s.handed !== 0 || s.commits !== 0) roundBad('tkh', n, `released parties: handed/authorized=${s.handed} commits=${s.commits}`, acc);
      if (String(s.grant.state) !== 'revoked') roundBad('tkh', n, `grant ${s.grant.state}`, acc);
      if ((await idemCount([kc, kh])) !== 0) roundBad('tkh', n, 'a loser stored an idempotency row', acc);
    }
    finish('Q3O2', 'tkh', acc);
  });

  /** TTL boundary: reserve with ttlMs=T, grant window ends at the same instant; fire concurrent requests at expires_at +/- jitter */
  async function ttlBoundary(label: string, ways: 2 | 3, rounds: number) {
    const acc: string[] = [];
    const T = 350;
    for (let n = 0; n < rounds; n++) {
      await setMode('ENHANCED_SECURITY');
      const f = await fixture('delegate', { windowEndMs: 60_000 });
      const r = await reserveD(f.visit, f.del!, T);
      if (r.statusCode !== 200) { roundBad(label, n, `reserve ${cm(r)}`, acc); continue; }
      const rid = String(r.json().reservationId);
      const exp = new Date((await db().get(`SELECT expires_at AS e FROM release_reservation WHERE id=?`, [rid])).e as any).getTime();
      await db().run(`UPDATE delegation SET window_end=? WHERE id=?`, [new Date(exp).toISOString(), f.del]); // grant window ends with the reservation (dead by clock, still 'active' row)
      const jitter = Math.floor(Math.random() * 41) - 20; // -20..+20 ms around expiry
      const wait = exp + jitter - Date.now(); if (wait > 0) await sleep(wait);
      const kt = keyOf(), kc = keyOf(), kh = keyOf();
      const fns = [() => takeover(f.visit, f.g, kt), () => commitD(f.del!, rid, kc)];
      if (ways === 3) fns.push(() => post(`/v1/dismissals/${f.dis}/handoff`, RCC, { expectedVersion: 1, visitId: f.visit }, kh));
      const rs = await race(`${label}#${n}`, fns);
      if (routeAbsent(rs[0])) { na('Q3O2', label, 'takeover route absent'); return; }
      const t = rs[0], c = rs[1];
      const parties = await db().all(`SELECT guardian_user_id, delegation_id FROM visit_party WHERE visit_id=? AND student_id=?`, [f.visit, J]);
      const grant = await db().get(`SELECT state, consumption_release_commit_id AS cc FROM delegation WHERE id=?`, [f.del]);
      const commits = await count(`SELECT COUNT(*) AS c FROM release_reservation WHERE visit_id=? AND release_commit_id IS NOT NULL`, [f.visit]);
      bump(label, `jitter${jitter < 0 ? '-' : '+'}: takeover=${t.statusCode} commit=${c.statusCode}${ways === 3 ? ` handoff=${rs[2].statusCode}` : ''}`.replace(/jitter[-+]: /, ''));
      if (t.statusCode === 200 && c.statusCode === 200) roundBad(label, n, 'TWO released parties: takeover 200 AND commit 200', acc);
      if (t.statusCode === 200 && (commits > 0 || grant.cc)) roundBad(label, n, 'takeover won but a commit/consumption exists', acc);
      if (c.statusCode === 200 && (parties[0]?.guardian_user_id || parties[0]?.delegation_id == null)) roundBad(label, n, 'commit won but party not the delegate', acc);
      if (c.statusCode === 200 && t.statusCode !== 409 && t.statusCode !== 200) roundBad(label, n, `unexpected takeover loser ${cm(t)}`, acc);
      if (parties.length !== 1) roundBad(label, n, `party rows=${parties.length}`, acc);
      if (parties[0]?.guardian_user_id && parties[0]?.delegation_id) roundBad(label, n, 'party guardian+delegate', acc);
      if (String(grant.state) === 'active' && c.statusCode !== 200 && t.statusCode === 200) { /* active row with ended window: dead by clock, not revived: acceptable */ }
      if (ways === 3 && rs[2].statusCode === 200) { const h = await count(`SELECT COUNT(*) AS c FROM student_dismissal WHERE id=? AND state IN ('release_authorized','handed_over')`, [f.dis]); if (h > 0 && t.statusCode === 200) roundBad(label, n, 'takeover 200 AND dismissal authorized', acc); }
      // loser retried later must stay refused (no revival)
      if (t.statusCode === 200) { const again = await commitD(f.del!, rid); if (again.statusCode === 200) roundBad(label, n, 'delegate commit succeeded AFTER takeover (revival)', acc); }
      if (c.statusCode === 200) { const again = await takeover(f.visit, f.g); if (again.statusCode === 200) roundBad(label, n, 'takeover succeeded AFTER a delegate commit', acc); }
    }
    return acc;
  }
  it(`(b) takeover vs delegate commit around the reservation TTL boundary ${N2}x2 (ttlMs=350, aligned at expires_at +/-20ms)`, async () => {
    const acc = await ttlBoundary('ttl2', 2, N2); if (acc) finish('Q3O2', 'ttl2', acc, `T=350ms`);
  });
  it(`(b) takeover vs commit vs handoff around the TTL boundary ${N3}x3`, async () => {
    const acc = await ttlBoundary('ttl3', 3, N3); if (acc) finish('Q3O2', 'ttl3', acc, `T=350ms`);
  });

  // ================= (c) sessions + return-to-class =================
  async function sessRace(label: string, ways: 2 | 3, rounds: number) {
    const acc: string[] = [];
    for (let n = 0; n < rounds; n++) {
      const date = freshDate(Date.UTC(2037, 0, 1)); const ids: string[] = [];
      for (let k = 0; k < ways; k++) {
        const c = await post('/v1/sessions', ADM, { schoolId: OAK, schoolDate: date, mode: 'ENHANCED_SECURITY', policyRevision: 1 });
        if (c.statusCode !== 201) { roundBad(label, n, `create ${cm(c)}`, acc); }
        ids.push(String(c.json().id ?? c.json().sessionId));
      }
      const keys = ids.map(keyOf);
      const rs = await race(`${label}#${n}`, ids.map((id, k) => () => post(`/v1/sessions/${id}/start`, ADM, { expectedVersion: 1 }, keys[k])));
      const wins = rs.filter((r) => r.statusCode === 200).length;
      const active = await count(`SELECT COUNT(*) AS c FROM dismissal_session WHERE school_id=? AND school_date=? AND status IN ('active','reopened')`, [OAK, date]);
      bump(label, `wins=${wins} losers=${rs.filter((r) => r.statusCode !== 200).map(cm).join('|') || '-'}`);
      if (wins !== 1) roundBad(label, n, `wins=${wins} ${rs.map(cm).join(',')}`, acc);
      if (active !== 1) roundBad(label, n, `active sessions=${active}`, acc);
      rs.forEach((r, k) => {
        if (r.statusCode !== 200 && !(r.statusCode === 409 && r.json().code === 'SESSION_DATE_ACTIVE')) roundBad(label, n, `loser code ${cm(r)}`, acc);
      });
      for (let k = 0; k < ids.length; k++) if (rs[k].statusCode !== 200) {
        const row = await db().get(`SELECT status, version FROM dismissal_session WHERE id=?`, [ids[k]]);
        if (String(row.status) !== 'draft' || Number(row.version) !== 1) roundBad(label, n, `loser session mutated ${JSON.stringify(row)}`, acc);
        if ((await idemCount([keys[k]])) !== 0) roundBad(label, n, 'loser stored idempotency', acc);
        const au = await count(`SELECT COUNT(*) AS c FROM audit_event WHERE session_id=?`, [ids[k]]); if (au !== 0) roundBad(label, n, `loser wrote ${au} audit rows`, acc);
        const dr = await count(`SELECT COUNT(*) AS c FROM student_dismissal WHERE session_id=?`, [ids[k]]); if (dr !== 0) roundBad(label, n, `loser seeded ${dr} dismissal rows`, acc);
      }
    }
    return acc;
  }
  it(`(c) concurrent session starts on one school-date ${N2}x2 — exactly 1 active, loser 409 SESSION_DATE_ACTIVE, loser writes nothing`, async () => { finish('SESS', 'sess2', await sessRace('sess2', 2, N2)); });
  it(`(c) concurrent session starts ${N3}x3 — exactly 1 active`, async () => { finish('SESS', 'sess3', await sessRace('sess3', 3, N3)); });

  /** guardian Enhanced round to release_authorized (handoff done) on a fresh date */
  async function authorizedRound() {
    const { sid, date } = await openSession(freshDate(Date.UTC(2038, 0, 1)));
    const { visit, dis } = await openVisit(sid);
    const g = await newGuardian();
    const arr = await post(`/v1/visits/${visit}/guardian-arrival`, VER, { studentId: J, guardianUserId: g }); if (arr.statusCode !== 200) throw new Error(`arrival ${cm(arr)}`);
    const rs = await post(`/v1/visits/${visit}/students/${J}/reserve-release`, RCC, { sessionId: sid, edgeEpoch: 1 }); if (rs.statusCode !== 200) throw new Error(`reserve ${cm(rs)}`);
    const c = await post(`/v1/release-reservations/${rs.json().reservationId}/commit-consumption`, RCC, {}); if (c.statusCode !== 200) throw new Error(`commit ${cm(c)}`);
    const ev0 = await dver(dis);
    const vv0 = Number((await db().get(`SELECT version FROM vehicle_visit WHERE id=?`, [visit])).version);
    const vr = await verify(visit, g, vv0); if (vr.statusCode >= 300) throw new Error(`verify ${cm(vr)}`);
    const h = await post(`/v1/dismissals/${dis}/handoff`, RCC, { expectedVersion: ev0, visitId: visit, verificationId: String(vr.json().verificationId) }); if (h.statusCode !== 200) throw new Error(`handoff ${cm(h)}`);
    return { sid, date, visit, dis, g, commitId: String(c.json().releaseCommitId), rid: String(rs.json().reservationId) };
  }
  async function rtcRace(label: string, ways: 2 | 3, rounds: number) {
    const acc: string[] = [];
    for (let n = 0; n < rounds; n++) {
      const f = await authorizedRound(); const ver = await dver(f.dis);
      const rtcBody = { expectedVersion: ver, reason: 'race return to class', responsibleStaffId: IDS.userOakTeacher };
      const kr = keyOf(), kc = keyOf(), kr2 = keyOf();
      const fns = [() => post(`/v1/dismissals/${f.dis}/return-to-class`, RCC, rtcBody, kr), () => post(`/v1/dismissals/${f.dis}/confirm-physical-handoff`, RCC, { expectedVersion: ver, releaseCommitId: f.commitId }, kc)];
      if (ways === 3) fns.push(() => post(`/v1/dismissals/${f.dis}/return-to-class`, RCC, rtcBody, kr2));
      const rs = await race(`${label}#${n}`, fns);
      if (routeAbsent(rs[0])) { na('RTC', label, 'return-to-class route absent at this target'); return; }
      const state = await dstate(f.dis);
      const rtcWins = [rs[0], ...(ways === 3 ? [rs[2]] : [])].filter((r) => r.statusCode === 200).length; const confirmWin = rs[1].statusCode === 200;
      const handed = await count(`SELECT COUNT(*) AS c FROM student_dismissal WHERE student_id=? AND state='handed_over' AND session_id=?`, [J, f.sid]);
      const res = await db().get(`SELECT release_commit_id AS c, invalidated_release_commit_id AS i FROM release_reservation WHERE id=?`, [f.rid]);
      bump(label, `rtcWins=${rtcWins} confirm=${confirmWin} final=${state}`);
      if (rtcWins + (confirmWin ? 1 : 0) !== 1) roundBad(label, n, `winners=${rtcWins + (confirmWin ? 1 : 0)} (want exactly 1 of RTC/confirm) ${rs.map(cm).join(',')}`, acc);
      if (confirmWin && (state !== 'handed_over' || handed !== 1)) roundBad(label, n, `confirm won but state=${state} handed=${handed}`, acc);
      if (rtcWins === 1 && (state !== 'expected' || handed !== 0 || res.c != null || String(res.i) !== f.commitId)) roundBad(label, n, `RTC won but state=${state} handed=${handed} commit=${res.c} inv=${res.i}`, acc);
      if (handed > 1) roundBad(label, n, 'two handed_over', acc);
      rs.forEach((r, k) => { if (r.statusCode !== 200 && r.statusCode !== 409) roundBad(label, n, `loser status ${cm(r)}`, acc); });
      const loserKeys = [kr, kc, ...(ways === 3 ? [kr2] : [])].filter((_, k) => rs[k].statusCode !== 200);
      if ((await idemCount(loserKeys)) !== 0) roundBad(label, n, 'loser stored idempotency', acc);
      if (state === 'handed_over') { const again = await post(`/v1/dismissals/${f.dis}/return-to-class`, RCC, { expectedVersion: await dver(f.dis), reason: 'after physical', responsibleStaffId: IDS.userOakTeacher }); if (again.statusCode === 200 || await dstate(f.dis) !== 'handed_over') roundBad(label, n, 'return-to-class erased/handled a physical handoff', acc); }
    }
    return acc;
  }
  it(`(c) return-to-class vs confirm-physical-handoff on the same student ${N2}x2`, async () => { const a = await rtcRace('rtc2', 2, N2); if (a) finish('RTC', 'rtc2', a); });
  it(`(c) return-to-class vs confirm vs duplicate return-to-class ${N3}x3`, async () => { const a = await rtcRace('rtc3', 3, N3); if (a) finish('RTC', 'rtc3', a); });

  // ================= (c2) return-to-class vs commit replay: lock-order (NF-20) =================
  async function rtcVsCommitRace(label: string, ways: 2 | 3, rounds: number) {
    const acc: string[] = [], dls: string[] = []; let fives = 0;
    try { await db().get(`SELECT invalidated_release_commit_id FROM release_reservation LIMIT 1`); } catch { na('RTCDLK', label, 'return-to-class (invalidated_release_commit_id) absent at this target'); return []; }
    for (let n = 0; n < rounds; n++) {
      const f = await authorizedRound(); const ver = await dver(f.dis);
      const fns = [() => post(`/v1/dismissals/${f.dis}/return-to-class`, RCC, { expectedVersion: ver, reason: 'race rtc vs commit replay', responsibleStaffId: IDS.userOakTeacher }, keyOf()),
        () => post(`/v1/release-reservations/${f.rid}/commit-consumption`, RCC, {}, keyOf())];
      if (ways === 3) fns.push(() => post(`/v1/release-reservations/${f.rid}/commit-consumption`, RCC, {}, keyOf()));
      const t0 = Date.now();
      const rs = await Promise.all(fns.map(async (fn) => { await jit(); return fn(); }));
      if (Date.now() - t0 > HANG_MS) acc.push(`#${n} hang`);
      const x5 = rs.filter((r) => r.statusCode >= 500); if (x5.length) { fives++; dls.push(`#${n} ${x5.map(cm).join(',')}`); }
      const st = await dstate(f.dis); const res = await db().get(`SELECT release_commit_id AS c, invalidated_release_commit_id AS i FROM release_reservation WHERE id=?`, [f.rid]);
      bump(label, rs.map((r) => r.statusCode).join('/') + ` final=${st}`);
      // invariant even under a deadlock-abort: state is either untouched (authorized) or fully returned (expected); never a half write
      if (!(st === 'release_authorized' && String(res.c) === f.commitId && res.i == null) && !(st === 'expected' && res.c == null && String(res.i) === f.commitId)) acc.push(`#${n} half-state state=${st} commit=${res.c} inv=${res.i}`);
      if (await count(`SELECT COUNT(*) AS c FROM student_dismissal WHERE student_id=? AND session_id=? AND state='handed_over'`, [J, f.sid]) > 0) acc.push(`#${n} handed_over`);
    }
    note(`DLK ${label}: rounds=${rounds} roundsWith5xx=${fives}`);
    finding('NF20', `${label}: return-to-class vs commit replay ${rounds}x${ways}: no 5xx/deadlock (rounds with 5xx=${fives})`, fives === 0, dls.slice(0, 4).join(' ; '));
    return acc;
  }
  it(`(c2) return-to-class vs commit-consumption replay ${N2}x2 (lock order)`, async () => { finish('RTCDLK', 'dlk2', await rtcVsCommitRace('dlk2', 2, N2), '(state invariants only; 5xx = FINDING NF-20)'); });
  it(`(c2) return-to-class vs 2 commit replays ${N3}x3 (lock order)`, async () => { finish('RTCDLK', 'dlk3', await rtcVsCommitRace('dlk3', 3, N3), '(state invariants only; 5xx = FINDING NF-20)'); });

  // ================= (d) mixed lock stress =================
  it(`(d) mixed lock stress >= ${STRESS} rounds: commit/handoff/hold/return-to-class/takeover/session-start in crossed random order`, async () => {
    const acc: string[] = [], dl: string[] = []; let rounds = 0, hangs = 0; let first5xx = '';
    const shuffle = <T,>(a: T[]) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    for (let n = 0; n < STRESS; n++) {
      const kind = n % 3; // 0: delegate dead pass (takeover crossed) 1: authorized (RTC/hold/confirm crossed) 2: committed (commit replay/hold/handoff/session-start crossed)
      const t0 = Date.now();
      let rs: any[] = []; let labels: string[] = [];
      let f: any;
      if (kind === 0) {
        f = await deadExpired(); const vr = await verify(f.visit, f.del!);
        const ops: Array<[string, () => Promise<any>]> = [
          ['takeover', () => takeover(f.visit, f.g)], ['commitD', () => commitD(f.del!, f.rid)],
          ['hold', async () => { await sleep(Math.random() * 6); return post(`/v1/dismissals/${f.dis}/hold`, RCC, { expectedVersion: 1, reason: 'stress hold', responsibleStaffId: VER }); }],
          ['handoff', () => post(`/v1/dismissals/${f.dis}/handoff`, RCC, { expectedVersion: 1, visitId: f.visit, ...(vr.statusCode < 300 ? { verificationId: String(vr.json().verificationId) } : {}) })],
          ['neutralReserve', () => post(`/v1/visits/${f.visit}/students/${J}/reserve-release`, RCC, { sessionId: SESS, edgeEpoch: 1 })],
        ];
        shuffle(ops); labels = ops.map((o) => o[0]); rs = await Promise.all(ops.map(async ([, fn]) => { await sleep(Math.random() * 4); return fn(); }));
        const parties = await db().all(`SELECT guardian_user_id, delegation_id FROM visit_party WHERE visit_id=?`, [f.visit]);
        const wins = (l: string) => rs[labels.indexOf(l)].statusCode === 200;
        if (wins('commitD')) acc.push(`#${n}(k0) revoked-grant commit won`);
        if (parties.some((p: any) => p.guardian_user_id && p.delegation_id)) acc.push(`#${n}(k0) two parties`);
        if ((await count(`SELECT COUNT(*) AS c FROM student_dismissal WHERE id=? AND state='handed_over'`, [f.dis])) > 0) acc.push(`#${n}(k0) handed_over on dead delegate`);
        if (String((await db().get(`SELECT state FROM delegation WHERE id=?`, [f.del])).state) !== 'revoked') acc.push(`#${n}(k0) grant revived`);
      } else if (kind === 1) {
        f = await authorizedRound(); const ver = await dver(f.dis);
        const ops: Array<[string, () => Promise<any>]> = [
          ['rtc', () => post(`/v1/dismissals/${f.dis}/return-to-class`, RCC, { expectedVersion: ver, reason: 'stress rtc', responsibleStaffId: IDS.userOakTeacher })],
          ['confirm', () => post(`/v1/dismissals/${f.dis}/confirm-physical-handoff`, RCC, { expectedVersion: ver, releaseCommitId: f.commitId })],
          ['hold', () => post(`/v1/dismissals/${f.dis}/hold`, RCC, { expectedVersion: ver, reason: 'stress hold', responsibleStaffId: VER })],
          ['commitReplay', () => post(`/v1/release-reservations/${f.rid}/commit-consumption`, RCC, {})],
          ['session2start', async () => { const c = await post('/v1/sessions', ADM, { schoolId: OAK, schoolDate: f.date, mode: 'ENHANCED_SECURITY', policyRevision: 1 }); return post(`/v1/sessions/${c.json().id ?? c.json().sessionId}/start`, ADM, { expectedVersion: 1 }); }],
        ];
        shuffle(ops); labels = ops.map((o) => o[0]); rs = await Promise.all(ops.map(async ([, fn]) => { await sleep(Math.random() * 4); return fn(); }));
        const st = await dstate(f.dis); const handed = await count(`SELECT COUNT(*) AS c FROM student_dismissal WHERE student_id=? AND state='handed_over' AND session_id=?`, [J, f.sid]);
        const winners = ['rtc', 'confirm', 'hold'].filter((l) => rs[labels.indexOf(l)].statusCode === 200);
        if (winners.length !== 1) acc.push(`#${n}(k1) exclusive winners=${winners.join('+') || 'none'} final=${st}`);
        if (handed > 1 || (handed === 1 && st !== 'handed_over')) acc.push(`#${n}(k1) handed=${handed} state=${st}`);
        if (rs[labels.indexOf('session2start')].statusCode === 200) acc.push(`#${n}(k1) second session started on an active date`);
      } else {
        const { sid, date } = await openSession(freshDate(Date.UTC(2039, 0, 1))); const w = await openVisit(sid); const g = await newGuardian();
        await post(`/v1/visits/${w.visit}/guardian-arrival`, VER, { studentId: J, guardianUserId: g });
        const rr = await post(`/v1/visits/${w.visit}/students/${J}/reserve-release`, RCC, { sessionId: sid, edgeEpoch: 1 });
        const ev0 = await dver(w.dis);
        const ops: Array<[string, () => Promise<any>]> = [
          ['commitA', () => post(`/v1/release-reservations/${rr.json().reservationId}/commit-consumption`, RCC, {})],
          ['commitB', () => post(`/v1/release-reservations/${rr.json().reservationId}/commit-consumption`, RCC, {})],
          ['hold', () => post(`/v1/dismissals/${w.dis}/hold`, RCC, { expectedVersion: ev0, reason: 'stress hold', responsibleStaffId: VER })],
          ['handoff', () => post(`/v1/dismissals/${w.dis}/handoff`, RCC, { expectedVersion: ev0, visitId: w.visit })],
          ['session2start', async () => { const c = await post('/v1/sessions', ADM, { schoolId: OAK, schoolDate: date, mode: 'ENHANCED_SECURITY', policyRevision: 1 }); return post(`/v1/sessions/${c.json().id ?? c.json().sessionId}/start`, ADM, { expectedVersion: 1 }); }],
        ];
        shuffle(ops); labels = ops.map((o) => o[0]); rs = await Promise.all(ops.map(async ([, fn]) => { await sleep(Math.random() * 4); return fn(); }));
        const commits = await count(`SELECT COUNT(*) AS c FROM release_reservation WHERE visit_id=? AND release_commit_id IS NOT NULL`, [w.visit]);
        const cw = ['commitA', 'commitB'].filter((l) => rs[labels.indexOf(l)].statusCode === 200).length;
        if (commits > 1) acc.push(`#${n}(k2) commits=${commits}`);
        if (cw > 1 && new Set(['commitA', 'commitB'].map((l) => String(rs[labels.indexOf(l)].json().releaseCommitId))).size > 1) acc.push(`#${n}(k2) two DIFFERENT commit ids`);
        if (await count(`SELECT COUNT(*) AS c FROM student_dismissal WHERE student_id=? AND session_id=? AND state='handed_over'`, [J, sid]) > 0) acc.push(`#${n}(k2) handed_over without confirm`);
        if (rs[labels.indexOf('session2start')].statusCode === 200) acc.push(`#${n}(k2) second session started`);
      }
      rounds++;
      const bad5 = rs.filter((r) => r.statusCode >= 500 || /40P01|deadlock detected/i.test(String(r.body)));
      if (bad5.length) { dl.push(`#${n}(k${kind}) 5xx/deadlock ${bad5.map(cm).join(',')} ops=${labels.join('>')}`); first5xx ||= String(bad5[0].body).slice(0, 160); }
      if (Date.now() - t0 > HANG_MS) { hangs++; acc.push(`#${n}(k${kind}) hang ${Date.now() - t0}ms`); }
    }
    note(`STRESS rounds=${rounds} (target ${STRESS}) hangs=${hangs} invariantViolations=${acc.length} 5xxRounds=${dl.length}`);
    REC['stress'] = { rounds, hangs, violations: acc.length, fiveXxRounds: dl.length, fiveXxByKind: dl.reduce((m: any, x) => { const k = /\(k(\d)\)/.exec(x)![1]; m[k] = (m[k] ?? 0) + 1; return m; }, {}) };
    // NF-20: 5xx/deadlock is reported as its own FINDING (invariants are asserted separately and still fail loud)
    finding('NF20', `stress ${rounds} rounds: no 5xx / 40P01 deadlock (5xxRounds=${dl.length}; first=${first5xx})`, dl.length === 0, dl.slice(0, 6).join(' ; '));
    if (rounds < 150) fail(`stress rounds ${rounds} < 150`);
    check('STRESS', `mixed crossed-order lock stress rounds=${rounds} (>=150) hangs=${hangs}: no hang, exclusive winners, single commit, single active session (invariants)${acc.length ? ' VIOLATIONS ' + acc.slice(0, 4).join(' ; ') : ''}`, acc.length === 0 && rounds >= 150, acc.slice(0, 8).join(' ; '));
  });
});
