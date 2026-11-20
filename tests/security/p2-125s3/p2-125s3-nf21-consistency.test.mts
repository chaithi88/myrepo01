// r2 2026-11-20: audit count query casts visit_party.id to TEXT (pg/PGlite 42883 text=uuid harness error in the Nov-12 run).
/** P2-125s3 (independent of Backend's P2-123i runs): NF-21 same-key retry CONSISTENCY, plus the beforeReplay -> assertDriverPersonBound path (P2-123e interplay).
 * Backend's/our earlier same-key matrix asserted only "no 5xx, <=1 effect". Here each round also asserts:
 *   - every concurrent response is a 2xx with the SAME body (modulo the `replay` flag) and the verificationId names the single stored row
 *   - exactly 1 effect row, exactly 1 idempotency_record for the key, exactly 1 audit row for the effect, party identity unchanged
 *   - same key + DIFFERENT body / DIFFERENT person -> 409 IDEMPOTENCY_KEY_REUSE (or the NF-14 422), never a second 2xx, never a row for the other person
 *   - after return-to-class: concurrent replays of the ORIGINAL key and fresh keys are refused (403), nothing written (beforeReplay re-check)
 * PROBE_EXPECT=fixed: any violation -> BAD (exit 1). baseline: REPRODUCED / HELD. Rounds PROBE_R2 (24) x2-way, PROBE_R3 (12) x4-way. */
