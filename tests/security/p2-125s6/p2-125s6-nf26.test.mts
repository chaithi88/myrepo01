/** P2-125s6 (RG Security, Mon 2026-11-23 CT) NF-26 recheck: UPPER / Mixed-case invitation id on /approve and /deny.
 * Per case: 200 (never 5xx/404), state committed, relationship created (approve) / none (deny), AU-3 audit row +1 (approved/denied),
 * idempotency record written with the canonical lower-case target, replay (same key, same casing AND lower-case path) returns the same
 * body with no write; a fresh key afterwards is a clean 4xx with no write. Local synthetic only. No product code. */
import { describe, it, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { DRIVER, IDS, OAK, ADM, setTag, note, openCtx, closeCtx, db, cm, post, check, count, rolesCol, rolesVal, snap, diff } from '../r2-lib.mts';
setTag('NF26');
const js = (r: any) => { try { const j = r.json(); delete j.replay; return j; } catch { return r?.body; } };
async function mkUser(roles: string[]) { const id = randomUUID(); await db().run(`INSERT INTO app_user (id,display_name,email) VALUES (?,'S6',?)`, [id, `${id}@synthetic.invalid`]); await db().run(`INSERT INTO membership (id,tenant_id,school_id,user_id,${rolesCol()},version) VALUES (?,?,?,?,?,1)`, [randomUUID(), IDS.tenant, OAK, id, rolesVal(roles)]); return id; }
async function mkAccepted() {
  for (let i = 0; i < 20; i++) {
    const g = await mkUser(['guardian']);
    const c = await post('/v1/invitations', ADM, { guardianUserId: g, studentId: IDS.studentAlice }); if (c.statusCode !== 201) throw new Error(`invite ${cm(c)}`);
    const id = String(c.json().invitationId); const a = await post('/v1/invitations/accept', g, { token: String(c.json().acceptToken) }); if (a.statusCode !== 200) throw new Error(`accept ${cm(a)}`);
    if (/[a-f]/.test(id)) return { id, g };
  }
  throw new Error('no hex-letter invitation id');
}
/** key-order-insensitive (pg JSONB reorders keys) */
const canon = (v: any): string => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((kk) => [kk, x[kk]])) : x));
const mixed = (s: string) => s.split('').map((c, i) => (i % 2 ? c.toUpperCase() : c)).join('');
describe(`P2-125s6 NF-26 [${DRIVER}/${process.env.PROBE_EXPECT ?? 'fixed'}]`, { concurrency: 1 }, () => {
  before(openCtx);
  after(async () => { await closeCtx('s6-nf26'); });
  for (const op of ['approve', 'deny'] as const) for (const casing of ['UPPER', 'Mixed'] as const) {
    it(`${op} with ${casing}-case path id`, async () => {
      const L = `${op}/${casing}`; const i = await mkAccepted(); const cid = casing === 'UPPER' ? i.id.toUpperCase() : mixed(i.id);
      const ver = Number((await db().get(`SELECT version FROM guardian_invitation WHERE id=?`, [i.id])).version);
      const act = op === 'approve' ? 'guardian_invitation.approved' : 'guardian_invitation.denied';
      const aud0 = await count(`SELECT COUNT(*) AS c FROM audit_event WHERE entity_id=? AND action=?`, [i.id, act]);
      const k = randomUUID(); const r = await post(`/v1/invitations/${cid}/${op}`, ADM, { expectedVersion: ver }, k);
      const st = String((await db().get(`SELECT state FROM guardian_invitation WHERE id=?`, [i.id])).state);
      const rel = await count(`SELECT COUNT(*) AS c FROM guardian_student_relationship WHERE guardian_user_id=? AND student_id=?`, [i.g, IDS.studentAlice]);
      const aud = (await count(`SELECT COUNT(*) AS c FROM audit_event WHERE entity_id=? AND action=?`, [i.id, act])) - aud0;
      const idem = await db().all(`SELECT target, response_status FROM idempotency_record WHERE key=?`, [k]);
      check(L, `${cm(r)} want 200`, r.statusCode === 200, String(r.body).slice(0, 160));
      check(L, `state ${st} (want ${op === 'approve' ? 'active' : 'denied'}), relationship rows ${rel} (want ${op === 'approve' ? 1 : 0}), ${act} audit +${aud} (want 1)`, st === (op === 'approve' ? 'active' : 'denied') && rel === (op === 'approve' ? 1 : 0) && aud === 1);
      check(L, `idempotency record written once with canonical lower-case target (${JSON.stringify(idem)})`, idem.length === 1 && String(idem[0].target) === i.id && Number(idem[0].response_status) === 200);
      check(L, `response invitationId canonical (${js(r)?.invitationId})`, String(js(r)?.invitationId ?? '') === i.id);
      for (const [lab, path] of [['same casing', cid], ['lower-case path', i.id]] as const) {
        const b = await snap(); const rp = await post(`/v1/invitations/${path}/${op}`, ADM, { expectedVersion: ver }, k); const d = diff(b, await snap());
        check(L, `replay same key (${lab}) -> ${cm(rp)} same body, no write (diff=${d.join(',')})${canon(js(rp)) === canon(js(r)) ? '' : ` BODYDIFF first=${JSON.stringify(js(r)).slice(0, 400)} replay=${JSON.stringify(js(rp)).slice(0, 400)}`}`, rp.statusCode === 200 && canon(js(rp)) === canon(js(r)) && d.length === 0);
      }
      const b = await snap(); const fk = await post(`/v1/invitations/${cid}/${op}`, ADM, { expectedVersion: ver }); const d = diff(b, await snap());
      check(L, `fresh key after commit -> 4xx, never 5xx, no write (${cm(fk)} diff=${d.join(',')})`, fk.statusCode >= 400 && fk.statusCode < 500 && d.length === 0);
    });
  }
});
