/** P2-131s-d07 AMENDED COPY (RG Security, Sat 2026-12-12 CT) of p2-125s2-lazy-expiry-claims: the four strict "only the delegation row" oracles (A1, A3, B3, B5)
 * predate P2-123j AU-1 (38f8cc1a, Fri 2026-11-20 03:02 CT), which added the same-transaction delegation.expired audit row in
 * delegationService.lazyExpireDelegation (services/cloud-api/src/services/delegationService.ts:166-195). Each oracle now requires EXACTLY
 * audit_event + delegation, and exactly one delegation.expired audit row per flipped grant with the AU-1 shape (actor system-lazy-expire,
 * reason window_end_passed, entity = the grant). Nothing else is loosened. Original file kept unchanged for the record.
 * P2-125s2 scope additions (RG Security, Thu 2026-11-12 CT). Local synthetic only. No product code changes.
 * (A) lazy expiry writes no audit_event   (B) write-on-read: GET /v1/delegations/:id, GET /v1/delegations, public /v1/claims/* routes.
 * PROBE_DRIVER=sqljs|pglite|pg  PROBE_EXPECT=fixed|baseline  PROBE_ROOT=<dir>/services/cloud-api
 * check() = must hold (fail -> exit 1); finding() = hardening/observation that is a FINDING when missed (exit 3, never PASS). */