import { describe, it, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { DRIVER, FIXED, IDS, J, RCC, VER, REC, note, openCtx, closeCtx, db, cm, post, check, setMode, fixture, count, dver, sleep, newGuardian, H, SEED_SCHOOL_DATE, OAK } from '../r2-lib.mts';
const N2 = Number(process.env.PROBE_R2 ?? 24), N4 = Number(process.env.PROBE_R3 ?? 12), JIT = Number(process.env.PROBE_JITTER ?? 6);
const jit = () => sleep(Math.random() * JIT);
const tally: Record<string, Record<string, number>> = {}; const bump = (t: string, k: string) => { (tally[t] ??= {})[k] = (tally[t][k] ?? 0) + 1; };
const vbody = (person: string, extra: object = {}) => ({ driverPersonId: person, approvedMethod: 'staff_visual_id_check', authorizationRevision: 1, expectedVersion: 1, ...extra });
const canon = (v: any): any => (Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v);
// key-order-insensitive (pg jsonb reorders keys of a stored replay); the `replay` flag is the only tolerated difference
const norm = (r: any) => { try { const j = r.json(); const { replay, ...rest } = j; return JSON.stringify(canon(rest)); } catch { return `nonjson:${r.statusCode}`; } };
const rows = (visit: string) => count(`SELECT COUNT(*) AS c FROM driver_verification WHERE visit_id=?`, [visit]);
const idem = (k: string) => count(`SELECT COUNT(*) AS c FROM idempotency_record WHERE key=?`, [k]);
const audV = (id: string) => count(`SELECT COUNT(*) AS c FROM audit_event WHERE action='driver_verification.recorded' AND entity_id=?`, [id]);
const partyH = async (visit: string) => H(JSON.stringify(await db().all(`SELECT id, student_id, guardian_user_id, delegation_id, source FROM visit_party WHERE visit_id=? ORDER BY id`, [visit])));
const bad = (acc: string[], n: number, m: string) => acc.push(`#${n} ${m}`);
function fin(test: string, acc: string[], extra = '') { REC[test] = { tally: tally[test] ?? {}, badRounds: acc.length }; check('NF21c', `${test}: ${acc.length ? acc.length + ' violated: ' + acc.slice(0, 4).join(' ; ') : 'all rounds hold'} ${extra} outcomes=${JSON.stringify(tally[test] ?? {})}`, acc.length === 0, acc.slice(0, 6).join(' ; ')); }
/** raw delegate fixture WITHOUT the validate call (so QR validate is the concurrent first write) */
async function delegateRaw() {
  await db().run(`DELETE FROM release_reservation WHERE student_id=?`, [J]); await db().run(`DELETE FROM student_dismissal WHERE student_id=?`, [J]);
  const visit = randomUUID(), dis = randomUUID(), g = await newGuardian(), del = randomUUID(), tok = `tok-${randomUUID()}`, now = Date.now();
  await db().run(`INSERT INTO vehicle_visit (id,tenant_id,school_id,session_id,lane_id,state,version) VALUES (?,?,?,?,'L1','queued',1)`, [visit, IDS.tenant, OAK, IDS.sessionOakEnhanced]);
  await db().run(`INSERT INTO visit_student (visit_id,student_id) VALUES (?,?)`, [visit, J]);
  await db().run(`INSERT INTO student_dismissal (id,tenant_id,school_id,session_id,student_id,visit_id,state,version) VALUES (?,?,?,?,?,?,'ready_for_pickup',1)`, [dis, IDS.tenant, OAK, IDS.sessionOakEnhanced, J, visit]);
  await db().run(`INSERT INTO delegation (id,tenant_id,school_id,student_id,delegate_name,delegate_contact,school_date,window_start,window_end,creator_user_id,authorization_revision,state,version)
    VALUES (?,?,?,?,'S3','x',?,?,?,?,1,'active',1)`, [del, IDS.tenant, OAK, J, SEED_SCHOOL_DATE, new Date(now - 3600_000).toISOString(), new Date(now + 86400_000).toISOString(), g]);
  await db().run(`INSERT INTO qr_presentation (id,delegation_id,nonce_hash,expires_at,key_version) VALUES (?,?,?,'2099-01-01T00:00:00.000Z',1)`, [randomUUID(), del, H(tok)]);
  return { visit, dis, g, del, tok };
}

describe(`P2-125s3 NF-21 same-key consistency (${DRIVER}, ${FIXED ? 'fixed' : 'baseline'})`, { concurrency: 1 }, () => {
  before(async () => { await openCtx(); await setMode('ENHANCED_SECURITY'); });
  after(async () => { note(`TALLY ${JSON.stringify(tally)}`); await closeCtx('s3-nf21-consistency-r2'); });

  for (const ways of [2, 4] as const) {
    it(`driver-verifications same-key x${ways}: identical bodies, 1 row/1 idem/1 audit, 0 5xx (${ways === 2 ? N2 : N4} rounds)`, async () => {
      const acc: string[] = []; const T = `dv_x${ways}`; const R = ways === 2 ? N2 : N4;
      for (let n = 0; n < R; n++) {
        const kind = n % 2 === 0 ? 'guardian' : 'delegate'; const f = await fixture(kind as any); const person = kind === 'guardian' ? f.g : f.del!; const k = randomUUID();
        const p0 = await partyH(f.visit);
        const rs = await Promise.all(Array.from({ length: ways }, async () => { await jit(); return post(`/v1/visits/${f.visit}/driver-verifications`, VER, vbody(person), k); }));
        const codes = rs.map((r) => r.statusCode).join('/'); const bodies = new Set(rs.map(norm)); const r1 = await rows(f.visit);
        const ids = new Set(rs.map((r) => { try { return String(r.json().verificationId); } catch { return 'x'; } }));
        const stored = await db().all(`SELECT id, person_ref FROM driver_verification WHERE visit_id=?`, [f.visit]);
        bump(T, `${kind} ${codes} rows=${r1} bodies=${bodies.size}`);
        if (rs.some((r) => r.statusCode >= 500)) bad(acc, n, `5xx ${rs.map(cm).join(',')} ${String(rs.find((r) => r.statusCode >= 500)?.body).slice(0, 120)}`);
        if (rs.some((r) => r.statusCode !== 201)) bad(acc, n, `non-201 ${rs.map(cm).join(',')}`);
        if (bodies.size !== 1) bad(acc, n, `inconsistent bodies ${[...bodies].join(' | ').slice(0, 300)}`);
        if (r1 !== 1) bad(acc, n, `rows=${r1}`);
        if ((await idem(k)) !== 1) bad(acc, n, `idempotency rows=${await idem(k)}`);
        if (stored.length === 1) { if (!ids.has(String(stored[0].id)) || ids.size !== 1) bad(acc, n, `response id(s) ${[...ids]} != stored ${stored[0].id}`); if (await audV(String(stored[0].id)) !== 1) bad(acc, n, `audit rows=${await audV(String(stored[0].id))}`); if (String(stored[0].person_ref).toLowerCase() !== person.toLowerCase()) bad(acc, n, `person_ref ${stored[0].person_ref} != bound ${person}`); }
        if ((await partyH(f.visit)) !== p0) bad(acc, n, 'visit_party identity changed');
        // sequential replay afterwards: same 201 body, no new rows
        const again = await post(`/v1/visits/${f.visit}/driver-verifications`, VER, vbody(person), k);
        if (again.statusCode !== 201 || norm(again) !== [...bodies][0] || (await rows(f.visit)) !== 1) bad(acc, n, `sequential replay ${cm(again)} rows=${await rows(f.visit)}`);
      }
      fin(T, acc);
    });
  }

  it(`driver-verifications same key, DIFFERENT body concurrent (evidenceReference A vs B): exactly one 201, other 409, 1 row (${N2} rounds)`, async () => {
    const acc: string[] = []; const T = 'dv_diffbody';
    for (let n = 0; n < N2; n++) {
      const f = await fixture('guardian'); const k = randomUUID();
      const rs = await Promise.all(['A', 'B'].map(async (e) => { await jit(); return post(`/v1/visits/${f.visit}/driver-verifications`, VER, vbody(f.g, { evidenceReference: `ev-${e}` }), k); }));
      const ok = rs.filter((r) => r.statusCode === 201), conf = rs.filter((r) => r.statusCode === 409 && r.json().code === 'IDEMPOTENCY_KEY_REUSE');
      bump(T, rs.map(cm).sort().join(' + '));
      if (rs.some((r) => r.statusCode >= 500)) bad(acc, n, `5xx ${rs.map(cm).join(',')}`);
      if (!(ok.length === 1 && conf.length === 1)) bad(acc, n, `want exactly one 201 + one 409 KEY_REUSE got ${rs.map(cm).join(',')}`);
      if ((await rows(f.visit)) !== 1 || (await idem(k)) !== 1) bad(acc, n, `rows=${await rows(f.visit)} idem=${await idem(k)}`);
      const stored = await db().get(`SELECT id FROM driver_verification WHERE visit_id=?`, [f.visit]);
      if (ok[0] && String(ok[0].json().verificationId) !== String(stored?.id)) bad(acc, n, 'winner body does not name the stored row');
      const seq = await post(`/v1/visits/${f.visit}/driver-verifications`, VER, vbody(f.g, { evidenceReference: 'ev-C' }), k);
      if (seq.statusCode !== 409) bad(acc, n, `sequential third body ${cm(seq)}`);
    }
    fin(T, acc);
  });

  it(`driver-verifications same key, DIFFERENT PERSON: never a second 2xx / relabel / row for the other person (sequential + concurrent, ${N2} rounds)`, async () => {
    const acc: string[] = []; const T = 'dv_diffperson';
    for (let n = 0; n < N2; n++) {
      const f = await fixture(n % 2 ? 'delegate' : 'guardian'); const person = n % 2 ? f.del! : f.g; const other = n % 2 ? f.g : await newGuardian(); const k = randomUUID();
      const p0 = await partyH(f.visit);
      // concurrent: bound person + other person with the SAME key
      const rs = await Promise.all([person, other].map(async (p) => { await jit(); return post(`/v1/visits/${f.visit}/driver-verifications`, VER, vbody(p), k); }));
      bump(T, `conc ${rs.map(cm).join('+')}`);
      if (rs.some((r) => r.statusCode >= 500)) bad(acc, n, `5xx ${rs.map(cm).join(',')}`);
      if (rs[1].statusCode < 300) bad(acc, n, `OTHER person got a 2xx: ${cm(rs[1])}`);
      if (rs[0].statusCode !== 201) bad(acc, n, `bound person ${cm(rs[0])}`);
      const prs = await db().all(`SELECT person_ref FROM driver_verification WHERE visit_id=?`, [f.visit]);
      if (prs.length !== 1 || String(prs[0].person_ref).toLowerCase() !== person.toLowerCase()) bad(acc, n, `rows ${JSON.stringify(prs)}`);
      // sequential reuse of the stored key with the other person
      const b4 = await rows(f.visit); const seq = await post(`/v1/visits/${f.visit}/driver-verifications`, VER, vbody(other), k);
      if (seq.statusCode < 400 || seq.statusCode >= 500 || (await rows(f.visit)) !== b4) bad(acc, n, `sequential other-person reuse ${cm(seq)} rows ${b4}->${await rows(f.visit)}`);
      if ((await partyH(f.visit)) !== p0) bad(acc, n, 'visit_party changed');
    }
    fin(T, acc);
  });

  for (const ways of [2, 4] as const) {
    it(`QR validate same-key x${ways} (unvalidated pass): identical bodies, 1 visit_party, 1 audit, 1 idem, 0 5xx (${ways === 2 ? N2 : N4} rounds)`, async () => {
      const acc: string[] = []; const T = `qr_x${ways}`; const R = ways === 2 ? N2 : N4;
      for (let n = 0; n < R; n++) {
        const f = await delegateRaw(); const k = randomUUID(); const body = { opaqueToken: f.tok, visitId: f.visit };
        const rs = await Promise.all(Array.from({ length: ways }, async () => { await jit(); return post('/v1/qr-presentations/validate', VER, body, k); }));
        const bodies = new Set(rs.map(norm)); const parties = await db().all(`SELECT delegation_id, guardian_user_id FROM visit_party WHERE visit_id=?`, [f.visit]);
        const aud = await count(`SELECT COUNT(*) AS c FROM audit_event WHERE action='visit_party.qr_validate_record' AND entity_id IN (SELECT CAST(id AS TEXT) FROM visit_party WHERE visit_id=?)`, [f.visit]);
        bump(T, `${rs.map((r) => r.statusCode).join('/')} bodies=${bodies.size} parties=${parties.length}`);
        if (rs.some((r) => r.statusCode >= 500)) bad(acc, n, `5xx ${rs.map(cm).join(',')} ${String(rs.find((r) => r.statusCode >= 500)?.body).slice(0, 120)}`);
        if (rs.some((r) => r.statusCode !== 200 || r.json().valid !== true)) bad(acc, n, `not all 200/valid ${rs.map(cm).join(',')}`);
        if (bodies.size !== 1) bad(acc, n, `inconsistent bodies ${[...bodies].join(' | ').slice(0, 400)}`);
        if (parties.length !== 1 || String(parties[0].delegation_id) !== f.del || parties[0].guardian_user_id != null) bad(acc, n, `parties ${JSON.stringify(parties)}`);
        if (aud !== 1) bad(acc, n, `qr audit rows=${aud}`);
        if ((await idem(k)) !== 1) bad(acc, n, `idem rows=${await idem(k)}`);
        const seq = await post('/v1/qr-presentations/validate', VER, body, k);
        if (seq.statusCode !== 200 || seq.json().valid !== true) bad(acc, n, `sequential replay ${cm(seq)}`);
      }
      fin(T, acc);
    });
  }

  it(`QR validate same key, DIFFERENT body (other token / other visit): never a second valid:true effect; 409 on concurrent loser (${N2} rounds)`, async () => {
    const acc: string[] = []; const T = 'qr_diffbody';
    for (let n = 0; n < N2; n++) {
      const a = await delegateRaw(); const b = await delegateRaw(); const k = randomUUID();
      const rs = await Promise.all([{ opaqueToken: a.tok, visitId: a.visit }, { opaqueToken: b.tok, visitId: b.visit }].map(async (bd) => { await jit(); return post('/v1/qr-presentations/validate', VER, bd, k); }));
      bump(T, rs.map(cm).sort().join(' + '));
      if (rs.some((r) => r.statusCode >= 500)) bad(acc, n, `5xx ${rs.map(cm).join(',')}`);
      const okN = rs.filter((r) => r.statusCode === 200 && r.json().valid === true).length;
      const confN = rs.filter((r) => r.statusCode === 409 && r.json().code === 'IDEMPOTENCY_KEY_REUSE').length;
      const pa = await count(`SELECT COUNT(*) AS c FROM visit_party WHERE visit_id IN (?,?)`, [a.visit, b.visit]);
      // both validations are legitimate independent effects only if each is a different actor/key; same key => at most ONE stored record; second request must not be a silent 2xx replay of the other's body
      if ((await idem(k)) !== 1) bad(acc, n, `idem rows=${await idem(k)}`);
      if (okN === 2) bad(acc, n, `two valid:true 200s for ONE key with different bodies (loser replayed the winner's body?) ${rs.map((r) => norm(r).slice(0, 80)).join(' || ')}`);
      if (confN !== 1 && okN !== 1) bad(acc, n, `unexpected ${rs.map(cm).join(',')}`);
      void pa;
    }
    fin(T, acc);
  });

  it(`after return-to-class: concurrent replays of the ORIGINAL verification key x2 and fresh keys are refused (403), nothing written (${N2} rounds)`, async () => {
    const acc: string[] = []; const T = 'dv_replay_after_rtc';
    for (let n = 0; n < N2; n++) {
      await setMode('ENHANCED_SECURITY'); const f = await fixture('delegate'); const person = f.del!;
      const rs0 = await post(`/v1/delegations/${f.del}/reserve-release`, RCC, { studentId: J, sessionId: IDS.sessionOakEnhanced, visitId: f.visit, authorizationRevision: 1, edgeEpoch: 1 }); if (rs0.statusCode !== 200) throw new Error(`reserve ${cm(rs0)}`);
      const rid = String(rs0.json().reservationId); const c = await post(`/v1/delegations/${f.del}/commit-consumption`, RCC, { reservationId: rid }); if (c.statusCode !== 200) throw new Error(`commit ${cm(c)}`);
      const k1 = randomUUID(); const v1 = await post(`/v1/visits/${f.visit}/driver-verifications`, VER, vbody(person), k1); if (v1.statusCode !== 201) throw new Error(`verify ${cm(v1)}`);
      const h = await post(`/v1/dismissals/${f.dis}/handoff`, RCC, { expectedVersion: 1, visitId: f.visit, verificationId: String(v1.json().verificationId) }); if (h.statusCode !== 200) throw new Error(`handoff ${cm(h)}`);
      const rtc = await post(`/v1/dismissals/${f.dis}/return-to-class`, RCC, { expectedVersion: await dver(f.dis), reason: 's3 rtc', responsibleStaffId: IDS.userOakTeacher }); if (rtc.statusCode !== 200) throw new Error(`rtc ${cm(rtc)}`);
      const w = async () => ({ ver: await rows(f.visit), idem: await count(`SELECT COUNT(*) AS c FROM idempotency_record`), aud: await count(`SELECT COUNT(*) AS c FROM audit_event`), party: await partyH(f.visit) });
      const w0 = await w(); const kf = randomUUID();
      const rs = await Promise.all([k1, k1, kf, kf].map(async (k) => { await jit(); return post(`/v1/visits/${f.visit}/driver-verifications`, VER, vbody(person), k); }));
      const w1 = await w(); bump(T, rs.map((r) => r.statusCode).join('/'));
      if (rs.some((r) => r.statusCode >= 500)) bad(acc, n, `5xx ${rs.map(cm).join(',')}`);
      if (rs.some((r) => r.statusCode < 400)) bad(acc, n, `2xx after RTC ${rs.map(cm).join(',')}`);
      if (JSON.stringify(w0) !== JSON.stringify(w1)) bad(acc, n, `wrote after RTC ${JSON.stringify(w0)} -> ${JSON.stringify(w1)}`);
    }
    fin(T, acc);
  });
});
