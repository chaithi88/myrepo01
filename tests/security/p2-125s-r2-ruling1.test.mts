/** P2-125s P2-120d RULING 1 inventory: what exactly does a REFUSED request write when it loads a delegation whose window has passed (lazy expiry)?
 * Full-table before/after snapshot on 3 drivers. Ruling text under test: "a refused request may persist ONLY the expiry transition (delegation.state/version) and its audit; nothing else".
 * Per row: tables changed, delegation columns changed, audit/idempotency deltas, second identical refusal writes NOTHING more. Anything beyond delegation(+audit_event) is a FINDING.
 * Ruling 2 (Q-RTC1) is only checked fail-closed in p2-125s-r2-strand. Local synthetic only. */
import { describe, it, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import { na, routeAbsent, DRIVER, FIXED, IDS, J, RCC, VER, REC, ctx, note, openCtx, closeCtx, db, cm, post, get, check, finding, fixture, snap, diff, setMode, setTag, authHeaders, OAK } from './r2-lib.mts';
setTag('RULING1');
const reserveD = (v: string, del: string) => post(`/v1/delegations/${del}/reserve-release`, RCC, { studentId: J, sessionId: IDS.sessionOakEnhanced, visitId: v, authorizationRevision: 1, edgeEpoch: 1 });
const verify = (v: string, person: string) => post(`/v1/visits/${v}/driver-verifications`, VER, { driverPersonId: person, approvedMethod: 'staff_visual_id_check', authorizationRevision: 1, expectedVersion: 1 });
const INV: any[] = [];

type Case = { name: string; takeover: boolean; preReserve: boolean; call: (f: any, rid: string | null) => Promise<any>; wantStatus: (s: number) => boolean };
const cases: Case[] = [
  { name: 'reserve-release (delegate) after takeover + window past', takeover: true, preReserve: false, call: (f) => reserveD(f.visit, f.del), wantStatus: (s) => s >= 400 && s < 500 },
  { name: 'reserve-release (delegate), window past, no takeover', takeover: false, preReserve: false, call: (f) => reserveD(f.visit, f.del), wantStatus: (s) => s >= 400 && s < 500 },
  { name: 'commit-consumption (delegate) after takeover + window past (uncommitted reservation existed)', takeover: true, preReserve: true, call: (f, rid) => post(`/v1/delegations/${f.del}/commit-consumption`, RCC, { reservationId: rid }), wantStatus: (s) => s >= 400 && s < 500 },
  { name: 'commit-consumption (delegate), window past, no takeover', takeover: false, preReserve: true, call: (f, rid) => post(`/v1/delegations/${f.del}/commit-consumption`, RCC, { reservationId: rid }), wantStatus: (s) => s >= 400 && s < 500 },
  { name: 'driver-verifications for the delegate, window past', takeover: false, preReserve: false, call: (f) => verify(f.visit, f.del), wantStatus: (s) => s >= 400 && s < 500 },
  { name: 'QR validate (fresh), window past', takeover: false, preReserve: false, call: (f) => post('/v1/qr-presentations/validate', VER, { opaqueToken: f.tok, visitId: f.visit }), wantStatus: (s) => s === 200 || (s >= 400 && s < 500) },
  { name: 'claim presentation mint (unauthenticated token route), window past', takeover: false, preReserve: false, call: (f) => ctx.app.inject({ method: 'POST', url: `/v1/claims/${f.claimTok}/presentations`, payload: {} }), wantStatus: (s) => s === 200 || (s >= 400 && s < 500) },
  { name: 'GET /v1/delegations/:id (creator guardian), window past', takeover: false, preReserve: false, call: (f) => get(`/v1/delegations/${f.del}`, f.g), wantStatus: (s) => s === 200 || (s >= 400 && s < 500) },
];

describe(`P2-125s ruling 1 write inventory (${DRIVER}, ${FIXED ? 'fixed' : 'baseline'})`, { concurrency: 1 }, () => {
  before(openCtx); after(async () => { REC.inventory = INV; await closeCtx('ruling1'); });
  for (const c of cases) it(c.name, async () => {
    await setMode('ENHANCED_SECURITY');
    const f: any = await fixture('delegate');
    let rid: string | null = null;
    if (c.preReserve) { const rs = await reserveD(f.visit, f.del); if (rs.statusCode !== 200) throw new Error(`pre-reserve ${cm(rs)}`); rid = String(rs.json().reservationId); }
    await db().run(`UPDATE delegation SET window_end=? WHERE id=?`, [new Date(Date.now() - 5000).toISOString(), f.del]);
    if (c.takeover && c.preReserve) await db().run(`UPDATE release_reservation SET expires_at=? WHERE id=?`, [new Date(Date.now() - 5000).toISOString(), rid]); // staging: uncommitted reservation already expired so takeover is eligible
    if (c.takeover) { const t = await post(`/v1/visits/${f.visit}/guardian-takeover`, VER, { studentId: J, guardianUserId: f.g }); if (routeAbsent(t) || t.statusCode === 404) { na('RULING1', c.name, `guardian-takeover route absent at this target (${cm(t)})`); return; } if (t.statusCode !== 200) throw new Error(`takeover ${cm(t)}`); }
    const d0 = await db().get(`SELECT * FROM delegation WHERE id=?`, [f.del]);
    const b = await snap(); const r = await c.call(f, rid); const a = await snap(); const changed = diff(b, a);
    const d1 = await db().get(`SELECT * FROM delegation WHERE id=?`, [f.del]);
    const cols = Object.keys(d0).filter((k) => JSON.stringify(d0[k]) !== JSON.stringify(d1[k]));
    const b2 = await snap(); const r2 = await c.call(f, rid); const a2 = await snap(); const again = diff(b2, a2);
    const beyond = changed.filter((t) => !t.startsWith('delegation') || t.startsWith('delegation_'));
    const rec = { case: c.name, status: r.statusCode, code: (() => { try { return r.json().code ?? r.json().reasonCode ?? null; } catch { return null; } })(), tablesChanged: changed, delegationColsChanged: cols, delegation: `${d0.state}/v${d0.version}->${d1.state}/v${d1.version}`, secondRequestStatus: r2.statusCode, secondRequestWrites: again };
    INV.push(rec); note(`INVENTORY ${JSON.stringify(rec)}`);
    check('RULING1', `${c.name}: refusal status ok (${cm(r)})`, c.wantStatus(r.statusCode), cm(r));
    const beyondEff = c.name.startsWith('QR validate') ? beyond.filter((t) => !t.startsWith('idempotency_record')) : beyond;
    if (c.name.startsWith('QR validate')) note(`RULING1 NOTE QR validate refusal is a 200 valid:false and stores an idempotency_record (same for any 2xx); not a 4xx`);
    finding('RULING1', `${c.name}: tables written by the refused request = [${changed.join(',') || 'none'}]; delegation cols=[${cols.join(',') || 'none'}] (${rec.delegation}); nothing beyond delegation (+audit_event)`, beyondEff.length === 0, `BEYOND: ${beyondEff.join(',')}`);
    const isQr = c.name.startsWith('QR validate');
    check('RULING1', `${c.name}: identical second refusal writes NOTHING${isQr ? ' except one more idempotency_record (a fresh key each call; QR validate stores its valid:false 200 by design)' : ''} (${again.join(',') || 'none'})`, isQr ? again.every((t) => t.startsWith('idempotency_record')) : again.length === 0, again.join(','));
  });
});