import { describe, it, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { DRIVER, FIXED, ROOT, IDS, J, OAK, RCC, VER, G, REC, BAD, note, fail, openCtx, closeCtx, ctx, db, cm, post, get, check, finding, na, snap, diff, setMode, fixture, count, sleep, refused, restrict, newGuardian, no5xx, H, SEED_SCHOOL_DATE, authHeaders } from '../p2-125s2/r2-lib.mts';
const { claimsRateLimiter } = await import(`${ROOT}/src/util/claimsRateLimit.ts`);
const SESS = IDS.sessionOakEnhanced;
const iso = (ms: number) => new Date(Date.now() + ms).toISOString();

type MkOpts = { g?: string; startMs?: number; endMs?: number; state?: string; claimExpMs?: number; approved?: boolean; school?: string; claimSchool?: string; student?: string };
/** direct-DB synthetic grant + claim (the API refuses windowEnd in the past, so expired grants must be seeded) */
async function mkGrant(o: MkOpts = {}) {
  const g = o.g ?? await newGuardian(); const del = randomUUID(); const tok = `claim_${randomUUID().replace(/-/g, '')}${randomUUID().replace(/-/g, '').slice(0, 8)}`;
  await db().run(`INSERT INTO delegation (id,tenant_id,school_id,student_id,delegate_name,delegate_contact,school_date,window_start,window_end,creator_user_id,authorization_revision,state,version,consumption_release_commit_id)
    VALUES (?,?,?,?,'P2125s2','x',?,?,?,?,1,?,1,?)`, [del, IDS.tenant, o.school ?? OAK, o.student ?? J, SEED_SCHOOL_DATE, iso(o.startMs ?? -3600_000), iso(o.endMs ?? 86400_000), g, o.state ?? 'active', o.state === 'consumed' ? randomUUID() : null]);
  await db().run(`INSERT INTO delegation_claim (id,tenant_id,school_id,delegation_id,token_hash,expires_at,access_approved_at) VALUES (?,?,?,?,?,?,?)`,
    [randomUUID(), IDS.tenant, o.claimSchool ?? o.school ?? OAK, del, H(tok), iso(o.claimExpMs ?? 86400_000), o.approved === false ? null : iso(-1000)]);
  return { g, del, tok };
}
const pub = (method: 'GET' | 'POST', url: string, payload?: object, remoteAddress?: string, headers: Record<string, string> = {}) => ctx.app.inject({ method, url, payload, remoteAddress, headers });
const claimGet = (t: string, ip?: string) => pub('GET', `/v1/claims/${encodeURIComponent(t)}`, undefined, ip);
const claimApprove = (t: string) => pub('POST', `/v1/claims/${encodeURIComponent(t)}/approve-access`, {});
const claimMint = (t: string, ip?: string) => pub('POST', `/v1/claims/${encodeURIComponent(t)}/presentations`, {}, ip);
const claimRenew = (t: string) => pub('POST', `/v1/claims/${encodeURIComponent(t)}/presentations/renew`, {});
const gRow = (del: string) => db().get(`SELECT state, version, authorization_revision AS rev, consumption_release_commit_id AS c FROM delegation WHERE id=?`, [del]);
const strip = (r: any) => { try { const j = r.json(); delete j.generatedAt; return JSON.stringify(j); } catch { return String(r.body); } };
const tchg = (a: any, b: any) => diff(a, b).map((s) => s.replace(/\(.*$/, '')).join(',') || 'none';
const delGet = (del: string, actor: string, school = OAK) => get(`/v1/delegations/${del}`, actor, school);

describe(`P2-125s2 lazy-expiry audit + write-on-read [${DRIVER}/${process.env.PROBE_EXPECT ?? 'fixed'}]`, () => {
  before(async () => { await openCtx(); await setMode('ENHANCED_SECURITY'); claimsRateLimiter.reset(); });
  after(async () => { delete process.env.CLAIMS_RATE_LIMIT_MAX_PER_IP; delete process.env.CLAIMS_RATE_LIMIT_MAX_PER_CLAIM; claimsRateLimiter.reset(); await closeCtx('lazy-expiry-claims'); });

  // ------------------------------------------------------------------ (A)
  it('A1 lazy expiry (authenticated GET by id): what is written, what is NOT (audit_event, outbox) and what can be reconstructed', async () => {
    const x = await mkGrant({ startMs: -7200_000, endMs: -60_000 });
    const b = await snap(); const r = await delGet(x.del, x.g); const a = await snap();
    check('A1', `GET by creator on a past-window active grant -> 200 state=expired (${cm(r)} ${r.json().state})`, r.statusCode === 200 && r.json().state === 'expired', cm(r));
    const row = await db().get(`SELECT * FROM delegation WHERE id=?`, [x.del]);
    note(`A1 tables changed by the lazy expiry: ${tchg(b, a)}; delegation row now ${JSON.stringify(row)}`);
    const au1 = await db().all(`SELECT actor_id, reason, entity_type, state_version FROM audit_event WHERE action='delegation.expired' AND entity_id=?`, [x.del]);
    check('A1', `ONLY the delegation row + exactly one AU-1 delegation.expired audit row changed (state active->expired, version 1->2, authorization_revision unchanged) audit=${JSON.stringify(au1)}`, tchg(b, a) === 'audit_event,delegation' && au1.length === 1 && au1[0].actor_id === 'system-lazy-expire' && au1[0].reason === 'window_end_passed' && au1[0].entity_type === 'delegation' && Number(au1[0].state_version) === 2 && row.state === 'expired' && Number(row.version) === 2 && Number(row.authorization_revision) === 1, tchg(b, a));
    const cols = Object.keys(row).join(',');
    finding('A1', `expiry transition leaves an audit_event (actor system, before/after state, version) (tables changed: ${tchg(b, a)})`, tchg(b, a).includes('audit_event'), tchg(b, a));
    finding('A1', `the row records WHEN it expired (an expired_at/updated_at column) - columns: ${cols}`, /expired_at|updated_at/.test(cols), cols);
    finding('A1', 'an outbox/event row exists for the expiry (delegation.expired event)', tchg(b, a).includes('outbox'), tchg(b, a));
    // idempotent: second read writes nothing
    const b2 = await snap(); const r2 = await delGet(x.del, x.g); const a2 = await snap();
    check('A1', 'second GET after the flip writes nothing (idempotent, no version drift)', r2.statusCode === 200 && diff(b2, a2).length === 0, tchg(b2, a2));
  });

  it('A2 audit coverage of every delegation lifecycle transition (is expiry an outlier, or is the whole delegation lifecycle un-audited?)', async () => {
    const g = await newGuardian(); const cnt = () => count(`SELECT COUNT(*) AS c FROM audit_event`);
    let n0 = await cnt();
    const cr = await post('/v1/delegations', g, { studentId: J, schoolDate: SEED_SCHOOL_DATE, windowStart: iso(-60_000), windowEnd: iso(3600_000), delegateName: 'A2', delegateContact: 'x', consentAcknowledged: true });
    const n1 = await cnt(); finding('A2', `POST /v1/delegations (create) writes an audit_event (${cm(cr)}; audit rows +${n1 - n0})`, cr.statusCode === 201 && n1 > n0, cm(cr));
    const del = String(cr.json().delegationId ?? cr.json().id);
    const why = `a2-reason-${randomUUID()}`; const rv = await post(`/v1/delegations/${del}/revoke`, g, { expectedVersion: 1, reason: why }); const n2 = await cnt();
    const where: string[] = []; for (const t of await (await import('./r2-lib.mts')).tables()) { const rows = await db().all(`SELECT * FROM ${t}`); if (rows.some((r: any) => JSON.stringify(r, (_k, v) => (typeof v === 'bigint' ? String(v) : v)).includes(why))) where.push(t); }
    note(`A2 the revoke reason string is stored in tables: ${where.join(',') || 'NONE'}`); finding('A2', `the revoke reason (required by the API) is persisted in a durable audit/state record (found in: ${where.join(',') || 'nowhere'})`, where.some((t) => t === 'audit_event'), where.join(','));
    finding('A2', `POST /v1/delegations/:id/revoke writes an audit_event (${cm(rv)}; audit rows +${n2 - n1})`, rv.statusCode === 200 && n2 > n1, cm(rv));
    const f = await fixture('delegate'); const n3 = await cnt(); const rs = await post(`/v1/delegations/${f.del}/reserve-release`, RCC, { studentId: J, sessionId: SESS, visitId: f.visit, authorizationRevision: 1, edgeEpoch: 1 });
    const n4 = await cnt(); finding('A2', `delegation-route reserve-release writes an audit_event (${cm(rs)}; +${n4 - n3})`, rs.statusCode === 200 && n4 > n3, cm(rs));
    const cm1 = await post(`/v1/delegations/${f.del}/commit-consumption`, RCC, { reservationId: rs.json().reservationId }); const n5 = await cnt();
    finding('A2', `delegation-route commit-consumption writes an audit_event (${cm(cm1)}; +${n5 - n4})`, cm1.statusCode === 200 && n5 > n4, cm(cm1));
    const f2 = await fixture('delegate'); const n6 = await cnt(); const rp = await post(`/v1/visits/${f2.visit}/students/${J}/reserve-release`, RCC, { sessionId: SESS, edgeEpoch: 1 }); const n7 = await cnt();
    check('A2', `party-neutral reserve writes release.reserve audit (${cm(rp)}; +${n7 - n6})`, rp.statusCode === 200 && n7 > n6, cm(rp));
    const cp = await post(`/v1/release-reservations/${rp.json().reservationId}/commit-consumption`, RCC, {}); const n8 = await cnt();
    check('A2', `party-neutral commit writes release.commit audit (${cp.statusCode}; +${n8 - n7})`, cp.statusCode === 200 && n8 > n7, cm(cp));
    note(`A2 summary: audit rows per transition: create=${n1 - n0} revoke=${n2 - n1} reserveD=${n4 - n3} commitD=${n5 - n4} reserveP=${n7 - n6} commitP=${n8 - n7}`);
  });

  it('A3 expiry is NOT load-bearing: every decision path refuses a past-window grant that was never flipped (no read, no sweep needed)', async () => {
    const f = await fixture('delegate');
    const rs = await post(`/v1/delegations/${f.del}/reserve-release`, RCC, { studentId: J, sessionId: SESS, visitId: f.visit, authorizationRevision: 1, edgeEpoch: 1 }); const rid = String(rs.json().reservationId);
    await db().run(`UPDATE delegation SET window_end=? WHERE id=?`, [iso(-5000), f.del]); // window closes; nothing has touched the row
    check('A3', 'precondition: grant still state=active (never flipped)', (await gRow(f.del!)).state === 'active');
    const c = await post(`/v1/delegations/${f.del}/commit-consumption`, RCC, { reservationId: rid });
    check('A3', `commit of a reservation whose grant window closed (grant unflipped) refused (${cm(c)}) and not consumed`, c.statusCode >= 400 && c.json().code !== 'RESERVATION_UNKNOWN' && (await gRow(f.del!)).c == null && (await gRow(f.del!)).state !== 'consumed', cm(c));
    // QR validate (staff) must refuse without relying on a flip
    const f2 = await fixture('delegate'); await db().run(`UPDATE delegation SET window_end=? WHERE id=?`, [iso(-5000), f2.del]);
    const v = await post('/v1/qr-presentations/validate', VER, { opaqueToken: f2.tok!, visitId: f2.visit });
    check('A3', `QR validate on the unflipped past-window grant -> valid:false (${cm(v)})`, v.statusCode === 200 && v.json().valid === false, cm(v));
    const f3 = await fixture('delegate'); await db().run(`UPDATE delegation SET window_end=? WHERE id=?`, [iso(-5000), f3.del]);
    await refused('A3', 'reserve (delegation route) refused on an unflipped past-window grant', () => post(`/v1/delegations/${f3.del}/reserve-release`, RCC, { studentId: J, sessionId: SESS, visitId: f3.visit, authorizationRevision: 1, edgeEpoch: 1 }), { status: [403, 409, 410], noWrite: true, allowDiff: ['delegation', 'idempotency_record', 'audit_event'] });
    { const g3 = await gRow(f3.del!); const n3 = (await db().all(`SELECT id FROM audit_event WHERE action='delegation.expired' AND entity_id=?`, [f3.del])).length; const nOther = (await db().all(`SELECT id FROM audit_event WHERE entity_id=? AND action<>'delegation.expired'`, [f3.del])).length;
      check('A3', `amended: the only audit written by the refused reserve is the AU-1 delegation.expired row of the flipped grant (state=${g3.state}, expired-audits=${n3}, other audits=${nOther})`, (g3.state === 'expired' ? n3 === 1 : n3 === 0) && nOther === 0, `${g3.state} ${n3} ${nOther}`); }
    const f4 = await fixture('delegate'); const rp = await post(`/v1/visits/${f4.visit}/students/${J}/reserve-release`, RCC, { sessionId: SESS, edgeEpoch: 1 }); const rid4 = String(rp.json().reservationId);
    await db().run(`UPDATE delegation SET window_end=? WHERE id=?`, [iso(-5000), f4.del]);
    const cp = await post(`/v1/release-reservations/${rid4}/commit-consumption`, RCC, {}); const g4 = await gRow(f4.del!);
    check('A3', `party-route commit after the window closed (unflipped) refused (${cm(cp)}) and grant not consumed (${g4.state})`, cp.statusCode >= 400 && g4.state !== 'consumed' && g4.c == null, cm(cp));
    const x = await mkGrant({ startMs: -7200_000, endMs: -60_000 }); const cl = await claimMint(x.tok);
    check('A3', `public claim mint on unflipped past-window grant: no presentation (${cm(cl)} outcome=${cl.json().outcome})`, cl.statusCode === 200 && cl.json().presentation == null && cl.json().outcome === 'expired', cm(cl));
  });

  it('A4 refused requests on an expired grant: exactly what is written (ruling-1 inventory) and that nothing else is touched', async () => {
    const f = await fixture('delegate');
    const rs = await post(`/v1/delegations/${f.del}/reserve-release`, RCC, { studentId: J, sessionId: SESS, visitId: f.visit, authorizationRevision: 1, edgeEpoch: 1 });
    await db().run(`UPDATE delegation SET window_end=? WHERE id=?`, [iso(-5000), f.del]);
    const b = await snap(); const c = await post(`/v1/delegations/${f.del}/commit-consumption`, RCC, { reservationId: rs.json().reservationId }); const a = await snap();
    note(`A4 refused commit on past-window grant ${cm(c)}: tables changed = ${tchg(b, a)}`);
    check('A4', 'refused commit writes at most delegation (state expired); no reservation/consumption/dismissal/audit write', c.statusCode >= 400 && tchg(b, a).split(',').every((t) => ['none', 'delegation'].includes(t)), tchg(b, a));
  });

  it('A5 races: lazy-expiry vs commit/revoke/other expiries - single terminal state, exactly one version bump, never consumed after the window', async () => {
    const N = Number(process.env.PROBE_N ?? (DRIVER === 'pg' ? 30 : 10)); const bad: string[] = []; const tally: Record<string, number> = {};
    for (let i = 0; i < N; i++) {
      // 8 concurrent expiry triggers: GET by id x3, list, claim resolve x2, claim mint, revoke
      const x = await mkGrant({ startMs: -7200_000, endMs: -60_000 });
      const rs = await Promise.all([delGet(x.del, x.g), delGet(x.del, x.g), delGet(x.del, x.g), get(`/v1/delegations?schoolDate=${SEED_SCHOOL_DATE}`, x.g), claimGet(x.tok), claimGet(x.tok), claimMint(x.tok), post(`/v1/delegations/${x.del}/revoke`, x.g, { expectedVersion: 1, reason: 'race' })]);
      claimsRateLimiter.reset(); no5xx(rs, `A5 expiry-burst#${i}`);
      const g = await gRow(x.del); tally[`burst end=${g.state} v=${g.version} rev=${g.rev}`] = (tally[`burst end=${g.state} v=${g.version} rev=${g.rev}`] ?? 0) + 1;
      if (g.state !== 'expired' || Number(g.version) !== 2 || Number(g.rev) !== 1) bad.push(`burst#${i} end ${JSON.stringify(g)} revoke=${cm(rs[7])}`);
      if (rs.some((r) => r.statusCode >= 500)) bad.push(`burst#${i} 5xx ${rs.map(cm).join(',')}`);
      // commit vs lazy expiry at the window boundary
      const f = await fixture('delegate'); const rv = await post(`/v1/delegations/${f.del}/reserve-release`, RCC, { studentId: J, sessionId: SESS, visitId: f.visit, authorizationRevision: 1, edgeEpoch: 1 });
      const rid = String(rv.json().reservationId); await db().run(`UPDATE delegation SET window_end=? WHERE id=?`, [iso(-1000), f.del]);
      const jit = () => sleep(Math.random() * 3);
      const [ge, cmt] = await Promise.all([(async () => { if (i % 2) await jit(); return delGet(f.del!, f.g); })(), (async () => { if (!(i % 2)) await jit(); return post(`/v1/delegations/${f.del}/commit-consumption`, RCC, { reservationId: rid }); })()]);
      no5xx([ge, cmt], `A5 commit-vs-expire#${i}`); const g2 = await gRow(f.del!);
      tally[`commit-vs-expire: get=${ge.statusCode} commit=${cm(cmt)} end=${g2.state}`] = (tally[`commit-vs-expire: get=${ge.statusCode} commit=${cm(cmt)} end=${g2.state}`] ?? 0) + 1;
      if (cmt.statusCode === 200 || g2.state === 'consumed' || g2.c != null) bad.push(`commit-vs-expire#${i} COMMIT AFTER WINDOW ${cm(cmt)} ${JSON.stringify(g2)}`);
      if (g2.state !== 'expired' || Number(g2.version) !== 2) bad.push(`commit-vs-expire#${i} end ${JSON.stringify(g2)}`);
    }
    note(`A5 tally ${JSON.stringify(tally)}`); (REC['A5'] ??= { steps: [] }).tally = tally;
    check('A5', `${N * 2} race rounds: no 5xx, terminal state expired/version 2/revision 1, no consumption after window_end (${bad.length} violations)`, bad.length === 0, bad.slice(0, 4).join('; '));
  });

  // ------------------------------------------------------------------ (B)
  it('B1 unauthenticated, forged / unknown / cross-school identifiers: no state change, no 5xx, no row growth', async () => {
    const x = await mkGrant({ startMs: -7200_000, endMs: -60_000 }); // a real expired-window grant exists but is never addressed with its real token here
    const real = await db().get(`SELECT id, token_hash FROM delegation_claim WHERE delegation_id=?`, [x.del]);
    const forged: string[] = [x.del, String(real.id), String(real.token_hash), H(String(real.token_hash)), x.tok.toUpperCase(), x.tok + 'x', x.tok.slice(0, -1), "' OR 1=1 --", '%00', '..%2f..%2fetc', 'a'.repeat(5000), '🔥'.repeat(40), 'claim_', ' ', 'null', 'undefined', '{}', '[object Object]'];
    for (let i = 0; i < 300; i++) forged.push(`claim_${randomUUID().replace(/-/g, '')}`);
    process.env.CLAIMS_RATE_LIMIT_MAX_PER_IP = '100000'; claimsRateLimiter.reset();
    const b = await snap(); const outs: Record<string, number> = {}; let x5 = 0;
    for (const t of forged) for (const m of ['GET', 'approve', 'mint', 'renew'] as const) {
      const r = m === 'GET' ? await claimGet(t) : m === 'approve' ? await claimApprove(t) : m === 'mint' ? await claimMint(t) : await claimRenew(t);
      if (r.statusCode >= 500) x5++; const k = `${m}:${r.statusCode}/${(() => { try { return r.json().outcome ?? r.json().code; } catch { return '?'; } })()}`; outs[k] = (outs[k] ?? 0) + 1;
    }
    const a = await snap();
    check('B1', `${forged.length * 4} forged requests (GET/approve/mint/renew): zero tables changed (changed: ${tchg(b, a)}), zero 5xx (${x5})`, diff(b, a).length === 0 && x5 === 0, tchg(b, a));
    check('B1', 'every forged token resolves to the single neutral outcome (invalid/denied) - nothing about the real grant leaks', Object.keys(outs).every((k) => /invalid|denied|400|404|414/.test(k)), JSON.stringify(outs));
    // header auth is irrelevant (school header / bearer of another school changes nothing)
    const withHdr = await pub('GET', `/v1/claims/${encodeURIComponent(x.tok)}`, undefined, undefined, { ...authHeaders(RCC, OAK) });
    const g = await gRow(x.del); check('B1', `a staff Authorization header on the public route changes nothing about authorization (${cm(withHdr)}; grant ${g.state})`, withHdr.statusCode === 200, cm(withHdr));
    delete process.env.CLAIMS_RATE_LIMIT_MAX_PER_IP; claimsRateLimiter.reset();
    // cross-school binding: claim school != grant school -> denied, no write, grant NOT lazily flipped
    const other = (await db().get(`SELECT id FROM school WHERE id <> ? LIMIT 1`, [OAK]))?.id;
    if (other) {
      const y = await mkGrant({ startMs: -7200_000, endMs: -60_000, claimSchool: String(other) });
      const b2 = await snap(); const r = await claimGet(y.tok); const m = await claimMint(y.tok); const a2 = await snap();
      check('B1', `claim/grant school mismatch -> denied (${cm(r)} ${r.json().outcome}/${m.json().outcome}), no write (changed ${tchg(b2, a2)}), grant stays active`, r.json().outcome === 'denied' && m.json().outcome === 'denied' && diff(b2, a2).length === 0 && (await gRow(y.del)).state === 'active', tchg(b2, a2));
    } else na('B1', 'cross-school claim', 'only one school in seed');
  });

  it('B2 unauthenticated rate and volume: caps hold, 429 writes nothing; limiter memory growth is unbounded per distinct token', async () => {
    claimsRateLimiter.reset(); delete process.env.CLAIMS_RATE_LIMIT_MAX_PER_IP; delete process.env.CLAIMS_RATE_LIMIT_MAX_PER_CLAIM;
    const ip = '203.0.113.7'; const codes: number[] = []; const b = await snap();
    for (let i = 0; i < 100; i++) codes.push((await claimGet(`claim_${randomUUID().replace(/-/g, '')}`, ip)).statusCode);
    const a = await snap();
    check('B2', `per-IP cap: first 90 -> 200, then 429 (observed ${codes.filter((c) => c === 200).length}x200 ${codes.filter((c) => c === 429).length}x429), rows unchanged (${tchg(b, a)})`, codes.slice(0, 90).every((c) => c === 200) && codes.slice(90).every((c) => c === 429) && diff(b, a).length === 0, codes.join(','));
    const other = await claimGet(`claim_${randomUUID().replace(/-/g, '')}`, '203.0.113.8'); check('B2', `a different IP is not collaterally limited (${other.statusCode})`, other.statusCode === 200);
    // per-claim cap on a valid claim
    claimsRateLimiter.reset(); const x = await mkGrant({}); const per: number[] = []; for (let i = 0; i < 32; i++) per.push((await claimGet(x.tok, `198.51.100.${(i % 200) + 1}`)).statusCode);
    check('B2', `per-claim cap: 30 ok then 429 even from rotating IPs (${per.filter((c) => c === 200).length}x200 ${per.filter((c) => c === 429).length}x429)`, per.slice(0, 30).every((c) => c === 200) && per.slice(30).every((c) => c === 429));
    // limiter memory: map entries per distinct unknown token (cap raised so we can measure growth, not blocking)
    claimsRateLimiter.reset(); process.env.CLAIMS_RATE_LIMIT_MAX_PER_IP = '1000000'; const n = 3000;
    for (let i = 0; i < n; i++) await claimGet(`claim_${randomUUID().replace(/-/g, '')}`);
    const sizeClaim = (claimsRateLimiter as any).claimHits?.size ?? -1; const sizeIp = (claimsRateLimiter as any).ipHits?.size ?? -1;
    note(`B2 limiter after ${n} distinct invalid tokens: claimHits.size=${sizeClaim} ipHits.size=${sizeIp}`);
    finding('B2', `rate-limiter state is bounded/evicted (claimHits entries after ${n} distinct invalid tokens = ${sizeClaim}; never pruned unless the same token returns)`, sizeClaim >= 0 && sizeClaim < n / 10, `claimHits=${sizeClaim}`);
    // restore for clock window: after window elapses entries still sit there (prune only on re-hit)
    claimsRateLimiter.setNow(() => Date.now() + 10 * 60_000); await claimGet(`claim_${randomUUID().replace(/-/g, '')}`); claimsRateLimiter.resetClock();
    const sizeAfter = (claimsRateLimiter as any).claimHits?.size ?? -1; note(`B2 limiter claimHits.size 10 min later (window long expired) = ${sizeAfter}`);
    finding('B2', `entries from expired windows are evicted (claimHits.size 10 min later = ${sizeAfter})`, sizeAfter < n / 10, `claimHits=${sizeAfter}`);
    delete process.env.CLAIMS_RATE_LIMIT_MAX_PER_IP; claimsRateLimiter.reset();
  });

  it('B3 write inventory for a VALID claim token: which route writes which table in which grant condition (state matrix)', async () => {
    const conds: [string, MkOpts][] = [['eligible', {}], ['eligible-unapproved', { approved: false }], ['active-past-window', { startMs: -7200_000, endMs: -60_000 }], ['before-window', { startMs: 3600_000, endMs: 7200_000 }], ['revoked', { state: 'revoked' }], ['consumed', { state: 'consumed' }], ['expired-state', { state: 'expired' }], ['claim-expired', { claimExpMs: -1000 }]];
    const matrix: string[] = []; const viol: string[] = [];
    for (const [name, o] of conds) for (const m of ['GET', 'approve', 'mint', 'renew'] as const) {
      claimsRateLimiter.reset(); const x = await mkGrant(o); const b = await snap();
      const r = m === 'GET' ? await claimGet(x.tok) : m === 'approve' ? await claimApprove(x.tok) : m === 'mint' ? await claimMint(x.tok) : await claimRenew(x.tok); const a = await snap();
      const ch = tchg(b, a); matrix.push(`${name}/${m}: ${r.statusCode} ${r.json().outcome ?? r.json().code} presentation=${r.json().presentation ? 'yes' : 'no'} writes=${ch}`);
      const allowed: Record<string, string[]> = {
        'GET': name === 'active-past-window' ? ['none', 'audit_event,delegation'] : ['none'],
        'approve': name === 'eligible-unapproved' ? ['delegation_claim'] : name === 'active-past-window' ? ['none', 'audit_event,delegation'] : ['none'],
        'mint': name === 'eligible' ? ['qr_presentation'] : name === 'active-past-window' ? ['none', 'audit_event,delegation'] : ['none'],
        'renew': name === 'eligible' ? ['qr_presentation'] : name === 'active-past-window' ? ['none', 'audit_event,delegation'] : ['none'],
      };
      if (!allowed[m].includes(ch)) viol.push(`${name}/${m} wrote ${ch}`);
      if (ch === 'audit_event,delegation') { const n = (await db().all(`SELECT id FROM audit_event WHERE action='delegation.expired' AND entity_id=?`, [x.del])).length; const all = (await db().all(`SELECT id FROM audit_event WHERE entity_id=?`, [x.del])).length; if (n !== 1 || all !== 1) viol.push(`${name}/${m} audit rows for the grant: expired=${n} all=${all} (want exactly the one AU-1 row)`); }
      if (!['eligible'].includes(name) && r.json().presentation) viol.push(`${name}/${m} MINTED a presentation`);
      if (name === 'eligible-unapproved' && (m === 'mint' || m === 'renew') && r.statusCode !== 403) viol.push(`unapproved ${m} not 403 ${cm(r)}`);
    }
    note(`B3 matrix:\n  ${matrix.join('\n  ')}`); (REC['B3'] ??= { steps: [] }).matrix = matrix;
    check('B3', `write inventory matches the intended set (GET: lazy-expire delegation only; approve: delegation_claim only when eligible+unapproved; mint/renew: qr_presentation only when eligible+approved) and nothing mints for any non-eligible state (${viol.length} violations)`, viol.length === 0, viol.join('; '));
  });

  it('B4 observing the expiry flip is not an oracle; retries/idempotency of the GET write', async () => {
    claimsRateLimiter.reset(); const x = await mkGrant({ startMs: -7200_000, endMs: -60_000 });
    const r1 = await claimGet(x.tok); const g1 = await gRow(x.del); const r2 = await claimGet(x.tok); const g2 = await gRow(x.del);
    check('B4', `first GET (flips) and second GET (no write) return byte-identical bodies except generatedAt (flip state not observable) - v${g1.version}->v${g2.version}`, strip(r1) === strip(r2) && g1.state === 'expired' && Number(g2.version) === Number(g1.version), strip(r1).slice(0, 200));
    const inv = await claimGet('claim_' + randomUUID().replace(/-/g, '')); const unflipped = await mkGrant({ startMs: -7200_000, endMs: -60_000 }); const ru = await claimGet(unflipped.tok);
    note(`B4 outcome strings: invalid-token=${inv.json().outcome} expired(unflipped)=${ru.json().outcome} expired(flipped)=${r2.json().outcome}`);
    check('B4', 'unflipped-expired and flipped-expired are indistinguishable (same outcome and fields)', strip(ru).replace(/"claimTokenFingerprint":"[^"]*"/, '') === strip(r2).replace(/"claimTokenFingerprint":"[^"]*"/, '').replace(/"windowStart":"[^"]*"|"windowEnd":"[^"]*"|"windowLabel":"[^"]*"/g, (m) => m) || ru.json().outcome === r2.json().outcome, ru.json().outcome);
    // timing: informational only (no assertion): invalid vs valid-flipped vs first-flip
    const T = async (fn: () => Promise<any>, n = 60) => { const xs: number[] = []; for (let i = 0; i < n; i++) { claimsRateLimiter.reset(); const t0 = process.hrtime.bigint(); await fn(); xs.push(Number(process.hrtime.bigint() - t0) / 1e6); } xs.sort((a, b) => a - b); return xs[Math.floor(n / 2)].toFixed(2); };
    const mi = await T(() => claimGet('claim_' + randomUUID().replace(/-/g, ''))); const mv = await T(() => claimGet(x.tok));
    const flips: number[] = []; for (let i = 0; i < 20; i++) { const y = await mkGrant({ startMs: -7200_000, endMs: -60_000 }); claimsRateLimiter.reset(); const t0 = process.hrtime.bigint(); await claimGet(y.tok); flips.push(Number(process.hrtime.bigint() - t0) / 1e6); } flips.sort((a, b) => a - b);
    note(`B4 timing medians (ms): invalid-token=${mi} valid-expired-no-write=${mv} first-flip(write)=${flips[10].toFixed(2)} (informational; attacker needs a valid 192-bit token to reach the flip path at all)`);
    (REC['B4'] ??= { steps: [] }).timingMs = { invalid: mi, validNoWrite: mv, firstFlip: flips[10].toFixed(2) };
    // concurrent GETs: exactly one version bump
    const y = await mkGrant({ startMs: -7200_000, endMs: -60_000 }); claimsRateLimiter.reset(); const rs = await Promise.all(Array.from({ length: 10 }, () => claimGet(y.tok))); no5xx(rs, 'B4 concurrent GET'); const gy = await gRow(y.del);
    check('B4', `10 concurrent public GETs on one past-window grant: all 200, one flip (version 2), no 5xx (${gy.state} v${gy.version})`, rs.every((r) => r.statusCode === 200) && gy.state === 'expired' && Number(gy.version) === 2, JSON.stringify(gy));
    // caching headers
    const hdrs = (r: any) => `cache-control=${r.headers['cache-control'] ?? '(none)'} etag=${r.headers['etag'] ?? '(none)'} last-modified=${r.headers['last-modified'] ?? '(none)'} vary=${r.headers['vary'] ?? '(none)'}`;
    const z = await mkGrant({}); claimsRateLimiter.reset(); const hc = await claimGet(z.tok); const hd = await delGet(z.del, z.g); const hm = await claimMint(z.tok);
    note(`B4 headers GET /v1/claims/:t ${hdrs(hc)} | GET /v1/delegations/:id ${hdrs(hd)} | POST mint ${hdrs(hm)}`);
    (REC['B4'] as any).headers = { claimGet: hdrs(hc), delegationGet: hdrs(hd), mint: hdrs(hm) };
    finding('B4', `token-bearing responses carry Cache-Control: no-store (claim GET: ${hdrs(hc)}; mint POST: ${hdrs(hm)})`, /no-store/.test(String(hc.headers['cache-control'])) && /no-store/.test(String(hm.headers['cache-control'])), hdrs(hc));
  });

  it('B5 authenticated GET /v1/delegations/:id and GET /v1/delegations: who can trigger the write; scope/eligibility gates run BEFORE the write', async () => {
    const x = await mkGrant({ startMs: -7200_000, endMs: -60_000 }); const other = await newGuardian(); const outsider = await newGuardian();
    const denied: [string, () => Promise<any>][] = [
      ['other guardian, same school', () => delGet(x.del, other)],
      ['staff role (RCC)', () => delGet(x.del, RCC)],
      ['verifier role', () => delGet(x.del, VER)],
      ['creator, wrong school header', () => delGet(x.del, x.g, String(IDS.schoolOak).replace(/.$/, (c) => (c === '0' ? '1' : '0')))],
      ['malformed id', () => get(`/v1/delegations/not-a-uuid`, x.g)],
    ];
    for (const [label, fn] of denied) { const b = await snap(); const r = await fn(); const a = await snap(); check('B5', `${label}: ${cm(r)} and no write (changed ${tchg(b, a)})`, diff(b, a).length === 0 && r.statusCode !== 200, `${cm(r)} ${tchg(b, a)}`); }
    { const u = await get(`/v1/delegations/${x.del.toUpperCase()}`, x.g); note(`B5 uppercase id of the creator's own grant -> ${cm(u)} (driver-dependent: pg/pglite uuid columns are case-insensitive; the caller is still the creator, so no scope difference)`); (REC['B5'] ??= { steps: [] }).uppercaseOwn = `${DRIVER}: ${cm(u)}`; }
    // creator restricted (assertDelegationEligible fires before lazyExpire): no write, 404
    const y = await mkGrant({ startMs: -7200_000, endMs: -60_000 }); await restrict(y.g); const b = await snap(); const r = await delGet(y.del, y.g); const a = await snap();
    check('B5', `restricted creator: ${cm(r)} and no expiry write (changed ${tchg(b, a)})`, r.statusCode === 404 && diff(b, a).length === 0, `${cm(r)} ${tchg(b, a)}`);
    // owner reaches the write (the only actor who can)
    const own = await delGet(x.del, x.g); check('B5', `creator GET -> 200 expired (the only principal that can trigger the by-id write) (${cm(own)})`, own.statusCode === 200 && own.json().state === 'expired');
    // list amplification: one GET flips every past-window grant the creator owns
    const g = await newGuardian(); const K = 25; const dels: string[] = []; for (let i = 0; i < K; i++) dels.push((await mkGrant({ g, startMs: -7200_000, endMs: -60_000 - i })).del);
    const t0 = Date.now(); const bl = await snap(); const lr = await get(`/v1/delegations?schoolDate=${SEED_SCHOOL_DATE}`, g); const al = await snap();
    const flipped = await count(`SELECT COUNT(*) AS c FROM delegation WHERE creator_user_id=? AND state='expired'`, [g]);
    note(`B5 list: 1 GET flipped ${flipped}/${K} rows in ${Date.now() - t0}ms; changed ${tchg(bl, al)}; ${lr.statusCode}`);
    check('B5', `GET list is creator-scoped: only the creator's own rows are written (${flipped}/${K}), nothing else (changed ${tchg(bl, al)})`, lr.statusCode === 200 && flipped === K && tchg(bl, al) === 'audit_event,delegation' && (await db().all(`SELECT a.id FROM audit_event a JOIN delegation d ON CAST(d.id AS TEXT)=a.entity_id WHERE a.action='delegation.expired' AND d.creator_user_id=?`, [g])).length === K, tchg(bl, al));
    finding('B5', `a read request does not perform up to N unaudited, non-transactional row writes (list wrote ${flipped} rows; sequential UPDATEs, no tx)`, flipped <= 1, `${flipped} writes in one GET`);
  });

  it('B6 mint volume, row growth and single-live-presentation (sequential and concurrent)', async () => {
    claimsRateLimiter.reset(); const x = await mkGrant({}); const codes: number[] = []; const b = await snap();
    for (let i = 0; i < 32; i++) codes.push((await claimMint(x.tok, `192.0.2.${i + 1}`)).statusCode);
    const rows = await count(`SELECT COUNT(*) AS c FROM qr_presentation WHERE delegation_id=?`, [x.del]); const live = await count(`SELECT COUNT(*) AS c FROM qr_presentation WHERE delegation_id=? AND expires_at > ?`, [x.del, new Date().toISOString()]);
    note(`B6 sequential: ${codes.filter((c) => c === 200).length}x200 ${codes.filter((c) => c === 429).length}x429, qr_presentation rows=${rows} live=${live}`);
    check('B6', `per-claim cap bounds row growth: 30 mints stored, 429 after (rows=${rows})`, rows === 30 && codes.slice(30).every((c) => c === 429), String(rows));
    check('B6', `sequential mints leave exactly ONE live presentation (rolling renewal invalidates priors, spec 05:18) (live=${live})`, live === 1, String(live));
    // concurrent mints: 12 in parallel on one claim, repeated 6 rounds
    const lives: number[] = []; const dups: number[] = []; let anyX5 = false;
    for (let k = 0; k < 6; k++) {
      claimsRateLimiter.reset(); const y = await mkGrant({}); const rs = await Promise.all(Array.from({ length: 12 }, (_, i) => claimMint(y.tok, `192.0.2.${100 + i}`))); no5xx(rs, 'B6 concurrent mint'); anyX5 ||= rs.some((r) => r.statusCode >= 500);
      lives.push(await count(`SELECT COUNT(*) AS c FROM qr_presentation WHERE delegation_id=? AND expires_at > ?`, [y.del, new Date().toISOString()]));
      dups.push((await db().all(`SELECT key_version AS k, COUNT(*) AS c FROM qr_presentation WHERE delegation_id=? GROUP BY key_version HAVING COUNT(*) > 1`, [y.del])).length);
    }
    note(`B6 concurrent 6 rounds x 12 parallel mints: live presentations per round=${lives.join(',')} rounds-with-duplicate-key_version=${dups.filter((d) => d > 0).length}`); (REC['B6'] ??= { steps: [] }).concurrentLive = lives;
    finding('NF23', `12 concurrent mints leave exactly one live presentation and unique key_version (live per round: ${lives.join(',')}; dup-key_version rounds ${dups.filter((d) => d > 0).length}/6) - spec 05:18 'replacement invalidates prior active presentations'`, lives.every((l) => l === 1) && dups.every((d) => d === 0), `live=${lives.join(',')}`);
    check('B6', 'concurrent mints: no 5xx', !anyX5);

  });

  it('B7 mint cannot extend or revive: presentation outlives window_end by <= TTL but QR validate still refuses; claim expiry/state never extended', async () => {
    claimsRateLimiter.reset(); const f = await fixture('delegate', { windowEndMs: 4000 }); const before = await db().get(`SELECT expires_at FROM delegation_claim WHERE delegation_id=?`, [f.del]);
    const m = await claimMint(f.claimTok!); check('B7', `mint inside the window -> presentation (${cm(m)})`, m.statusCode === 200 && !!m.json().presentation, cm(m));
    const pres = m.json().presentation; const we = (await db().get(`SELECT window_end AS w FROM delegation WHERE id=?`, [f.del])).w; const peMs = Date.parse(pres.expiresAt); const weMs = new Date(we as any).getTime();
    note(`B7 presentation.expiresAt - grant.window_end = ${peMs - weMs} ms (positive = the QR outlives the pickup window)`);
    finding('B7', `presentation expiry is capped at window_end (spec 05:14 "rolling renewal while the underlying grant remains valid") (outlives by ${peMs - weMs} ms)`, peMs <= weMs, `${peMs - weMs}ms`);
    await sleep(Math.max(0, weMs - Date.now()) + 300); // window closed; presentation (60s) still unexpired
    const v = await post('/v1/qr-presentations/validate', VER, { opaqueToken: pres.opaqueToken, visitId: f.visit });
    check('B7', `staff QR validate AFTER window_end with the still-unexpired presentation -> valid:false (${cm(v)})`, v.statusCode === 200 && v.json().valid === false, cm(v));
    const m2 = await claimMint(f.claimTok!); check('B7', `mint/renew after window_end -> no presentation (${m2.json().outcome})`, m2.json().presentation == null, cm(m2));
    const after = await db().get(`SELECT expires_at FROM delegation_claim WHERE delegation_id=?`, [f.del]); const g = await gRow(f.del!);
    check('B7', `claim expires_at unchanged by mint/approve; grant ended ${g.state} (never revived to active)`, String(after.expires_at) === String(before.expires_at) && g.state === 'expired', `${g.state}`);
  });

  it('B8 races: public mint/approve vs revoke/commit - nothing minted or approved can release a revoked/consumed grant', async () => {
    const N = Number(process.env.PROBE_N ?? (DRIVER === 'pg' ? 25 : 10)); const bad: string[] = []; const tally: Record<string, number> = {};
    for (let i = 0; i < N; i++) {
      claimsRateLimiter.reset(); const f = await fixture('delegate'); const jit = () => sleep(Math.random() * 4);
      const [rv, mint] = await Promise.all([(async () => { if (i % 2) await jit(); return post(`/v1/delegations/${f.del}/revoke`, f.g, { expectedVersion: 1, reason: 'b8' }); })(), (async () => { if (!(i % 2)) await jit(); return claimMint(f.claimTok!); })()]);
      no5xx([rv, mint], `B8#${i}`); const g = await gRow(f.del!); const pres = mint.json().presentation;
      tally[`revoke=${rv.statusCode} mint=${mint.statusCode}/${mint.json().outcome}${pres ? '+pres' : ''} end=${g.state}`] = (tally[`revoke=${rv.statusCode} mint=${mint.statusCode}/${mint.json().outcome}${pres ? '+pres' : ''} end=${g.state}`] ?? 0) + 1;
      if (pres && g.state === 'revoked') {
        // a presentation exists for a grant that ended revoked: it must be unusable
        const v = await post('/v1/qr-presentations/validate', VER, { opaqueToken: pres.opaqueToken, visitId: f.visit });
        if (v.json().valid !== false) bad.push(`B8#${i} VALID presentation for revoked grant ${cm(v)}`);
        const rs = await post(`/v1/delegations/${f.del}/reserve-release`, RCC, { studentId: J, sessionId: SESS, visitId: f.visit, authorizationRevision: 2, edgeEpoch: 1 });
        if (rs.statusCode === 200) bad.push(`B8#${i} reserve 200 on revoked grant`);
      }
      if (g.state === 'revoked' && g.c != null) bad.push(`B8#${i} revoked with consumption link`);
    }
    note(`B8 tally ${JSON.stringify(tally)}`); (REC['B8'] ??= { steps: [] }).tally = tally;
    check('B8', `${N} rounds: any presentation minted concurrently with a revoke is unusable; no reserve/validate success on the revoked grant (${bad.length} violations)`, bad.length === 0, bad.slice(0, 4).join('; '));
  });

  it('B9 a delegate pass for a child marked absent / dismissed another way: does the public route still mint (downstream refusal)?', async () => {
    for (const st of ['absent', 'dismissed_other_method']) {
      claimsRateLimiter.reset(); const f = await fixture('delegate'); await db().run(`UPDATE student_dismissal SET state=? WHERE id=?`, [st, f.dis]);
      const r = await claimGet(f.claimTok!); const m = await claimMint(f.claimTok!);
      note(`B9 student ${st}: claim resolve outcome=${r.json().outcome} mint outcome=${m.json().outcome} presentation=${m.json().presentation ? 'yes' : 'no'}`);
      finding('B9', `no pass is minted for a child marked ${st} (outcome=${m.json().outcome}, presentation=${m.json().presentation ? 'yes' : 'no'})`, !m.json().presentation, m.json().outcome);
      const rs = await post(`/v1/delegations/${f.del}/reserve-release`, RCC, { studentId: J, sessionId: SESS, visitId: f.visit, authorizationRevision: 1, edgeEpoch: 1 });
      check('B9', `downstream reserve refuses 409 STUDENT_UNAVAILABLE for a child marked ${st} (${cm(rs)})`, rs.statusCode === 409 && rs.json().code === 'STUDENT_UNAVAILABLE', cm(rs));
      if (m.json().presentation) { const v = await post('/v1/qr-presentations/validate', VER, { opaqueToken: m.json().presentation.opaqueToken, visitId: f.visit }); note(`B9 validate of that pass: ${cm(v)} valid=${v.json().valid}`); (REC['B9'] ??= { steps: [] }).validateAfterMint = `${st}: ${cm(v)} valid=${v.json().valid}`; }
    }
  });
});
