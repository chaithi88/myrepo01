/** P2-125s NF-20 scope check: return-to-class vs DELEGATE commit-consumption replay (the delegation route takes the reservation row lock at authorizationProtocolService.ts:841 BEFORE the per-student advisory lock at :851;
 * return-to-class takes the advisory lock first, dismissalService.ts:896). pg only can deadlock. Invariants: never a half write, never handed_over. Local synthetic only. */
import { describe, it, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { DRIVER, FIXED, IDS, J, RCC, VER, REC, note, openCtx, closeCtx, db, cm, post, finding, check, fixture, dver, dstate, setMode, sleep, setTag, na } from './r2-lib.mts';
setTag('NF20D');
const R = Number(process.env.PROBE_R2 ?? 24);
describe(`P2-125s NF-20 delegate commit vs return-to-class (${DRIVER}, ${FIXED ? 'fixed' : 'baseline'})`, { concurrency: 1 }, () => {
  before(openCtx); after(() => closeCtx('nf20d'));
  for (const ways of [2, 3] as const) it(`return-to-class vs delegate commit replay x${ways}: ${ways === 2 ? R : Math.floor(R / 2)} rounds`, async () => {
    try { await db().get(`SELECT invalidated_release_commit_id FROM release_reservation LIMIT 1`); } catch { na('NF20D', `w${ways}`, 'return-to-class absent at this target'); return; }
    const rounds = ways === 2 ? R : Math.floor(R / 2); let fives = 0; const dls: string[] = [], half: string[] = []; const tally: Record<string, number> = {};
    for (let n = 0; n < rounds; n++) {
      await setMode('ENHANCED_SECURITY'); const f: any = await fixture('delegate');
      const rs = await post(`/v1/delegations/${f.del}/reserve-release`, RCC, { studentId: J, sessionId: IDS.sessionOakEnhanced, visitId: f.visit, authorizationRevision: 1, edgeEpoch: 1 }); if (rs.statusCode !== 200) throw new Error(`reserve ${cm(rs)}`);
      const rid = String(rs.json().reservationId);
      const c = await post(`/v1/delegations/${f.del}/commit-consumption`, RCC, { reservationId: rid }); if (c.statusCode !== 200) throw new Error(`commit ${cm(c)}`); const commitId = String(c.json().releaseCommitId);
      const vr = await post(`/v1/visits/${f.visit}/driver-verifications`, VER, { driverPersonId: f.del, approvedMethod: 'staff_visual_id_check', authorizationRevision: 1, expectedVersion: 1 }); if (vr.statusCode >= 300) throw new Error(`verify ${cm(vr)}`);
      const h = await post(`/v1/dismissals/${f.dis}/handoff`, RCC, { expectedVersion: await dver(f.dis), visitId: f.visit, verificationId: String(vr.json().verificationId) }); if (h.statusCode !== 200) throw new Error(`handoff ${cm(h)}`);
      const ver = await dver(f.dis);
      const fns = [() => post(`/v1/dismissals/${f.dis}/return-to-class`, RCC, { expectedVersion: ver, reason: 'nf20 delegate race', responsibleStaffId: IDS.userOakTeacher }), ...Array.from({ length: ways - 1 }, () => () => post(`/v1/delegations/${f.del}/commit-consumption`, RCC, { reservationId: rid }, randomUUID()))];
      const out = await Promise.all(fns.map(async (fn) => { await sleep(Math.random() * 6); return fn(); }));
      const x5 = out.filter((r: any) => r.statusCode >= 500); if (x5.length) { fives++; dls.push(`#${n} ${x5.map(cm).join(',')}`); }
      const st = await dstate(f.dis); const res = await db().get(`SELECT release_commit_id AS c, invalidated_release_commit_id AS i FROM release_reservation WHERE id=?`, [rid]);
      const k = out.map((r: any) => r.statusCode).join('/') + ` final=${st}`; tally[k] = (tally[k] ?? 0) + 1;
      if (!(st === 'release_authorized' && String(res.c) === commitId && res.i == null) && !(st === 'expected' && res.c == null && String(res.i) === commitId)) half.push(`#${n} half-state ${st} c=${res.c} i=${res.i}`);
    }
    note(`NF20D w${ways} tally ${JSON.stringify(tally)}`);
    check('NF20D', `w${ways}: state invariants hold (no half write) over ${rounds} rounds`, half.length === 0, half.slice(0, 3).join(' ; '));
    finding('NF20', `delegate commit vs return-to-class ${rounds}x${ways}: no 5xx/deadlock (rounds with 5xx=${fives}) outcomes=${JSON.stringify(tally)}`, fives === 0, dls.slice(0, 3).join(' ; '));
  });
});
