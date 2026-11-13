/** P2-125s2 (RG Security, Thu 2026-11-12 CT): triage of "authorization_revision is client supplied and never checked against the grant".
 * Local synthetic only. No product code changes. PROBE_DRIVER=sqljs|pglite|pg  PROBE_EXPECT=fixed|baseline  PROBE_ROOT=<dir>/services/cloud-api
 * Convention (r2-lib): check() = a protection that MUST hold (fail -> exit 1). finding() = desired hardening; a miss is a FINDING (exit 3, never PASS).
 * baseline (older SHA control): failures are recorded REPRODUCED-GAP / HELD-AT-CONTROL, exit 0. */
import { describe, it, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { DRIVER, FIXED, IDS, J, RCC, VER, REC, BAD, note, fail, openCtx, closeCtx, db, cm, post, get, check, finding, na, snap, diff, setMode, fixture, count, dver, dstate, sleep, refused, restrict, no5xx } from './r2-lib.mts';
const SESS = IDS.sessionOakEnhanced;
const resD = (v: string, del: string, rev: any, k = randomUUID()) => post(`/v1/delegations/${del}/reserve-release`, RCC, { studentId: J, sessionId: SESS, visitId: v, authorizationRevision: rev, edgeEpoch: 1 }, k);
const resP = (v: string, rev: any, k = randomUUID()) => post(`/v1/visits/${v}/students/${J}/reserve-release`, RCC, rev === undefined ? { sessionId: SESS, edgeEpoch: 1 } : { sessionId: SESS, authorizationRevision: rev, edgeEpoch: 1 }, k);
const commitD = (del: string, rid: string) => post(`/v1/delegations/${del}/commit-consumption`, RCC, { reservationId: rid });
const commitP = (rid: string) => post(`/v1/release-reservations/${rid}/commit-consumption`, RCC, {});
const verify = (v: string, person: string, rev: any, k = randomUUID()) => post(`/v1/visits/${v}/driver-verifications`, VER, { driverPersonId: person, approvedMethod: 'staff_visual_id_check', authorizationRevision: rev, expectedVersion: 1 }, k);
const handoff = (dis: string, v: string, vid: string | null, k = randomUUID()) => post(`/v1/dismissals/${dis}/handoff`, RCC, { expectedVersion: 1, visitId: v, ...(vid ? { verificationId: vid } : {}) }, k);
const revoke = async (del: string, g: string) => post(`/v1/delegations/${del}/revoke`, g, { expectedVersion: Number((await db().get(`SELECT version FROM delegation WHERE id=?`, [del])).version), reason: 'p2-125s2 revoke' });
const grantRow = (del: string) => db().get(`SELECT state, version, authorization_revision AS rev, consumption_release_commit_id AS c FROM delegation WHERE id=?`, [del]);
const resRow = (id: string) => db().get(`SELECT authorization_revision AS rev, release_commit_id AS c FROM release_reservation WHERE id=?`, [id]);

describe(`P2-125s2 authorization_revision [${DRIVER}/${process.env.PROBE_EXPECT ?? 'fixed'}]`, () => {
  before(async () => { await openCtx(); await setMode('ENHANCED_SECURITY'); });
  after(async () => { await closeCtx('authz-revision'); });

  it('T1 reserve (delegation route): stale/forged revision refused 409 STALE_AUTHORIZATION, nothing written; correct revision accepted', async () => {
    const f = await fixture('delegate');
    for (const r of [0, 2, 99, -1]) await refused('T1', `reserve rev=${r} vs grant rev 1`, () => resD(f.visit, f.del!, r), { status: 409, code: 'STALE_AUTHORIZATION', noWrite: true, allowDiff: ['idempotency_record'] });
    const odd = await resD(f.visit, f.del!, 1.5); check('T1', `non-integer 1.5 -> not 5xx (${cm(odd)})`, odd.statusCode < 500, cm(odd));
    const ok = await resD(f.visit, f.del!, 1); check('T1', `reserve rev=1 -> 200 (${cm(ok)})`, ok.statusCode === 200, cm(ok));
    check('T1', 'stored reservation revision == grant revision (server value equal at check time)', ok.statusCode === 200 && Number((await resRow(ok.json().reservationId)).rev) === 1);
  });

  it('T2 reserve (party-neutral route): delegate stale revision refused; omitted defaults to grant revision; guardian party ignores client value (stores 0)', async () => {
    const f = await fixture('delegate');
    await refused('T2', 'delegate party reserve rev=2 refused', () => resP(f.visit, 2), { status: 409, code: 'STALE_AUTHORIZATION', noWrite: true, allowDiff: ['idempotency_record'] });
    const o = await resP(f.visit, undefined); check('T2', `delegate reserve omitted rev -> 200 (${cm(o)})`, o.statusCode === 200, cm(o));
    check('T2', 'omitted -> stored = grant revision (1)', o.statusCode === 200 && Number((await resRow(o.json().reservationId)).rev) === 1);
    const g = await fixture('guardian');
    const gr = await resP(g.visit, 99); check('T2', `guardian party reserve with rev=99 -> 200, value ignored (${cm(gr)})`, gr.statusCode === 200, cm(gr));
    check('T2', 'guardian reservation stores 0 (client value never persisted)', gr.statusCode === 200 && Number((await resRow(gr.json().reservationId)).rev) === 0);
  });

  it('T3 commit compares reservation revision to the CURRENT grant revision (live code, both routes); a mismatch consumes nothing', async () => {
    for (const route of ['delegation', 'party'] as const) {
      const f = await fixture('delegate');
      const r = route === 'delegation' ? await resD(f.visit, f.del!, 1) : await resP(f.visit, 1);
      if (r.statusCode !== 200) throw new Error(`reserve ${cm(r)}`);
      const rid = String(r.json().reservationId);
      // NOTE: no product path bumps authorization_revision on an ACTIVE grant (only revoke does, and it also sets state=revoked). Simulated by direct SQL.
      await db().run(`UPDATE delegation SET authorization_revision=2 WHERE id=?`, [f.del]);
      const c = await refused('T3', `${route}: commit after grant revision moved 1->2 refused`, () => (route === 'delegation' ? commitD(f.del!, rid) : commitP(rid)), { status: 409, code: ['STALE_AUTHORIZATION', 'VERSION_CONFLICT', 'STALE_REVISION'], noWrite: true });
      const g = await grantRow(f.del!); check('T3', `${route}: grant not consumed`, g.state === 'active' && g.c == null, JSON.stringify(g));
    }
  });

  it('T4 revoke: a reservation made before revoke cannot commit; stale/new revision cannot reserve a revoked grant; verification+handoff cannot rescue', async () => {
    for (const route of ['delegation', 'party'] as const) {
      const f = await fixture('delegate');
      const r = route === 'delegation' ? await resD(f.visit, f.del!, 1) : await resP(f.visit, 1);
      const rid = String(r.json().reservationId);
      const rv = await revoke(f.del!, f.g); check('T4', `${route}: creator revoke -> 200 (${cm(rv)})`, rv.statusCode === 200 && rv.json().revocationStatus === 'confirmed', cm(rv));
      check('T4', `${route}: revoke bumped revision to 2`, Number((await grantRow(f.del!)).rev) === 2);
      await refused('T4', `${route}: commit of the pre-revoke reservation refused`, () => (route === 'delegation' ? commitD(f.del!, rid) : commitP(rid)), { status: 409, code: ['GRANT_REVOKED', 'GRANT_NOT_ACTIVE', 'STALE_AUTHORIZATION', 'VISIT_MISMATCH'], noWrite: true });
      const g = await grantRow(f.del!); check('T4', `${route}: grant still revoked, never consumed`, g.state === 'revoked' && g.c == null, JSON.stringify(g));
      await refused('T4', `${route}: new reserve with the OLD revision 1 refused`, () => (route === 'delegation' ? resD(f.visit, f.del!, 1) : resP(f.visit, 1)), { status: 409, code: ['STALE_AUTHORIZATION', 'GRANT_NOT_ACTIVE', 'GRANT_REVOKED', 'VISIT_MISMATCH'], noWrite: true, allowDiff: ['idempotency_record'] });
      await refused('T4', `${route}: new reserve with the CURRENT revision 2 refused (state, not revision, blocks)`, () => (route === 'delegation' ? resD(f.visit, f.del!, 2) : resP(f.visit, 2)), { status: 409, code: ['GRANT_NOT_ACTIVE', 'GRANT_REVOKED', 'VISIT_MISMATCH'], noWrite: true, allowDiff: ['idempotency_record'] });
    }
    // forged/stale verification on a revoked grant cannot produce a handoff
    const f = await fixture('delegate'); const rv = await revoke(f.del!, f.g);
    const v = await verify(f.visit, f.del!, 1); note(`verification on revoked delegation rev=1 -> ${cm(v)}`);
    const h = await handoff(f.dis, f.visit, v.statusCode < 300 ? String(v.json().verificationId) : null);
    check('T4', `handoff after revoke (verification ${cm(v)}) refused 403, dismissal unchanged`, h.statusCode === 403 && (await dstate(f.dis)) === 'ready_for_pickup', cm(h));
    void rv;
  });

  it('T5 restriction after reserve / before reserve: current-state eligibility recomputed regardless of revision', async () => {
    const f = await fixture('delegate');
    const r = await resD(f.visit, f.del!, 1); const rid = String(r.json().reservationId);
    await restrict(f.g);
    await refused('T5', 'commit after creator restricted refused', () => commitD(f.del!, rid), { status: [403, 409], noWrite: true });
    const f2 = await fixture('delegate'); await restrict(f2.g);
    await refused('T5', 'reserve with the correct revision after creator restricted refused', () => resD(f2.visit, f2.del!, 1), { status: [403, 409], noWrite: true, allowDiff: ['idempotency_record'] });
  });

  it('T6 verification: client revision is stored unvalidated (the gap); handoff compare protects delegate path only against honest staleness', async () => {
    // (a) forged revisions accepted at write
    const f = await fixture('delegate'); const r = await resD(f.visit, f.del!, 1); const rid = String(r.json().reservationId); const c = await commitD(f.del!, rid);
    if (c.statusCode !== 200) throw new Error(`commit ${cm(c)}`);
    const vs: Record<string, any> = {};
    for (const rev of [99, 0, -5]) { vs[rev] = await verify(f.visit, f.del!, rev); finding('T6', `verification with forged revision ${rev} (grant rev 1) is refused`, vs[rev].statusCode >= 400, cm(vs[rev])); }
    if (vs[99].statusCode < 300) {
      const row = await db().get(`SELECT person_ref, authorization_revision AS rev FROM driver_verification WHERE id=?`, [vs[99].json().verificationId]);
      check('T6', 'person_ref is server-resolved (== delegation id) regardless of the forged revision (no relabel)', String(row.person_ref) === f.del, JSON.stringify(row));
      check('T6', 'stored revision equals the forged client value 99 (documents the gap)', Number(row.rev) === 99, JSON.stringify(row));
      na('T6', 'verification list echo', 'listVerificationsForVisit (verificationService.ts:116) has no route in register.ts: the stored revision is never returned except in the POST response itself');
      // (b) handoff with only the forged-revision verification is refused (revision compare at dismissalService boundDriverVerification)
      const h = await handoff(f.dis, f.visit, String(vs[99].json().verificationId));
      check('T6', 'handoff with a verification whose revision != committed revision -> 403 DRIVER_VERIFICATION_REQUIRED', h.statusCode === 403 && h.json().code === 'DRIVER_VERIFICATION_REQUIRED', cm(h));
    } else na('T6', 'stored revision/handoff-compare', `forged verification refused at write (${cm(vs[99])})`);
    // (c) control: honest revision 1 works
    const f2 = await fixture('delegate'); const r2 = await resD(f2.visit, f2.del!, 1); await commitD(f2.del!, String(r2.json().reservationId));
    const ok = await verify(f2.visit, f2.del!, 1); const h2 = await handoff(f2.dis, f2.visit, String(ok.json().verificationId));
    check('T6', `control: honest revision 1 -> verification ${cm(ok)} + handoff ${cm(h2)}`, ok.statusCode === 201 && h2.statusCode === 200, `${cm(ok)} ${cm(h2)}`);
  });

  it('T7 guardian party: client revision is irrelevant to decisions but persisted as evidence', async () => {
    const f = await fixture('guardian'); const r = await resP(f.visit, undefined); const c = await commitP(String(r.json().reservationId));
    if (c.statusCode !== 200) throw new Error(`guardian commit ${cm(c)}`);
    const v = await verify(f.visit, f.g, 12345);
    finding('T7', `guardian-party verification with revision 12345 stores a server value (0/null) or is refused (observed ${cm(v)})`, v.statusCode >= 400 || Number((await db().get(`SELECT authorization_revision AS rev FROM driver_verification WHERE id=?`, [v.json().verificationId])).rev) === 0, cm(v));
    if (v.statusCode < 300) {
      const h = await handoff(f.dis, f.visit, String(v.json().verificationId));
      check('T7', `guardian handoff succeeds irrespective of revision (not compared, per OpenAPI) (${cm(h)})`, h.statusCode === 200, cm(h));
    }
  });

  it('T8 malformed revision values on driver-verification (robustness / input validation)', async () => {
    const f = await fixture('delegate'); const r = await resD(f.visit, f.del!, 1); await commitD(f.del!, String(r.json().reservationId));
    const outs: string[] = [];
    for (const [label, rev] of [['1.5', 1.5], ['2^31', 2 ** 31], ['2^53', 2 ** 53], ['"Infinity"', 'Infinity'], ['"1e400"', '1e400'], ['""', ''], ['true', true], ['[7]', [7]], ['"7"', '7'], ['null', null], ['"abc"', 'abc']] as [string, any][]) {
      const v = await verify(f.visit, f.del!, rev); const stored = v.statusCode < 300 ? (await db().get(`SELECT authorization_revision AS rev FROM driver_verification WHERE id=?`, [v.json().verificationId])).rev : '-';
      outs.push(`${label}=>${cm(v)} stored=${String(stored)}`);
      finding('T8', `verification authorizationRevision=${label} is a 4xx (integer required by OpenAPI), never 5xx and never stored (observed ${cm(v)} stored=${String(stored)})`, v.statusCode >= 400 && v.statusCode < 500, cm(v));
    }
    note(`T8 matrix: ${outs.join(' | ')}`); REC['T8'] && ((REC['T8'] as any).matrix = outs);
  });

  it('T9 idempotency/audit poisoning: same key with a different revision is rejected; audit row carries no client revision', async () => {
    const f = await fixture('delegate'); const r = await resD(f.visit, f.del!, 1); await commitD(f.del!, String(r.json().reservationId));
    const k = randomUUID(); const a = await verify(f.visit, f.del!, 1, k); check('T9', `first verification ${cm(a)}`, a.statusCode === 201, cm(a));
    const before = await snap(); const b = await verify(f.visit, f.del!, 99, k); const after = await snap();
    check('T9', `replay of key with revision 99 -> 409 IDEMPOTENCY_KEY_REUSE, no write (observed ${cm(b)}; changed ${diff(before, after).join(',') || 'none'})`, b.statusCode === 409 && diff(before, after).length === 0, cm(b));
    const rep = await verify(f.visit, f.del!, 1, k); check('T9', `exact replay returns the original verification (${cm(rep)})`, rep.statusCode < 300 && (rep.json().verificationId === a.json().verificationId), cm(rep));
    const aud = await db().get(`SELECT before_state, after_state, reason FROM audit_event WHERE action='driver_verification.recorded' AND entity_id=?`, [a.json().verificationId]);
    check('T9', 'audit row exists for the verification and carries no authorization revision field', !!aud && !JSON.stringify(aud).includes('evision'), JSON.stringify(aud));
    // reserve replay: same key, stale revision after the first reserve
    const f2 = await fixture('delegate'); const k2 = randomUUID(); const r1 = await resD(f2.visit, f2.del!, 1, k2);
    const r2 = await resD(f2.visit, f2.del!, 7, k2); check('T9', `reserve same key different revision -> 409 IDEMPOTENCY_KEY_REUSE (${cm(r2)})`, r1.statusCode === 200 && r2.statusCode === 409, `${cm(r1)} ${cm(r2)}`);
  });

  it('T10 TOCTOU races: revoke vs reserve (both routes), revoke vs commit - a release never lands on a revoked grant', async () => {
    const N = Number(process.env.PROBE_N ?? (DRIVER === 'pg' ? 30 : 12)); const tally: Record<string, number> = {}; const bump = (k: string) => (tally[k] = (tally[k] ?? 0) + 1); const bad: string[] = []; const lost: string[] = [];
    for (let i = 0; i < N; i++) for (const mode of ['revoke-vs-reserveD', 'revoke-vs-reserveP', 'revoke-vs-commitD', 'revoke-vs-commitP'] as const) {
      const f = await fixture('delegate'); let rid: string | null = null;
      if (mode.endsWith('commitD') || mode.endsWith('commitP')) { const r = mode.endsWith('D') ? await resD(f.visit, f.del!, 1) : await resP(f.visit, 1); rid = String(r.json().reservationId); }
      const jit = () => sleep(Math.random() * 4);
      const rvP = (async () => { if (i % 2) await jit(); return revoke(f.del!, f.g); })();
      const opP = (async () => { if (!(i % 2)) await jit(); return mode === 'revoke-vs-reserveD' ? resD(f.visit, f.del!, 1) : mode === 'revoke-vs-reserveP' ? resP(f.visit, 1) : mode.endsWith('commitD') ? commitD(f.del!, rid!) : commitP(rid!); })();
      const [rv, op] = await Promise.all([rvP, opP]); no5xx([rv, op], `${mode}#${i}`);
      const g = await grantRow(f.del!);
      bump(`${mode}: revoke=${rv.statusCode}/${rv.json().revocationStatus ?? rv.json().code} op=${cm(op)} end=${g.state}`);
      if (rv.statusCode >= 500 || op.statusCode >= 500) bad.push(`${mode}#${i} 5xx`);
      if (g.state === 'revoked' && g.c != null) bad.push(`${mode}#${i} revoked AND consumption link set`);
      if (rv.json().revocationStatus === 'confirmed' && g.state !== 'revoked') lost.push(`${mode}#${i} revoke=200 revocationStatus=confirmed parentStatus=${rv.json().parentStatus} but grant ended ${g.state} (commit ${cm(op)}, rev=${g.rev}, link=${g.c ? 'set' : 'null'})`);
      if (mode.includes('commit') && op.statusCode === 200 && g.state === 'revoked') bad.push(`${mode}#${i} commit 200 yet revoked`);
      if (mode.includes('reserve') && op.statusCode === 200) {
        // a reservation may exist for a grant that was revoked after the pre-check; commit is the linearization point and must refuse
        const rid2 = String(op.json().reservationId); const stale = g.state === 'revoked';
        const c = mode.endsWith('D') ? await commitD(f.del!, rid2) : await commitP(rid2); const g2 = await grantRow(f.del!);
        if (stale) { bump(`${mode}: reservation-on-revoked-grant-exists -> commit ${cm(c)}`); if (c.statusCode === 200 || g2.state !== 'revoked' || g2.c != null) bad.push(`${mode}#${i} COMMIT SUCCEEDED ON REVOKED GRANT ${cm(c)}`); }
      }
    }
    note(`T10 tally ${JSON.stringify(tally)}`); (REC['T10'] ??= { steps: [] }).tally = tally;
    check('T10', `${N * 4} racing pairs: no 5xx, no commit on a revoked grant (${bad.length} violations)`, bad.length === 0, bad.slice(0, 5).join('; '));
    finding('NF22', `${N * 4} racing pairs: a revoke that answers 200/confirmed implies the grant is revoked (spec 05:26: if commit wins the parent must see already_committed) - ${lost.length} lost-update responses`, lost.length === 0, lost.slice(0, 4).join('; '));
  });
});
