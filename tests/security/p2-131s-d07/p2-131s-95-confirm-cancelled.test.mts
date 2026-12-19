/** P2-131s-95 delta probe (RG Security, Sat 2026-12-12 CT): confirm-physical-handoff on a CANCELLED visit after c5 (95074a29, Architect a10 §17.3:
 * the early terminal guard keys on the bound visit, with or without a commit). Standard + Enhanced x {bound absent row no commit, release_authorized
 * fixture no commit, release_authorized fixture + matching commit, + mismatching commit}. Expect 409 INVALID_TRANSITION 'Visit is cancelled' and
 * zero writes: whole-DB hash + row counts of audit_event, outbox_event, student_dismissal, vehicle_visit, release_commit-ish tables, idempotency_record. Local synthetic only. */
import { describe, it, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { DRIVER, IDS, J, OAK, RCC, ADM, REC, setTag, note, openCtx, closeCtx, db, cm, post, check, snap, diff, freshDate } from '../p2-125s2/r2-lib.mts';
setTag('D95');
const TEACH = IDS.userOakTeacher;
const js = (r: any) => { try { return r.json(); } catch { return {}; } };
const must = async (r: any, w: string) => { if (r.statusCode >= 300) throw new Error(w + ' ' + cm(r) + ' ' + String(r.body).slice(0, 200)); return js(r); };
const nextDate = () => freshDate(Date.UTC(2081, 0, 1) + 86400_000 * 4000 * (process.pid % 7));
async function dis(sid: string) { const r = await db().get('SELECT id, version, state, visit_id, release_commit_id FROM student_dismissal WHERE session_id=? AND student_id=?', [sid, J]); return { id: String(r.id), version: Number(r.version), state: String(r.state), visitId: r.visit_id ? String(r.visit_id) : null }; }
const COUNT_TABLES = ['audit_event', 'outbox_event', 'student_dismissal', 'vehicle_visit', 'idempotency_record', 'release_reservation', 'visit_party'];
async function counts() { const o: Record<string, string> = {}; for (const t of COUNT_TABLES) { try { const rows = await db().all('SELECT * FROM ' + t, []); o[t] = rows.length + ':' + JSON.stringify(rows).length; } catch { o[t] = 'n/a'; } } return o; }
async function cancelledCtx(mode: string) {
  const c = await post('/v1/sessions', ADM, { schoolId: OAK, schoolDate: nextDate(), mode, policyRevision: 1 }); const sid = String(js(c).sessionId ?? js(c).id);
  await must(await post('/v1/sessions/' + sid + '/start', ADM, { expectedVersion: 1 }), 'start');
  const v = String((await must(await post('/v1/visits', RCC, { sessionId: sid, laneId: 'lane-1', vehicleId: IDS.vehicleOak, studentIds: [J], queueImmediately: true }), 'visit')).visitId);
  let d = await dis(sid); await must(await post('/v1/dismissals/' + d.id + '/mark-absent', TEACH, { expectedVersion: d.version }), 'absent');
  const vv = Number((await db().get('SELECT version FROM vehicle_visit WHERE id=?', [v])).version);
  await must(await post('/v1/visits/' + v + '/cancel', RCC, { expectedVersion: vv, reasonCode: 'all_students_non_car' }), 'cancel');
  return { sid, v };
}
describe('P2-131s-95 confirm-physical on cancelled visit [' + DRIVER + ']', { concurrency: 1 }, () => {
  before(async () => { await openCtx(); });
  after(async () => { await closeCtx('p2-131s-95-confirm-cancelled'); });
  it('CONFIRM-CANCELLED: Standard + Enhanced x {no commit, commit matching, commit mismatching} -> 409 INVALID_TRANSITION, zero writes', async () => {
    const bad: string[] = []; const seen: string[] = [];
    for (const mode of ['STANDARD', 'ENHANCED_SECURITY']) for (const variant of ['absent-bound-no-commit', 'release-authorized-no-commit', 'release-authorized-commit-match', 'release-authorized-commit-mismatch']) {
      const { sid, v } = await cancelledCtx(mode); let d = await dis(sid); const rc = randomUUID();
      if (d.visitId !== v) await db().run('UPDATE student_dismissal SET visit_id=? WHERE id=?', [v, d.id]); // bind to the cancelled visit (fixture) if the product cleared it
      if (variant !== 'absent-bound-no-commit') await db().run("UPDATE student_dismissal SET state='release_authorized', release_commit_id=? WHERE id=?", [variant.includes('commit-m') ? rc : null, d.id]);
      d = await dis(sid);
      const bodyRc = variant === 'release-authorized-commit-match' ? rc : randomUUID();
      const b = await snap(); const cb = await counts(); const r = await post('/v1/dismissals/' + d.id + '/confirm-physical-handoff', RCC, { expectedVersion: d.version, releaseCommitId: bodyRc }); const a = await snap(); const ca = await counts();
      const ch = diff(b, a); const cdiff = COUNT_TABLES.filter((t) => cb[t] !== ca[t]); const j = js(r);
      seen.push(mode + '/' + variant + ' (row ' + d.state + ', visit_id bound=' + (d.visitId === v) + ') = ' + cm(r) + ' msg=' + j.message + (ch.length ? ' WROTE:' + ch.join(',') : '') + (cdiff.length ? ' COUNTS:' + cdiff.join(',') : ''));
      if (!(r.statusCode === 409 && j.code === 'INVALID_TRANSITION' && j.message === 'Visit is cancelled')) bad.push(mode + '/' + variant + ' ' + cm(r) + ' msg=' + j.message);
      if (ch.length || cdiff.length) bad.push(mode + '/' + variant + ' wrote ' + ch.join(',') + ' ' + cdiff.join(','));
    }
    REC.dataCONF = seen; note('CONF ' + JSON.stringify(seen));
    check('CONFIRM-CANCELLED', 'confirm-physical-handoff on a cancelled bound visit, Standard+Enhanced, with/without commit = 409 INVALID_TRANSITION "Visit is cancelled", zero writes (' + seen.length + ' cells, ' + bad.length + ' bad)', bad.length === 0, bad.join(' | '));
  });
});
