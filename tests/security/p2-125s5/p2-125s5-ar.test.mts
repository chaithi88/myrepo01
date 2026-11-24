/** P2-125s5 (RG Security, Fri 2026-11-20 CT) independent AR-1/AR-2/AR-3 probe for Backend P2-123k-a (6de37649) per P2-120f ruling C1/C5/C6/C7.
 * Local synthetic only, no product code. PROBE_DRIVER=sqljs|pglite|pg  PROBE_EXPECT=fixed|baseline  PROBE_ROOT=<wt>/services/cloud-api
 * Bodies are sent as RAW JSON text (so 1e400 really parses to Infinity server-side; -0, 1.0, 1e2 are literal JSON numbers).
 * Sections: A1 omitted/derived  A2 valid-sent  A3 invalid matrix (422, fixed msg, no echo, no write incl. idempotency)  A4 key reuse after 422
 *           A5 mismatch 409 STALE_AUTHORIZATION (fixed msg, no echo, no write)  A6 check order (404 / ENHANCED_ONLY 403 / binding 403 / revoked 403 precede 409)
 *           A7 guardian party  L1-L6 laundering through handoff / idempotent replay  RACE verify vs revoke (+handoff) */
import { describe, it, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { DRIVER, IDS, J, RCC, VER, OAK, REC, note, openCtx, closeCtx, db, cm, ctx, post, check, finding, na, snap, diff, setMode, fixture, count, dstate, sleep, no5xx, authHeaders } from '../p2-125s2/r2-lib.mts';
const SESS = IDS.sessionOakEnhanced;
const MSG422 = 'authorizationRevision must be an integer from 1 to 2147483647';
const MSG409 = 'Authorization revision mismatch';
const raw = (url: string, actor: string, payload: string, key = randomUUID()) =>
  ctx.app.inject({ method: 'POST', url, headers: { ...authHeaders(actor, OAK, key), 'content-type': 'application/json' }, payload });
const vbody = (person: string, revTok?: string) => `{"driverPersonId":${JSON.stringify(person)},"approvedMethod":"staff_visual_id_check"${revTok === undefined ? '' : `,"authorizationRevision":${revTok}`}}`;
const verifyRaw = (visit: string, person: string, revTok?: string, key = randomUUID()) => raw(`/v1/visits/${visit}/driver-verifications`, VER, vbody(person, revTok), key);
const handoff = (dis: string, v: string, vid: string | null, k = randomUUID()) => post(`/v1/dismissals/${dis}/handoff`, RCC, { expectedVersion: 1, visitId: v, ...(vid ? { verificationId: vid } : {}) }, k);
const revoke = async (del: string, g: string) => post(`/v1/delegations/${del}/revoke`, g, { expectedVersion: Number((await db().get(`SELECT version FROM delegation WHERE id=?`, [del])).version), reason: 'p2-125s5 revoke' });
const resD = (v: string, del: string, k = randomUUID()) => post(`/v1/delegations/${del}/reserve-release`, RCC, { studentId: J, sessionId: SESS, visitId: v, authorizationRevision: 1, edgeEpoch: 1 }, k);
const commitD = (del: string, rid: string) => post(`/v1/delegations/${del}/commit-consumption`, RCC, { reservationId: rid });
/** delegate fixture + reservation (+ optional commit) so that a handoff is otherwise possible (handoff needs a committed release) */
async function staged(commit: boolean) { const f = await fixture('delegate'); const r = await resD(f.visit, f.del!); if (r.statusCode >= 300) throw new Error(`reserve ${cm(r)}`); const rid = String(js(r).reservationId);
  if (commit) { const c = await commitD(f.del!, rid); if (c.statusCode !== 200) throw new Error(`commit ${cm(c)}`); } return { ...f, rid }; }
const vrow = (id: string) => db().get(`SELECT authorization_revision AS rev, person_ref AS p FROM driver_verification WHERE id=?`, [id]);
const vcount = (visit: string) => count(`SELECT COUNT(*) AS c FROM driver_verification WHERE visit_id=?`, [visit]);
const js = (r: any) => { try { return r.json(); } catch { return {}; } };
const onlyKeys = (o: any, allowed: string[]) => Object.keys(o ?? {}).every((k) => allowed.includes(k));

describe(`P2-125s5 AR-1/2/3 [${DRIVER}/${process.env.PROBE_EXPECT ?? 'fixed'}]`, () => {
  before(async () => { await openCtx(); await setMode('ENHANCED_SECURITY'); });
  after(async () => { await closeCtx('s5-ar'); });

  it('A1/A2 omitted -> grant revision stored/echoed; sent valid (1, 1.0) accepted; server value wins over client (simulated live revision 3)', async () => {
    const f = await staged(true);
    const r = await verifyRaw(f.visit, f.del!); const row = r.statusCode === 201 ? await vrow(js(r).verificationId) : null;
    check('A1', `omitted -> 201, stored == echoed == grant revision 1 (${cm(r)} stored=${row?.rev} echo=${js(r).authorizationRevision})`, r.statusCode === 201 && Number(row?.rev) === 1 && js(r).authorizationRevision === 1);
    const h = await handoff(f.dis, f.visit, js(r).verificationId);
    check('A1', `omitted-revision verification + handoff -> 200 (${cm(h)})`, h.statusCode === 200);
    for (const tok of ['1', '1.0']) {
      const g = await fixture('delegate'); const s = await verifyRaw(g.visit, g.del!, tok); const sr = s.statusCode === 201 ? await vrow(js(s).verificationId) : null;
      check('A2', `sent ${tok} -> 201 stored 1 (${cm(s)} stored=${sr?.rev})`, s.statusCode === 201 && Number(sr?.rev) === 1 && js(s).authorizationRevision === 1);
    }
    // a grant whose revision is 3 (simulated by SQL; no product path does this on a live grant): omitted stores 3 (server-derived), sent 1 is stale
    const k = await fixture('delegate'); await db().run(`UPDATE delegation SET authorization_revision=3 WHERE id=?`, [k.del]);
    const o = await verifyRaw(k.visit, k.del!); const orow = o.statusCode === 201 ? await vrow(js(o).verificationId) : null;
    check('A1', `omitted on grant rev 3 -> stored/echo 3 (server value) (${cm(o)} stored=${orow?.rev})`, o.statusCode === 201 && Number(orow?.rev) === 3 && js(o).authorizationRevision === 3);
    const b = await snap(); const st = await verifyRaw(k.visit, k.del!, '1'); const dd = diff(b, await snap());
    check('A5', `sent 1 on grant rev 3 -> 409 STALE_AUTHORIZATION, no write (${cm(st)} diff=${dd})`, st.statusCode === 409 && js(st).code === 'STALE_AUTHORIZATION' && dd.length === 0);
  });

  it('A3 invalid raw values -> 422 VALIDATION, fixed message, no echo, no write (incl. no idempotency record); never 5xx', async () => {
    const f = await fixture('delegate');
    const big = '9'.repeat(400);
    const cases: [string, string][] = [
      ['0', '0'], ['-1', '-1'], ['-0', '-0'], ['2147483648', '2147483648'], ['2^53', '9007199254740992'], ['1.5', '1.5'], ['"1"', '"1"'], ['raw 1e400', '1e400'],
      ['400-digit literal (Infinity)', big], ['-1e400', '-1e400'], ['"Infinity"', '"Infinity"'], ['null', 'null'], ['true', 'true'], ['false', 'false'], ['[]', '[]'], ['[1]', '[1]'], ['{}', '{}'],
      ['""', '""'], ['"abc"', '"abc"'], ['100k-char digit string', JSON.stringify('7'.repeat(100_000))], ['100k-char letter string', JSON.stringify('Z'.repeat(100_000))], ['1e-7', '1e-7'], ['2147483647.5', '2147483647.5'],
    ];
    const matrix: string[] = [];
    for (const [label, tok] of cases) {
      const k = randomUUID();
      const b = await snap(); const r = await verifyRaw(f.visit, f.del!, tok, k); const dd = diff(b, await snap()); const j = js(r);
      const echo = /^[-0-9"]/.test(tok) && tok.replace(/"/g, '').length > 2 && !MSG422.includes(tok.replace(/"/g, '')) && String(r.body).includes(tok.replace(/"/g, '').slice(0, 40));
      matrix.push(`${label}=>${cm(r)}`);
      check('A3', `${label} -> 422 VALIDATION, message exact, body keys {code,message,requestId}, no echo, no write (${cm(r)} diff=${dd})`,
        r.statusCode === 422 && j.code === 'VALIDATION' && j.message === MSG422 && onlyKeys(j, ['code', 'message', 'requestId', 'details']) && !j.details && !echo && dd.length === 0);
    }
    // non-JSON token Infinity: body is not JSON at all -> parser 400, never 5xx, no write
    const b = await snap(); const inf = await verifyRaw(f.visit, f.del!, 'Infinity'); const dd = diff(b, await snap());
    check('A3', `bare Infinity (invalid JSON) -> 4xx parser error, not 5xx, no write (${cm(inf)})`, inf.statusCode >= 400 && inf.statusCode < 500 && dd.length === 0);
    matrix.push(`bare Infinity=>${cm(inf)}`);
    // 1e2 is the JSON integer 100 -> valid shape, then 409 (mismatch), proving parse-then-raw-check (not a lexical check)
    const e2 = await verifyRaw(f.visit, f.del!, '1e2');
    check('A3', `1e2 (== 100) is an integer -> passes 422 gate, then 409 STALE_AUTHORIZATION (${cm(e2)})`, e2.statusCode === 409 && js(e2).code === 'STALE_AUTHORIZATION');
    const mx = await verifyRaw(f.visit, f.del!, '2147483647');
    check('A3', `2147483647 (upper bound) passes the gate -> 409 mismatch (${cm(mx)})`, mx.statusCode === 409 && js(mx).code === 'STALE_AUTHORIZATION');
    note(`A3 matrix: ${matrix.join(' | ')}`);
    check('A3', `no verification row written by any invalid case`, (await vcount(f.visit)) === 0);
  });

  it('A4 a refused (422/409) request stores no idempotency record: corrected retry with the SAME key -> 201, not KEY_REUSE', async () => {
    for (const bad of ['0', '"7"', '99']) {
      const f = await fixture('delegate'); const k = randomUUID();
      const r1 = await verifyRaw(f.visit, f.del!, bad, k); const r2 = await verifyRaw(f.visit, f.del!, undefined, k);
      check('A4', `bad ${bad} (${cm(r1)}) then corrected omitted retry same key -> 201 (${cm(r2)})`, [409, 422].includes(r1.statusCode) && r2.statusCode === 201);
    }
  });

  it('A5 mismatch -> 409 STALE_AUTHORIZATION, fixed message, no revision echo, no write', async () => {
    const f = await fixture('delegate');
    for (const tok of ['2', '99', '2147483647']) {
      const b = await snap(); const r = await verifyRaw(f.visit, f.del!, tok); const dd = diff(b, await snap()); const j = js(r);
      check('A5', `sent ${tok} on rev 1 -> 409 STALE_AUTHORIZATION "${MSG409}", keys {code,message,requestId}, no write (${cm(r)} msg=${j.message} diff=${dd})`,
        r.statusCode === 409 && j.code === 'STALE_AUTHORIZATION' && j.message === MSG409 && onlyKeys(j, ['code', 'message', 'requestId']) && dd.length === 0);
    }
  });

  it('A6 check order: 404 and 403 (ENHANCED_ONLY, binding, revoked grant) come before 422/409', async () => {
    const f = await fixture('delegate');
    for (const tok of ['0', '99', 'null']) {
      const r = await verifyRaw(randomUUID(), f.del!, tok);
      check('A6', `unknown visit + revision ${tok} -> 404 (${cm(r)})`, r.statusCode === 404);
    }
    // wrong (unbound) person + mismatch -> binding 403 (not 409)
    const w = await verifyRaw(f.visit, randomUUID(), '99');
    check('A6', `unbound driverPersonId + mismatch 99 -> binding refusal (403 or 422 DRIVER_PERSON_MISMATCH), not 409 (${cm(w)})`, w.statusCode === 403 || (w.statusCode === 422 && js(w).code === 'DRIVER_PERSON_MISMATCH'));
    const w0 = await verifyRaw(f.visit, randomUUID(), '0');
    note(`A6 info: unbound driverPersonId + invalid 0 -> ${cm(w0)} (ruling: 422 after 404/ENHANCED_ONLY, may precede binding)`);
    // ENHANCED_ONLY: switch the session to STANDARD
    await setMode('STANDARD');
    try {
      for (const tok of ['0', '99']) {
        const r = await verifyRaw(f.visit, f.del!, tok);
        check('A6', `STANDARD session + revision ${tok} -> 403 ENHANCED_ONLY (${cm(r)})`, r.statusCode === 403 && js(r).code === 'ENHANCED_ONLY');
      }
    } finally { await setMode('ENHANCED_SECURITY'); }
    // revoked grant + old revision 1 or new revision 2 -> 403 (binding refuses a dead grant), never 409 that would leak the revision
    const g = await fixture('delegate'); const rv = await revoke(g.del!, g.g);
    for (const tok of ['1', '2', undefined]) {
      const b = await snap(); const r = await verifyRaw(g.visit, g.del!, tok); const dd = diff(b, await snap());
      check('A6', `revoked grant (${cm(rv)}) + revision ${tok ?? 'omitted'} -> 403, no write (${cm(r)} diff=${dd})`, r.statusCode === 403 && dd.length === 0);
    }
  });

  it('A7 guardian party: sent valid revision ignored, stored 0; invalid still 422', async () => {
    const f = await fixture('guardian');
    const r = await verifyRaw(f.visit, f.g, '12345'); const row = r.statusCode === 201 ? await vrow(js(r).verificationId) : null;
    check('A7', `guardian + 12345 -> 201 stored 0 echo 0, person_ref == guardian (${cm(r)} stored=${row?.rev})`, r.statusCode === 201 && Number(row?.rev) === 0 && js(r).authorizationRevision === 0 && String(row?.p) === f.g);
    const o = await verifyRaw(f.visit, f.g); const orow = o.statusCode === 201 ? await vrow(js(o).verificationId) : null;
    check('A7', `guardian omitted -> 201 stored 0 (${cm(o)})`, o.statusCode === 201 && Number(orow?.rev) === 0);
    for (const tok of ['null', '"7"', '0']) { const x = await verifyRaw(f.visit, f.g, tok); check('A7', `guardian + ${tok} -> 422 (${cm(x)})`, x.statusCode === 422 && js(x).code === 'VALIDATION'); }
  });

  it('L1-L6 a stale verification cannot be laundered through handoff or an idempotent replay (handoff otherwise possible: reservation/commit staged)', async () => {
    const tail = async (f: any) => ({ c: await commitD(f.del!, f.rid) });
    // L1 reserve -> revoke -> commit refused -> verify OMITTED refused -> handoff refused
    { const f = await staged(false); const rv = await revoke(f.del!, f.g); const { c } = await tail(f); const v = await verifyRaw(f.visit, f.del!);
      const h = await handoff(f.dis, f.visit, v.statusCode === 201 ? js(v).verificationId : null);
      check('L1', `reserve -> revoke ${cm(rv)} -> commit ${cm(c)} refused -> verify OMITTED ${cm(v)} refused -> handoff ${cm(h)} refused; dismissal unchanged`, rv.statusCode === 200 && c.statusCode >= 400 && c.statusCode < 500 && v.statusCode === 403 && h.statusCode === 403 && (await dstate(f.dis)) === 'ready_for_pickup'); }
    // L2 same with OLD revision 1 sent
    { const f = await staged(false); const rv = await revoke(f.del!, f.g); const { c } = await tail(f); const v = await verifyRaw(f.visit, f.del!, '1');
      const h = await handoff(f.dis, f.visit, v.statusCode === 201 ? js(v).verificationId : null);
      check('L2', `reserve -> revoke ${cm(rv)} -> commit ${cm(c)} -> verify OLD rev 1 ${cm(v)} refused -> handoff ${cm(h)} refused`, v.statusCode === 403 && h.statusCode === 403 && (await dstate(f.dis)) === 'ready_for_pickup'); }
    // L3 reserve -> verify OMITTED OK -> revoke -> commit refused -> handoff with that verification refused
    { const f = await staged(false); const v = await verifyRaw(f.visit, f.del!); const rv = await revoke(f.del!, f.g); const { c } = await tail(f);
      const h = await handoff(f.dis, f.visit, js(v).verificationId);
      check('L3', `reserve -> verify omitted ${cm(v)} -> revoke ${cm(rv)} -> commit ${cm(c)} -> handoff with that verification ${cm(h)} refused`, v.statusCode === 201 && c.statusCode >= 400 && h.statusCode === 403 && (await dstate(f.dis)) === 'ready_for_pickup'); }
    // L4 reserve -> verify SENT 1 OK -> revoke -> commit refused -> handoff refused
    { const f = await staged(false); const v = await verifyRaw(f.visit, f.del!, '1'); const rv = await revoke(f.del!, f.g); const { c } = await tail(f);
      const h = await handoff(f.dis, f.visit, js(v).verificationId);
      check('L4', `reserve -> verify sent 1 ${cm(v)} -> revoke ${cm(rv)} -> commit ${cm(c)} -> handoff ${cm(h)} refused`, v.statusCode === 201 && h.statusCode === 403 && (await dstate(f.dis)) === 'ready_for_pickup'); }
    // L5 verify OK (key K) -> revoke -> idempotent replay of K must not return the cached 201 (binding re-check)
    { const f = await staged(false); const k = randomUUID(); const v = await verifyRaw(f.visit, f.del!, undefined, k); await revoke(f.del!, f.g);
      const rp = await verifyRaw(f.visit, f.del!, undefined, k);
      check('L5', `verify ${cm(v)} key K -> revoke -> replay K refused (${cm(rp)}), still exactly 1 row`, v.statusCode === 201 && rp.statusCode >= 400 && rp.statusCode < 500 && (await vcount(f.visit)) === 1); }
    // L7 positive control: reserve -> commit -> verify omitted -> handoff 200 ; and committed-then-revoke (already_committed) -> verify omitted -> handoff (info: committed release proceeds)
    { const f = await staged(true); const v = await verifyRaw(f.visit, f.del!); const h = await handoff(f.dis, f.visit, js(v).verificationId);
      check('L7', `positive: reserve -> commit -> verify omitted ${cm(v)} -> handoff ${cm(h)} 200`, v.statusCode === 201 && h.statusCode === 200); }
    { const f = await staged(true); const rv = await revoke(f.del!, f.g); const v = await verifyRaw(f.visit, f.del!); const h = await handoff(f.dis, f.visit, v.statusCode === 201 ? js(v).verificationId : null);
      note(`L7 info: commit -> revoke ${cm(rv)} revocationStatus=${js(rv).revocationStatus} -> verify omitted ${cm(v)} -> handoff ${cm(h)} (already-committed release; staffAlertRecommended=${js(rv).staffAlertRecommended})`); }
  });

  it('RACE (reservation staged) verify (omitted / sent 1) vs revoke, delay sweep, then commit + handoff: no 5xx/40P01; a 201 is the pre-revoke revision; no handoff ever succeeds', async () => {
    const N = Number(process.env.PROBE_N ?? (DRIVER === 'pg' ? 60 : 16));
    const delays = [0, 1, 2, 4, 8, 12];
    const tally: Record<string, number> = {}; let v201 = 0, vRef = 0, bad = 0; const termRounds: string[] = []; const staleRounds: string[] = [];
    for (let i = 0; i < N; i++) {
      const f = await staged(false); const d = delays[i % delays.length]; const delayRevoke = i % 2 === 0; const sent = i % 4 < 2 ? undefined : '1';
      const vp = (async () => { if (!delayRevoke) await sleep(d); return verifyRaw(f.visit, f.del!, sent); })();
      const rp = (async () => { if (delayRevoke) await sleep(d); return revoke(f.del!, f.g); })();
      const [v, rv] = await Promise.all([vp, rp]); no5xx([v, rv], `RACE#${i}`);
      const g = await db().get(`SELECT state, authorization_revision AS rev FROM delegation WHERE id=?`, [f.del]);
      const rows = await vcount(f.visit); const row = v.statusCode === 201 ? await vrow(js(v).verificationId) : null;
      const c = await commitD(f.del!, f.rid);
      const h = await handoff(f.dis, f.visit, v.statusCode === 201 ? js(v).verificationId : null);
      // SAFETY (check): no 5xx; revoke wins the grant; commit refused; handoff refused; dismissal unchanged; response consistent with rows
      const safe = c.statusCode >= 400 && c.statusCode < 500 && rv.statusCode === 200 && String(g.state) === 'revoked' && Number(g.rev) === 2 && v.statusCode < 500 &&
        (v.statusCode === 201 ? rows === 1 : rows === 0) && h.statusCode === 403 && (await dstate(f.dis)) === 'ready_for_pickup';
      // EVIDENCE INTEGRITY (finding, NF-25 candidate): a 201 must attest the revision of a LIVE grant (1); a refusal should be the binding 403
      const terminal = v.statusCode === 201 && (Number(row?.rev) !== 1 || js(v).authorizationRevision !== 1);
      const stale409 = v.statusCode === 409 && js(v).code === 'STALE_AUTHORIZATION';
      if (terminal) termRounds.push(`#${i} v=${cm(v)} stored=${row?.rev} echo=${js(v).authorizationRevision} g=${g.state}/${g.rev}`);
      if (stale409) staleRounds.push(`#${i}`);
      const ok = safe;
      if (v.statusCode === 201) v201++; else vRef++;
      if (!ok) { bad++; note(`RACE#${i} SAFETY-VIOLATION v=${cm(v)} rv=${cm(rv)} c=${cm(c)} g=${JSON.stringify(g)} rows=${rows} row=${JSON.stringify(row)} h=${cm(h)}`); }
      const key = `${delayRevoke ? 'revoke' : 'verify'}+${d}ms sent=${sent ?? 'omit'}: v=${cm(v)} rv=${cm(rv)} h=${cm(h)}`; tally[key] = (tally[key] ?? 0) + 1;
    }
    note(`RACE tally ${JSON.stringify(tally)}`);
    check('RACE', `verify vs revoke x${N}: SAFETY (no 5xx/40P01, commit+handoff always refused, rows match response) violations=${bad}; verify201=${v201} refused=${vRef}`, bad === 0 && v201 > 0 && vRef > 0, `v201=${v201} vRef=${vRef}`);
    note(`RACE info: ${staleRounds.length} rounds refused 409 STALE_AUTHORIZATION (revoke committed between binding and revision read; refused, nothing written) ${staleRounds.join(',')}`);
    finding('RACE', `NF-25: a 201 verification never records a terminal (post-revoke) revision for a grant revoked mid-request (${termRounds.length}/${N})`, termRounds.length === 0, termRounds.join(' ; '));
  });
});
