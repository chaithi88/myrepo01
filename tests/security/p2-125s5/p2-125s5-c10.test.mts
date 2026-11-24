/** P2-125s5 (RG Security, Fri 2026-11-20 CT) C10 runtime denylist recheck (P2-123k-b). Local synthetic only. No product code.
 * U  unit: every catalog key (26) and its case/snake/camel/kebab variants, nested in objects and arrays, is refused; legal payloads pass.
 * N  near-miss keys that carry the same data class but are NOT matched (info: exact-key normalisation, not substring).
 * E  end-to-end fail-closed: a forbidden key reaching insertSuccessAuditEvent rolls back the state change, writes no audit/idempotency row,
 *    returns a generic 5xx that does not echo the key or value. Driven with PROBE_C10_LEAK=1 against a mutant that leaks 'email' into session.started.
 * V  value scan (info): the guard checks keys only; a secret under a legal key is not caught. */
import { describe, it, before, after } from 'node:test';
import fs from 'node:fs'; import path from 'node:path';
import { DRIVER, ROOT, REC, note, openCtx, closeCtx, db, cm, post, check, finding, na, snap, diff, ADM, OAK, freshDate } from '../p2-125s2/r2-lib.mts';
const M = await import(`${ROOT}/src/util/auditEvent.ts`);
const CAT = JSON.parse(fs.readFileSync(path.resolve(ROOT, '../../packages/contracts/audit/audit-events.p2-120g.json'), 'utf8'));
const CAT_F = JSON.parse(fs.readFileSync(path.resolve(ROOT, '../../packages/contracts/audit/audit-events.p2-120f.json'), 'utf8'));
const throws = (v: unknown) => { try { M.assertNoForbiddenAuditPayload(v); return false; } catch (e: any) { return e?.name === 'ForbiddenAuditPayloadError'; } };
const snake = (k: string) => k.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
const camel = (k: string) => k.replace(/_([a-z])/g, (_m, c) => c.toUpperCase());
const LEAK = process.env.PROBE_C10_LEAK === '1';

describe(`P2-125s5 C10 runtime denylist [${DRIVER}/${process.env.PROBE_EXPECT ?? 'fixed'}${LEAK ? '/leak-mutant' : ''}]`, () => {
  before(async () => { await openCtx(); });
  after(async () => { await closeCtx(LEAK ? 's5-c10-leak' : 's5-c10'); });

  it('U runtime list == catalog list; every key and variant refused, nested and in arrays; legal payload passes', async () => {
    const rt = [...M.FORBIDDEN_AUDIT_PAYLOAD_KEYS].sort(); const cg = [...CAT.forbiddenPayloadKeys].sort(); const cf = [...CAT_F.forbiddenPayloadKeys].sort();
    check('U', `runtime list (${rt.length}) equals p2-120g (${cg.length}) and p2-120f (${cf.length}) catalogs`, JSON.stringify(rt) === JSON.stringify(cg) && JSON.stringify(rt) === JSON.stringify(cf), `rt-only=${rt.filter((k) => !cg.includes(k))} cat-only=${cg.filter((k: string) => !rt.includes(k))}`);
    const miss: string[] = [];
    for (const k of cg) for (const v of [k, k.toUpperCase(), snake(k), camel(k), snake(k).replace(/_/g, '-'), ` ${k}`, `${k[0].toUpperCase()}${k.slice(1)}`]) {
      for (const shape of [{ [v]: 'x' }, { a: { b: { [v]: 1 } } }, { a: [{ ok: 1 }, { [v]: null }] }, [[{ [v]: '' }]]]) if (!throws(shape)) miss.push(`${v}:${JSON.stringify(shape).slice(0, 40)}`);
    }
    check('U', `26 keys x 7 spellings x 4 shapes refused (${miss.length} misses)`, miss.length === 0, miss.slice(0, 10).join(' | '));
    const legal = [{ state: 'active', version: 2, studentId: 'x', relationshipId: 'y', actorRole: 'school_admin' }, null, { list: [1, 2, { visitId: 'v' }] }];
    check('U', 'legal payloads pass', legal.every((l) => !throws(l)));
    let echoed = false; try { M.assertNoForbiddenAuditPayload({ email: 'secret-value@synthetic.invalid' }); } catch (e: any) { echoed = String(e.message).includes('secret-value') || String(e.message).includes('email'); }
    check('U', 'error message is constant (no key, no value)', !echoed);
  });

  it('N/V near-miss keys and value-only leaks (info)', async () => {
    const near = ['phoneNumber', 'phone_e164', 'guardianPhone', 'emailAddress', 'guardianEmail', 'contactEmail', 'contact', 'delegateEmail', 'nonce', 'opaque', 'token', 'acceptTokenHashHex', 'claimTokenHash', 'qr', 'qrToken', 'presentationToken', 'displayName', 'guardianName', 'streetAddress', 'homeAddress', 'reasonText', 'revokeReason', 'notes', 'custody', 'licensePlate', 'evidenceReference'];
    const passed = near.filter((k) => !throws({ [k]: 'x' }));
    note(`N near-miss keys NOT refused (${passed.length}/${near.length}): ${passed.join(',')}`); (REC.N ??= { steps: [] }).passed = passed;
    finding('N', `near-miss keys of forbidden data classes are not refused (exact normalised match only): ${passed.length}/${near.length}`, passed.length === 0, passed.join(','));
    const v = !throws({ reason: 'tok-1234 call 555-0100 a@b.c' });
    note(`V value-only leak under a legal key passes the guard: ${v} (keys-only by design)`);
  });

  it('E end-to-end fail-closed (mutant leaks email into session.started)', async () => {
    if (!LEAK) { na('E', 'fail-closed e2e', 'run with PROBE_C10_LEAK=1 against the leak mutant'); return; }
    const c = await post('/v1/sessions', ADM, { schoolId: OAK, schoolDate: freshDate(), mode: 'STANDARD', policyRevision: 1 }); const sid = String(c.json().id ?? c.json().sessionId);
    const b = await snap(); const r = await post(`/v1/sessions/${sid}/start`, ADM, { expectedVersion: 1 }); const a = await snap();
    const st = await db().get(`SELECT status, version FROM dismissal_session WHERE id=?`, [sid]);
    const body = String(r.body);
    check('E', `leaked forbidden key -> ${cm(r)}; session ${st.status}/v${st.version}; tables changed=${diff(b, a).join(',') || 'none'}; body echoes key/value=${/email|synthetic\.invalid|leak/i.test(body)}`,
      r.statusCode >= 500 && st.status === 'draft' && Number(st.version) === 1 && diff(b, a).length === 0 && !/email|synthetic\.invalid|leak/i.test(body), body.slice(0, 200));
  });
});
