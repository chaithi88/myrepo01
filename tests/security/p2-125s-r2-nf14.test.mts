/** P2-125s: NF-14 (driverPersonId must equal the server-resolved recorded pickup person) under REPLAY and RACE. Local synthetic only. Fixed mode fails loud.
 * Guardian party: person = guardian user id. Delegate party: person = THIS delegation id (never its creator guardian). Only 2xx responses are idempotency-stored.
 * Rounds: 24 x 2-way, 12 x 3-way (PROBE_R2/PROBE_R3), random 0..8ms start jitter. */
import { describe, it, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { DRIVER, FIXED, IDS, J, RCC, VER, REC, note, openCtx, closeCtx, db, cm, post, check, finding, snap, diff, setMode, fixture, count, sleep, no5xx } from './r2-lib.mts';
const N2 = Number(process.env.PROBE_R2 ?? 24), N3 = Number(process.env.PROBE_R3 ?? 12), JIT = Number(process.env.PROBE_JITTER ?? 8);
const jit = () => sleep(Math.random() * JIT);
const ver = (v: string, person: string, k = randomUUID(), rev = 1) => post(`/v1/visits/${v}/driver-verifications`, VER, { driverPersonId: person, approvedMethod: 'staff_visual_id_check', authorizationRevision: rev, expectedVersion: 1 }, k);
const takeover = (visit: string, g: string) => post(`/v1/visits/${visit}/guardian-takeover`, VER, { studentId: J, guardianUserId: g });
const rows = (v: string) => db().all(`SELECT id, person_ref, recorded_at FROM driver_verification WHERE visit_id=? ORDER BY recorded_at, id`, [v]);
const tally: Record<string, Record<string, number>> = {}; const bump = (t: string, k: string) => { (tally[t] ??= {})[k] = (tally[t][k] ?? 0) + 1; };

describe(`P2-125s NF-14 replay + race (${DRIVER}, ${FIXED ? 'fixed' : 'baseline'})`, { concurrency: 1 }, () => {
  before(openCtx); after(async () => { note(`TALLY ${JSON.stringify(tally)}`); await closeCtx('nf14'); });

  it('replay: wrong person refused (fresh + replay, no row); right person cached replay identical; same key + other person -> 409 key reuse', async () => {
    await setMode('ENHANCED_SECURITY'); const f = await fixture('guardian'); const other = (await fixture('guardian')).g; // second fixture resets J's dismissal; use only f.visit/f.g afterwards
    const f2 = await fixture('guardian');
    const k1 = randomUUID(); const s0 = await snap();
    const a = await ver(f2.visit, f.g, k1); const b = await ver(f2.visit, f.g, k1); const ch = diff(s0, await snap()).filter((t) => !t.startsWith('idempotency_record'));
    check('NF14', `wrong person (another guardian) FRESH ${cm(a)} and REPLAY ${cm(b)} both refused 422, no driver_verification row`, a.statusCode === 422 && b.statusCode === 422 && (await rows(f2.visit)).length === 0 && ch.every((t) => !t.startsWith('driver_verification')), `${cm(a)} ${cm(b)} ch=${ch}`, { expectGapAtControl: true });
    const k2 = randomUUID(); const r1 = await ver(f2.visit, f2.g, k2); const r2 = await ver(f2.visit, f2.g, k2);
    check('NF14', `right person FRESH ${cm(r1)} + REPLAY ${cm(r2)}: identical verificationId, exactly one row, person_ref = guardian`, r1.statusCode === 201 && r2.statusCode === 201 && r1.json().verificationId === r2.json().verificationId && (await rows(f2.visit)).length === 1 && (await rows(f2.visit))[0].person_ref === f2.g, `${cm(r1)} ${cm(r2)}`);
    const s1 = await snap(); const r3 = await ver(f2.visit, other, k2); const ch3 = diff(s1, await snap());
    check('NF14', `same key + DIFFERENT person -> 409 IDEMPOTENCY_KEY_REUSE, no write (observed ${cm(r3)} changed=${ch3.join(',') || 'none'})`, r3.statusCode === 409 && ch3.length === 0, `${cm(r3)} ${ch3}`);
    // delegate party: person must be the delegation id, never the creator guardian
    const d = await fixture('delegate'); const s2 = await snap();
    const c = await ver(d.visit, d.g); const cc = diff(s2, await snap()).filter((t) => t.startsWith('driver_verification'));
    check('NF14', `delegate party: creator guardian id as person refused (observed ${cm(c)}), no row`, c.statusCode === 422 && cc.length === 0, `${cm(c)} ${cc}`, { expectGapAtControl: true });
    const ok = await ver(d.visit, d.del!); check('NF14', `delegate party: the delegation id as person accepted (${cm(ok)}), stored person_ref = delegation id`, ok.statusCode === 201 && (await rows(d.visit))[0]?.person_ref === d.del, cm(ok));
  });

  it('replay after party change (delegate -> guardian takeover): old delegate-bound verification key replay and fresh delegate-person verify refused; guardian person accepted', async () => {
    await setMode('ENHANCED_SECURITY'); const f = await fixture('delegate'); const k = randomUUID();
    const v0 = await ver(f.visit, f.del!, k); if (v0.statusCode !== 201) throw new Error(`pre-takeover verify ${cm(v0)}`);
    const rs = await post(`/v1/delegations/${f.del}/reserve-release`, RCC, { studentId: J, sessionId: IDS.sessionOakEnhanced, visitId: f.visit, authorizationRevision: 1, edgeEpoch: 1 }); if (rs.statusCode !== 200) throw new Error(`reserve ${cm(rs)}`);
    await db().run(`UPDATE delegation SET state='revoked' WHERE id=?`, [f.del]); await db().run(`UPDATE release_reservation SET expires_at=? WHERE id=?`, [new Date(Date.now() - 1500).toISOString(), String(rs.json().reservationId)]);
    const t = await takeover(f.visit, f.g); if (t.statusCode !== 200) throw new Error(`takeover ${cm(t)}`);
    const n0 = (await rows(f.visit)).length; const s0 = await snap();
    const rp = await ver(f.visit, f.del!, k); const fr = await ver(f.visit, f.del!); const ch = diff(s0, await snap()).filter((x) => x.startsWith('driver_verification') || x.startsWith('visit_party'));
    check('NF14', `after takeover: REPLAY of old delegate verification key ${cm(rp)} and FRESH delegate-person verify ${cm(fr)} are refused 4xx; no new verification/party write`, rp.statusCode >= 400 && rp.statusCode < 500 && fr.statusCode >= 400 && fr.statusCode < 500 && (await rows(f.visit)).length === n0 && ch.length === 0, `${cm(rp)} ${cm(fr)} ch=${ch}`);
    const gv = await ver(f.visit, f.g); check('NF14', `after takeover the GUARDIAN person is accepted (${cm(gv)}) and stored as the guardian`, gv.statusCode === 201 && (await rows(f.visit)).some((r: any) => r.person_ref === f.g), cm(gv));
    const party = await db().all(`SELECT guardian_user_id, delegation_id FROM visit_party WHERE visit_id=?`, [f.visit]);
    check('NF14', 'party is the guardian only (never relabelled back to the delegate by the replay)', party.length === 1 && party[0].guardian_user_id === f.g && party[0].delegation_id == null, JSON.stringify(party));
  });

  async function replayRace(label: string, ways: number, rounds: number) {
    const bad: string[] = [];
    for (let n = 0; n < rounds; n++) {
      await setMode('ENHANCED_SECURITY'); const f = await fixture('guardian'); const k = randomUUID();
      const rs = await Promise.all(Array.from({ length: ways }, async () => { await jit(); return ver(f.visit, f.g, k); }));
      try { no5xx(rs, `${label}#${n}`); } catch (e: any) { bad.push(String(e.message).slice(0, 160)); }
      const rr = await rows(f.visit); const ids = new Set(rs.filter((r) => r.statusCode === 201).map((r) => String(r.json().verificationId)));
      bump(label, rs.map((r) => r.statusCode).sort().join('/'));
      if (rr.length !== 1) bad.push(`#${n} rows=${rr.length}`); if (ids.size > 1) bad.push(`#${n} ${ids.size} different verificationIds`);
      if (rs.some((r) => r.statusCode !== 201 && r.statusCode !== 409)) bad.push(`#${n} status ${rs.map(cm).join(',')}`);
      if (rr[0] && rr[0].person_ref !== f.g) bad.push(`#${n} person_ref ${rr[0].person_ref}`);
    }
    check('NF14R', `${label} same-key replay race ${rounds}x${ways}: exactly one row, all 201 same id (or in-flight 409), no 5xx; outcomes=${JSON.stringify(tally[label])}`, bad.length === 0, bad.slice(0, 5).join(' ; '));
  }
  it(`race: same key x2 (${N2}) / x3 (${N3})`, async () => { await replayRace('rep2', 2, N2); await replayRace('rep3', 3, N3); });

  async function wrongRight(label: string, wrongs: number, rounds: number) {
    const bad: string[] = [];
    for (let n = 0; n < rounds; n++) {
      await setMode('ENHANCED_SECURITY'); const kind = n % 2 ? 'delegate' : 'guardian'; const f = await fixture(kind as any); const bound = kind === 'delegate' ? f.del! : f.g;
      const ops = [...Array.from({ length: wrongs }, () => async () => { await jit(); return ver(f.visit, kind === 'delegate' ? f.g : randomUUID()); }), async () => { await jit(); return ver(f.visit, bound); }];
      const rs = await Promise.all(ops.map((o) => o()));
      try { no5xx(rs, `${label}#${n}`); } catch (e: any) { bad.push(String(e.message).slice(0, 160)); }
      const rr = await rows(f.visit); bump(label, `${kind}: wrong=${rs.slice(0, wrongs).map((r) => r.statusCode).join('/')} right=${rs[wrongs].statusCode}`);
      if (rs[wrongs].statusCode !== 201) bad.push(`#${n} right person ${cm(rs[wrongs])}`);
      if (rs.slice(0, wrongs).some((r) => r.statusCode !== 422)) bad.push(`#${n} wrong person not 422: ${rs.slice(0, wrongs).map(cm)}`);
      if (rr.length !== 1 || rr.some((r: any) => r.person_ref !== bound)) bad.push(`#${n} rows=${rr.length} refs=${rr.map((r: any) => r.person_ref)}`);
    }
    check('NF14R', `${label} wrong-person vs right-person race ${rounds}x${wrongs + 1} (guardian+delegate parties): wrong refused 422 + wrote nothing, exactly one row bound to the recorded person; outcomes=${JSON.stringify(tally[label])}`, bad.length === 0, bad.slice(0, 5).join(' ; '), { expectGapAtControl: true });
  }
  it(`race: wrong vs right person x2 (${N2}) / x3 (${N3})`, async () => { await wrongRight('wr2', 1, N2); await wrongRight('wr3', 2, N3); });

  async function takeoverRace(label: string, rounds: number) {
    const bad: string[] = [];
    for (let n = 0; n < rounds; n++) {
      await setMode('ENHANCED_SECURITY'); const f = await fixture('delegate');
      const rs0 = await post(`/v1/delegations/${f.del}/reserve-release`, RCC, { studentId: J, sessionId: IDS.sessionOakEnhanced, visitId: f.visit, authorizationRevision: 1, edgeEpoch: 1 }); if (rs0.statusCode !== 200) throw new Error(`reserve ${cm(rs0)}`);
      await db().run(`UPDATE delegation SET state='revoked' WHERE id=?`, [f.del]); await db().run(`UPDATE release_reservation SET expires_at=? WHERE id=?`, [new Date(Date.now() - 1500).toISOString(), String(rs0.json().reservationId)]);
      const [t, vd, vg] = await Promise.all([(async () => { await jit(); return takeover(f.visit, f.g); })(), (async () => { await jit(); return ver(f.visit, f.del!); })(), (async () => { await jit(); return ver(f.visit, f.g); })()]);
      try { no5xx([t, vd, vg], `${label}#${n}`); } catch (e: any) { bad.push(String(e.message).slice(0, 160)); }
      const rr = await rows(f.visit); const party = await db().all(`SELECT guardian_user_id, delegation_id, recorded_at FROM visit_party WHERE visit_id=?`, [f.visit]);
      bump(label, `takeover=${t.statusCode} verifyDelegate=${vd.statusCode} verifyGuardian=${vg.statusCode}`);
      if (t.statusCode !== 200) bad.push(`#${n} takeover ${cm(t)}`);
      if (party.length !== 1 || party[0].guardian_user_id !== f.g || party[0].delegation_id != null) bad.push(`#${n} party ${JSON.stringify(party)}`);
      if (vg.statusCode === 201 && !rr.some((r: any) => r.person_ref === f.g)) bad.push(`#${n} guardian verify 201 but no guardian row`);
      if (vd.statusCode !== 201 && vd.statusCode !== 422 && vd.statusCode !== 403) bad.push(`#${n} delegate verify status ${cm(vd)}`);
      if (vg.statusCode !== 201 && vg.statusCode !== 422 && vg.statusCode !== 403) bad.push(`#${n} guardian verify status ${cm(vg)}`);
      if (rr.some((r: any) => r.person_ref !== f.g && r.person_ref !== f.del)) bad.push(`#${n} row bound to a third person`);
      if (rr.length !== (vd.statusCode === 201 ? 1 : 0) + (vg.statusCode === 201 ? 1 : 0)) bad.push(`#${n} rows=${rr.length} != accepted verifies`);
      // a delegate-bound verification that raced in BEFORE the takeover must be stale for the (now guardian) party: its person_ref != guardian
      for (const r of rr) if (r.person_ref === f.g && String(r.recorded_at) < String(party[0].recorded_at)) bad.push(`#${n} guardian-bound verification recorded BEFORE the guardian party (${r.recorded_at} < ${party[0].recorded_at}) - accepted before takeover committed?`);
    }
    finding('NF14R', `${label} takeover vs verify(delegate) vs verify(guardian) ${rounds}x3: single guardian party; writes == accepted verifies; no guardian-bound verification predates the guardian party; no 5xx; outcomes=${JSON.stringify(tally[label])}`, bad.length === 0, bad.slice(0, 5).join(' ; '));
  }
  it(`race: takeover vs delegate-verify vs guardian-verify x3 (${N3})`, async () => { await takeoverRace('tk3', N3); });
});
