/** P2-125s NF-21 minimal repro + impact test: two concurrent driver-verification requests with the SAME Idempotency-Key and body (pg only reproduces; sql.js/PGlite serialize).
 * Records: statuses, rows written, distinct person_ref, visit_party before/after (identity cols), idempotency rows, whether the stored replay body names a real row, and whether a handoff with the
 * NON-stored duplicate row id works (impact: can a duplicate relabel the party or bypass the NF-14 binding?). Local synthetic only. Rounds PROBE_R2 (default 24). */
import { describe, it, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { DRIVER, FIXED, IDS, J, RCC, VER, REC, note, openCtx, closeCtx, db, cm, post, check, finding, fixture, dver, dstate, setMode, sleep, setTag } from './r2-lib.mts';
setTag('NF21');
const N = Number(process.env.PROBE_R2 ?? 24);
const vbody = (p: string) => ({ driverPersonId: p, approvedMethod: 'staff_visual_id_check', authorizationRevision: 1, expectedVersion: 1 });
describe(`P2-125s NF-21 same-key concurrent verification (${DRIVER}, ${FIXED ? 'fixed' : 'baseline'})`, { concurrency: 1 }, () => {
  before(openCtx); after(() => closeCtx('nf21'));
  it(`same-key x2 on driver-verifications ${N} rounds: impact analysis`, async () => {
    const tally: Record<string, number> = {}; const bad: string[] = []; let dupRounds = 0, fiveRounds = 0, relabel = 0, badPerson = 0, replayMissing = 0, handoffDupOk = 0, handoffDupTried = 0;
    for (let n = 0; n < N; n++) {
      await setMode('ENHANCED_SECURITY'); const f = await fixture(n % 2 ? 'delegate' : 'guardian'); const person = f.del ?? f.g;
      const rs = f.del ? await post(`/v1/delegations/${f.del}/reserve-release`, RCC, { studentId: J, sessionId: IDS.sessionOakEnhanced, visitId: f.visit, authorizationRevision: 1, edgeEpoch: 1 }) : await post(`/v1/visits/${f.visit}/students/${J}/reserve-release`, RCC, { sessionId: IDS.sessionOakEnhanced, edgeEpoch: 1 });
      if (rs.statusCode !== 200) throw new Error(`reserve ${cm(rs)}`);
      const c = f.del ? await post(`/v1/delegations/${f.del}/commit-consumption`, RCC, { reservationId: String(rs.json().reservationId) }) : await post(`/v1/release-reservations/${rs.json().reservationId}/commit-consumption`, RCC, {});
      if (c.statusCode !== 200) throw new Error(`commit ${cm(c)}`);
      const party0 = JSON.stringify(await db().all(`SELECT student_id, guardian_user_id, delegation_id, source FROM visit_party WHERE visit_id=? ORDER BY student_id`, [f.visit]));
      const key = randomUUID(); await db().run(`DELETE FROM driver_verification WHERE visit_id=?`, [f.visit]);
      const rs2 = await Promise.all([0, 1].map(async () => { await sleep(Math.random() * 4); return post(`/v1/visits/${f.visit}/driver-verifications`, VER, vbody(person), key); }));
      const rows = await db().all(`SELECT id, person_ref FROM driver_verification WHERE visit_id=?`, [f.visit]);
      const party1 = JSON.stringify(await db().all(`SELECT student_id, guardian_user_id, delegation_id, source FROM visit_party WHERE visit_id=? ORDER BY student_id`, [f.visit]));
      const idem = Number((await db().get(`SELECT COUNT(*) AS c FROM idempotency_record WHERE key=?`, [key])).c);
      const sig = `${rs2.map((r: any) => r.statusCode).sort().join('/')} rows=${rows.length} idem=${idem}`; tally[sig] = (tally[sig] ?? 0) + 1;
      if (rs2.some((r: any) => r.statusCode >= 500)) fiveRounds++;
      if (rows.length > 1) dupRounds++;
      if (party0 !== party1) { relabel++; bad.push(`#${n} visit_party changed ${party0} -> ${party1}`); }
      if (rows.some((r: any) => String(r.person_ref) !== person)) { badPerson++; bad.push(`#${n} person_ref not the bound person`); }
      const replay = await post(`/v1/visits/${f.visit}/driver-verifications`, VER, vbody(person), key);
      const stored = String(replay.json()?.verificationId ?? '');
      if (replay.statusCode !== 201 || !rows.some((r: any) => String(r.id) === stored)) { replayMissing++; bad.push(`#${n} replay ${cm(replay)} stored vid not a row`); }
      const wrong = await post(`/v1/visits/${f.visit}/driver-verifications`, VER, vbody(randomUUID()), key);
      if (wrong.statusCode !== 409 && wrong.statusCode !== 422) bad.push(`#${n} same key + other person not refused: ${cm(wrong)}`);
      if (rows.length > 1) { const dup = rows.find((r: any) => String(r.id) !== stored); handoffDupTried++;
        const h = await post(`/v1/dismissals/${f.dis}/handoff`, RCC, { expectedVersion: await dver(f.dis), visitId: f.visit, verificationId: String(dup.id) });
        if (h.statusCode === 200) handoffDupOk++; }
    }
    REC['NF21_tally'] = { tally, dupRounds, fiveRounds, relabel, badPerson, replayMissing, handoffDupTried, handoffDupOk };
    note(`NF21 TALLY ${JSON.stringify(REC['NF21_tally'])}`);
    check('NF21', `IMPACT: duplicate rows never relabel the party (visit_party identical) and never carry a person other than the NF-14-bound one (relabel=${relabel} badPerson=${badPerson}); stored replay names a real row (missing=${replayMissing}); wrong person with the same key refused`, bad.length === 0, bad.slice(0, 3).join(' ; '));
    finding('NF21', `same-key concurrent x2: no 5xx and exactly one verification row (5xxRounds=${fiveRounds} duplicateRowRounds=${dupRounds}/${N}) outcomes=${JSON.stringify(tally)}; handoff via the non-stored duplicate id accepted ${handoffDupOk}/${handoffDupTried}`, fiveRounds === 0 && dupRounds === 0, '');
  });
});
