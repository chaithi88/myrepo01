/** P2-125s6 (RG Security, Mon 2026-11-23 CT) R-RAW-1 / R-RAW-2 recheck of services/cloud-api/src/util/rawAudit.ts (Backend P2-123l).
 * S  static: every INSERT INTO audit_event / outbox_event in src lives in util/rawAudit.ts or util/auditEvent.ts (0 unguarded writers);
 *    17 insertRawAuditEvent + 3 insertRawOutboxEvent call sites; RTC snapshot uses snapshotReturnToClassBefore (no JSON.stringify(row)).
 * K  key sets: AU catalog = 26 keys (incl. guardianUserId/guardian_user_id/permissions); core = exactly 26 minus those 3 (23).
 * D  dynamic, each of the 23 core keys x {top-level, nested-in-array, UPPER_SNAKE spelling, JSON-string state} on audit + {nested} on outbox:
 *    rejected with ForbiddenCoreAuditPayloadError, constant message (no value echo), 0 rows written even when the same transaction wrote a
 *    legal row first (fail closed). Legal guardian_user_id / guardianUserId / permissions rows are accepted (top-level and nested).
 * A  AU-1/2/3 runtime guard still refuses guardianUserId (26-key guard unchanged).
 * L  live emitter key sets vs RAW_AUDIT_EMITTER_ALLOWED_KEYS (the R-RAW-2 pin): drive real flows, then every object-shaped before/after
 *    of a pinned action must use only pinned top-level keys (this is the check a pin test must make).
 * Info (never BAD): near-miss spellings and a forbidden key hidden inside a JSON string nested in an object value. No product code. */
import { describe, it, before, after } from 'node:test';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DRIVER, ROOT, IDS, J, RCC, VER, OAK, SESS, REC, setTag, note, openCtx, closeCtx, db, cm, post, check, finding, na, count, dver, openSession, openVisit, freshDate, newGuardian, setMode, fixture } from '../r2-lib.mts';
setTag('RRAW');
const MARK = `S6RAW${randomUUID().slice(0, 8)}`;
const pj = (v: any) => (v == null ? null : typeof v === 'string' ? (() => { try { return JSON.parse(v); } catch { return v; } })() : v);
const snakeUpper = (k: string) => k.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase();
let RA: any = null; const AE = await import(`${ROOT}/src/util/auditEvent.ts`);
try { RA = await import(`${ROOT}/src/util/rawAudit.ts`); } catch (e) { RA = null; }
function walk(dir: string): string[] { const out: string[] = []; for (const n of fs.readdirSync(dir)) { const p = path.join(dir, n); if (fs.statSync(p).isDirectory()) out.push(...walk(p)); else if (/\.(ts|mts|js)$/.test(n)) out.push(p); } return out; }
const base = () => ({ tenantId: IDS.tenant, schoolId: OAK, actorId: IDS.userOakAdmin, action: 's6_probe', entityType: 's6_probe', entityId: randomUUID(), reason: null, stateVersion: 1, sessionId: null });
async function tryAudit(input: any) { const before = await count(`SELECT COUNT(*) AS c FROM audit_event`); let err: any = null;
  try { await db().transaction(async () => { await RA.insertRawAuditEvent(db(), { ...base(), afterState: { legal: 'first row in same tx' } }); await RA.insertRawAuditEvent(db(), { ...base(), ...input }); }); } catch (e) { err = e; }
  return { err, delta: (await count(`SELECT COUNT(*) AS c FROM audit_event`)) - before }; }
async function tryOutbox(payload: any) { const before = await count(`SELECT COUNT(*) AS c FROM outbox_event`); let err: any = null; const id = randomUUID();
  try { await db().transaction(async () => { await RA.insertRawOutboxEvent(db(), { eventId: id, tenantId: IDS.tenant, schoolId: OAK, sessionId: null, aggregateId: randomUUID(), aggregateVersion: 1, eventType: 's6.probe', payload }); }); } catch (e) { err = e; }
  return { err, delta: (await count(`SELECT COUNT(*) AS c FROM outbox_event`)) - before }; }
const rejectedOk = (r: any) => !!r.err && r.err.name === 'ForbiddenCoreAuditPayloadError' && !String(r.err.message).includes(MARK) && r.delta === 0;

// P2-131bc: reviewed pin (kind|file|enclosing function|literal). 17 audit + 3 outbox carried from c5874ffa; the 10 marked NEW are the five P2-131b/c pairs on 211b90bc.
const RAW_SITES_211B90BC = [
  'audit|services/authorizationProtocolService.ts|auditRelease|(dynamic)', 'audit|services/authorizationProtocolService.ts|auditVisitParty|(dynamic)',
  'audit|services/batchService.ts|holdBatch|\'hold_batch\'', 'audit|services/batchService.ts|beginBatchClearing|\'batch.clearing_started\'', 'outbox|services/batchService.ts|beginBatchClearing|\'batch.clearing_started\'',
  'audit|services/batchService.ts|closeBatch|\'batch.closed\'', 'outbox|services/batchService.ts|closeBatch|\'batch.closed\'',
  'audit|services/dismissalService.ts|insertDismissalAudit|(dynamic)', 'audit|services/dismissalService.ts|returnToClass|\'dismissal_return_to_class\'',
  'audit|services/dismissalService.ts|markAbsent|\'dismissal.marked_absent\'', 'outbox|services/dismissalService.ts|markAbsent|\'dismissal.marked_absent\'',
  'audit|services/dismissalService.ts|dismissOtherMethod|\'dismissal.dismissed_other_method\'', 'outbox|services/dismissalService.ts|dismissOtherMethod|\'dismissal.dismissed_other_method\'',
  'audit|services/exceptionsService.ts|resolveException|\'exception_resolve\'', 'audit|services/exceptionsService.ts|proposeExceptionResolution|\'exception_resolution_proposal\'',
  'audit|services/exceptionsService.ts|approveExceptionSecondary|\'exception_secondary_approval\'', 'audit|services/exceptionsService.ts|assignExceptionOwner|\'exception_owner_assign\'',
  'audit|services/exceptionsService.ts|insertAssignAudit|\'assign_role\'', 'outbox|services/exceptionsService.ts|insertOutbox|(dynamic)',
  'audit|services/guardianArrivalService.ts|confirmGuardianArrival|\'guardian_arrival_confirm\'', 'audit|services/guardianArrivalService.ts|takeoverGuardianArrival|\'visit_party.guardian_takeover\'',
  'outbox|services/pickupPlanService.ts|insertCancelledOutbox|\'pickup-plan-change.cancelled\'',
  'audit|services/sessionService.ts|createSession|\'create_session\'', 'audit|services/sessionService.ts|closeSessionInTransaction|\'session_close\'', 'audit|services/sessionService.ts|reopenSessionInTransaction|\'session_reopen\'', 'outbox|services/sessionService.ts|insertSessionOutbox|(dynamic)',
  'audit|services/verificationService.ts|recordDriverVerification|\'driver_verification.recorded\'',
  'audit|services/visitService.ts|resolveVisit|\'visit_disassociate_observation\'', 'audit|services/visitService.ts|exitVisit|\'visit.exited\'', 'outbox|services/visitService.ts|exitVisit|\'visit.exited\'',
];
const RAW_SITES_7C1920F9 = [...RAW_SITES_211B90BC,
  // P2-131c2 7c1920f9: three NEW audit+outbox pairs (cancel, discard, revert). Q1 school_admin record is NOT a new writer: it reuses markAbsent/dismissOtherMethod (actorRole + staffReasonCode in the same pinned keys).
  'audit|services/visitService.ts|cancelVisit|\'visit.cancelled\'', 'outbox|services/visitService.ts|cancelVisit|\'visit.cancelled\'',
  'audit|services/batchService.ts|discardBatch|\'batch.discarded\'', 'outbox|services/batchService.ts|discardBatch|\'batch.discarded\'',
  'audit|services/dismissalService.ts|revertDismissalDisposition|\'dismissal.disposition_reverted\'', 'outbox|services/dismissalService.ts|revertDismissalDisposition|\'dismissal.disposition_reverted\'',
];
// Tip selection (P2-131bc ruling, both tips): RAW_PIN=211b90bc|7c1920f9 forces; default auto = 7c1920f9 pin when the revert route is registered, else the 211b90bc pin.
// Auto keys on the ROUTE (not on the writer), so deleting a c2 writer while keeping its route fails by NAME as 'removed', never silently falls back to the smaller pin.
const TIP = (() => { const forced = process.env.RAW_PIN; if (forced === '211b90bc' || forced === '7c1920f9') return forced; try { return /\/v1\/dismissals\/:dismissalId\/revert/.test(fs.readFileSync(path.join(ROOT, 'src/routes/register.ts'), 'utf8')) ? '7c1920f9' : '211b90bc'; } catch { return '211b90bc'; } })();
const PIN_SITES = TIP === '7c1920f9' ? RAW_SITES_7C1920F9 : RAW_SITES_211B90BC; const PIN_N = TIP === '7c1920f9' ? 36 : 30;
note(`RRAW pin tip=${TIP} sites=${PIN_SITES.length}`);
describe(`P2-125s6 R-RAW-1/2 [${DRIVER}/${process.env.PROBE_EXPECT ?? 'fixed'}]`, { concurrency: 1 }, () => {
  before(openCtx);
  after(async () => { await closeCtx('s6-rraw'); });

  it('S static routing', async () => {
    const src = path.join(ROOT, 'src'); const files = walk(src);
    const writers: string[] = []; let rawAuditCalls = 0, rawOutboxCalls = 0; const callSites: string[] = [];
    for (const f of files) { const t = fs.readFileSync(f, 'utf8'); const rel = path.relative(src, f);
      for (const m of t.matchAll(/INSERT\s+INTO\s+["`]?(audit_event|outbox_event)\b/gi)) writers.push(`${rel}:${t.slice(0, m.index).split('\n').length}:${m[1]}`);
      for (const m of t.matchAll(/(?<!function )\binsertRawAuditEvent\s*\(\s*db\s*,/g)) { rawAuditCalls++; callSites.push(`${rel}:${t.slice(0, m.index).split('\n').length}`); }
      for (const m of t.matchAll(/(?<!function )\binsertRawOutboxEvent\s*\(\s*db\s*,/g)) { rawOutboxCalls++; callSites.push(`${rel}:${t.slice(0, m.index).split('\n').length}`); } }
    const unguarded = writers.filter((w) => !/^util\/(rawAudit|auditEvent)\.ts:/.test(w));
    note(`S writers=${JSON.stringify(writers)} rawAuditCalls=${rawAuditCalls} rawOutboxCalls=${rawOutboxCalls} callSites=${callSites.join(' ')}`); REC.static = { writers, unguarded, rawAuditCalls, rawOutboxCalls, callSites };
    check('S', `0 unguarded raw audit_event/outbox_event writers outside util/rawAudit.ts + util/auditEvent.ts (${unguarded.length}: ${unguarded.join(' ')})`, unguarded.length === 0 && !!RA);
    // P2-131bc ruling (RG Security, 2026-12-03 CT): the frozen COUNT (17+3) is replaced by a frozen KEY SET of every call site, `kind|file|enclosing function|action-or-eventType literal`,
    // reviewed site by site on Backend 211b90bc: 22 audit + 8 outbox = the 17+3 of c5874ffa PLUS five audit/outbox PAIRS (marked_absent, dismissed_other_method, visit.exited,
    // batch.clearing_started, batch.closed). A new, removed or re-pointed writer now fails by NAME (and so does a writer that no longer goes through insertRaw*Event, via S1/S3 below).
    const sites: string[] = [];
    for (const f of files) { const t = fs.readFileSync(f, 'utf8'); const rel = path.relative(src, f).split(path.sep).join('/');
      for (const m of t.matchAll(/(?<!function )\binsertRaw(Audit|Outbox)Event\s*\(\s*db\s*,/g)) { const kind = m[1] === 'Audit' ? 'audit' : 'outbox'; const fns = [...t.slice(0, m.index).matchAll(/(?:^|\s)(?:async\s+)?function\s+(\w+)/g)]; const fn = fns.length ? fns[fns.length - 1][1] : '?';
        const lit = t.slice(m.index! + m[0].length, m.index! + m[0].length + 1400).match(new RegExp(`${kind === 'audit' ? 'action' : 'eventType'}\\s*:\\s*('[^']*')`)); sites.push(`${kind}|${rel}|${fn}|${lit ? lit[1] : '(dynamic)'}`); } }
    sites.sort(); const pinned = [...PIN_SITES].sort(); const added = sites.filter((x) => !pinned.includes(x)), removed = pinned.filter((x) => !sites.includes(x));
    note(`S sites=${sites.length} (audit ${sites.filter((x) => x.startsWith('audit')).length}, outbox ${sites.filter((x) => x.startsWith('outbox')).length}) added=${JSON.stringify(added)} removed=${JSON.stringify(removed)}`); REC.static.sites = sites;
    check('S', `raw writer call-site KEY SET == the reviewed ${TIP} pin (${PIN_N === 36 ? '25 audit + 11 outbox' : '22 audit + 8 outbox'}; added=[${added.join(' ; ')}] removed=[${removed.join(' ; ')}])`, added.length === 0 && removed.length === 0 && sites.length === PIN_N);
    const anyForm = files.reduce((n, f) => n + [...fs.readFileSync(f, 'utf8').matchAll(/(?<!function )\binsertRaw(Audit|Outbox)Event\s*\(/g)].length, 0);
    check('S', `every insertRaw*Event call passes db as first argument, so none escapes the pinned set (${anyForm} calls vs ${rawAuditCalls + rawOutboxCalls} pinned-form)`, anyForm === rawAuditCalls + rawOutboxCalls);
    const mut = files.filter((f) => !/\/util\/(rawAudit|auditEvent)\.ts$/.test(f.split(path.sep).join('/'))).flatMap((f) => [...fs.readFileSync(f, 'utf8').matchAll(/\b(UPDATE|DELETE\s+FROM|REPLACE\s+INTO|TRUNCATE(?:\s+TABLE)?)\s+["`]?(audit_event|outbox_event)\b/gi)].map((m) => `${path.relative(src, f)}:${m[1]} ${m[2]}`));
    check('S', `no UPDATE/DELETE/REPLACE/TRUNCATE of audit_event or outbox_event anywhere in src outside util/rawAudit.ts + util/auditEvent.ts (${mut.length}: ${mut.join(' ')})`, mut.length === 0);
    const ds = fs.readFileSync(path.join(src, 'services/dismissalService.ts'), 'utf8');
    check('S', `RTC audit uses snapshotReturnToClassBefore and no JSON.stringify(row) remains in dismissalService.ts`, /snapshotReturnToClassBefore\(/.test(ds) && !/JSON\.stringify\(row\)/.test(ds));
  });

  it('K key sets (AU 26 vs core 23)', async () => {
    const all = [...AE.FORBIDDEN_AUDIT_PAYLOAD_KEYS]; const core = RA ? [...RA.CORE_FORBIDDEN_AUDIT_PAYLOAD_KEYS] : [];
    const exempt = all.filter((k) => !core.includes(k)).sort();
    note(`K AU=${all.length} core=${core.length} exempt=${exempt.join(',')}`);
    check('K', `AU catalog 26 keys incl. guardianUserId/guardian_user_id/permissions (${all.length})`, all.length === 26 && ['guardianUserId', 'guardian_user_id', 'permissions'].every((k) => all.includes(k)));
    check('K', `core = 26 minus exactly {guardianUserId, guardian_user_id, permissions} = 23 (${core.length}; exempt=${exempt.join(',')})`, core.length === 23 && JSON.stringify(exempt) === JSON.stringify(['guardianUserId', 'guardian_user_id', 'permissions'].sort()) && core.every((k) => all.includes(k)));
  });

  it('K2 (P2-131bc) the R-RAW-2 emitter pin for the 5 new actions equals the Architect catalog exactly (no extra allowed key)', async () => {
    if (!RA) { check('K2', 'pin map exists', false); return; }
    const catDir = path.resolve(ROOT, '../../packages/contracts/audit'); const rd = (f: string) => JSON.parse(fs.readFileSync(path.join(catDir, f), 'utf8'));
    const PIN: Record<string, readonly string[]> = RA.RAW_AUDIT_EMITTER_ALLOWED_KEYS; const bad: string[] = [];
    // expected = p2-131a events; on the 7c1920f9 tip also p2-131a3 (visit.cancelled, batch.discarded) + p2-131a4 (disposition_reverted + staffReasonCode amendment, from amendedEvents notes).
    const want: Record<string, string[]> = {}; const cats = TIP === '7c1920f9' ? ['audit-events.p2-131a.json', 'audit-events.p2-131a3.json', 'audit-events.p2-131a4.json'] : ['audit-events.p2-131a.json'];
    for (const f of cats) { const c = rd(f); for (const e of c.events) { want[`${e.action}.before_state`] = [...e.beforeStateKeys]; want[`${e.action}.after_state`] = [...e.afterStateKeys]; }
      for (const a of c.amendedEvents ?? []) if (/staffReasonCode/.test(a.note ?? '') && want[`${a.action}.after_state`] && !want[`${a.action}.after_state`].includes('staffReasonCode')) want[`${a.action}.after_state`].push('staffReasonCode'); }
    for (const [k, w] of Object.entries(want)) { const got = [...(PIN[k] ?? ['<missing>'])].sort().join(','); if (got !== [...w].sort().join(',')) bad.push(`${k} pin [${got}] != catalog [${[...w].sort().join(',')}]`); }
    const catActions = new Set(Object.keys(want).map((k) => k.replace(/\.(before|after)_state$/, ''))); const pinActions = new Set(Object.keys(PIN).filter((k) => /\.(before|after)_state$/.test(k) && !k.startsWith('session.started')).map((k) => k.replace(/\.(before|after)_state$/, '')));
    const extra = [...pinActions].filter((a) => !catActions.has(a) && /^(dismissal|visit|batch)\./.test(a)); if (extra.length) bad.push(`pin actions not in any catalog: ${extra.join(',')}`);
    const ss = [...(PIN['session.started.after_state'] ?? [])]; if (!ss.includes('rosterRowsProvisioned')) bad.push('session.started.after_state pin lacks rosterRowsProvisioned');
    note(`K2 bad=${bad.length} ${bad.join(' ; ')}`); check('K2', `pin == Architect catalog(s) for ${TIP} (${Object.keys(want).length} action/column keys: ${[...catActions].join(', ')}; + session.started.rosterRowsProvisioned) (${bad.length})`, bad.length === 0, bad.join(' ; '));
  });

  it('D dynamic denylist: 23 keys x 4 shapes (audit) + nested (outbox), fail closed, no echo', async () => {
    if (!RA) { check('D', 'rawAudit.ts helper exists', false); return; }
    const bad: string[] = []; let n = 0;
    for (const k of RA.CORE_FORBIDDEN_AUDIT_PAYLOAD_KEYS as string[]) {
      const shapes: [string, any][] = [
        ['top', { afterState: { [k]: MARK } }],
        ['nested-array', { beforeState: { a: { b: [{ ok: 1 }, { [k]: MARK }] } } }],
        ['UPPER_SNAKE', { afterState: { wrap: { [snakeUpper(k)]: MARK } } }],
        ['json-string', { beforeState: JSON.stringify({ wrap: [{ [k]: MARK }] }) }],
      ];
      for (const [s, inp] of shapes) { n++; const r = await tryAudit(inp); if (!rejectedOk(r)) bad.push(`audit ${k}/${s}: err=${r.err?.name}:${String(r.err?.message).slice(0, 60)} delta=${r.delta}`); }
      n++; const o = await tryOutbox({ ok: true, nested: { list: [{ [k]: MARK }] } }); if (!rejectedOk(o)) bad.push(`outbox ${k}: err=${o.err?.name} delta=${o.delta}`);
    }
    note(`D cases=${n} bad=${bad.length} ${bad.slice(0, 8).join(' ; ')}`); REC.dynamicBad = bad;
    check('D', `all ${n} forbidden-key cases rejected (ForbiddenCoreAuditPayloadError, constant message, 0 rows incl. a legal row earlier in the same tx) bad=${bad.length}`, bad.length === 0, bad.slice(0, 5).join(' ; '));
    const legal = { guardian_user_id: IDS.userOakGuardianAvery, guardianUserId: IDS.userOakGuardianAvery, permissions: ['view_today'], nested: { guardianUserId: IDS.userOakGuardianAvery, permissions: [] } };
    const a0 = await count(`SELECT COUNT(*) AS c FROM audit_event`); let le: any = null; try { await RA.insertRawAuditEvent(db(), { ...base(), beforeState: legal, afterState: legal }); } catch (e) { le = e; }
    const o0 = await count(`SELECT COUNT(*) AS c FROM outbox_event`); let lo: any = null; try { await RA.insertRawOutboxEvent(db(), { eventId: randomUUID(), tenantId: IDS.tenant, schoolId: OAK, sessionId: null, aggregateId: randomUUID(), aggregateVersion: 1, eventType: 's6.legal', payload: legal }); } catch (e) { lo = e; }
    check('D', `legal guardian_user_id / guardianUserId / permissions accepted (audit +${(await count(`SELECT COUNT(*) AS c FROM audit_event`)) - a0}, outbox +${(await count(`SELECT COUNT(*) AS c FROM outbox_event`)) - o0}; errs ${le?.name ?? 'none'}/${lo?.name ?? 'none'})`, !le && !lo);
    // info only
    const near = await tryAudit({ afterState: { emailAddress: MARK, phoneNumber: MARK, contactEmail: MARK } });
    const hidden = await tryAudit({ afterState: { note2: JSON.stringify({ email: MARK }) } });
    const rawStr = await tryAudit({ beforeState: `email=${MARK}` });
    note(`D info: near-miss keys (emailAddress/phoneNumber/contactEmail) ${near.err ? 'rejected' : `ACCEPTED (+${near.delta})`}; forbidden key inside a JSON string nested in an object value ${hidden.err ? 'rejected' : `ACCEPTED (+${hidden.delta})`}; non-JSON raw string state ${rawStr.err ? 'rejected' : `accepted (+${rawStr.delta})`}`);
    REC.info = { nearMissAccepted: !near.err, nestedJsonStringAccepted: !hidden.err, rawStringAccepted: !rawStr.err };
  });

  it('A AU-1/2/3 runtime guard keeps the full 26 (refuses guardianUserId / permissions)', async () => {
    const t = (v: any) => { try { AE.assertNoForbiddenAuditPayload(v); return false; } catch { return true; } };
    check('A', `assertNoForbiddenAuditPayload refuses guardianUserId, guardian_user_id, permissions (nested too)`, t({ guardianUserId: 'x' }) && t({ a: [{ guardian_user_id: 'x' }] }) && t({ permissions: [] }));
  });

  it('L live emitter key sets vs the R-RAW-2 pin', async () => {
    if (!RA) { check('L', 'pin map exists', false); return; }
    const PIN: Record<string, readonly string[]> = RA.RAW_AUDIT_EMITTER_ALLOWED_KEYS; const flows: string[] = [];
    // guardian path: arrival -> reserve -> commit -> verify -> handoff -> return-to-class ; plus session create/start
    const { sid } = await openSession(freshDate(Date.UTC(2053, 0, 1))); const { visit, dis } = await openVisit(sid); const g = await newGuardian();
    flows.push(`arrival ${cm(await post(`/v1/visits/${visit}/guardian-arrival`, VER, { studentId: J, guardianUserId: g }))}`);
    const rs = await post(`/v1/visits/${visit}/students/${J}/reserve-release`, RCC, { sessionId: sid, edgeEpoch: 1 }); flows.push(`reserve ${cm(rs)}`);
    flows.push(`commit ${cm(await post(`/v1/release-reservations/${rs.json().reservationId}/commit-consumption`, RCC, {}))}`);
    const vv = Number((await db().get(`SELECT version FROM vehicle_visit WHERE id=?`, [visit])).version);
    const vr = await post(`/v1/visits/${visit}/driver-verifications`, VER, { driverPersonId: g, approvedMethod: 'staff_visual_id_check', expectedVersion: vv }); flows.push(`verify ${cm(vr)}`);
    flows.push(`handoff ${cm(await post(`/v1/dismissals/${dis}/handoff`, RCC, { expectedVersion: await dver(dis), visitId: visit, verificationId: String(vr.json().verificationId) }))}`);
    flows.push(`rtc ${cm(await post(`/v1/dismissals/${dis}/return-to-class`, RCC, { expectedVersion: await dver(dis), reason: 'synthetic', responsibleStaffId: IDS.userOakTeacher }))}`);
    // delegate path on the seed session: QR validate record (visit_party.qr_validate_record) + delegation reserve/commit
    await setMode('ENHANCED_SECURITY'); const f = await fixture('delegate');
    const rd = await post(`/v1/delegations/${f.del}/reserve-release`, RCC, { studentId: J, sessionId: SESS, visitId: f.visit, authorizationRevision: 1, edgeEpoch: 1 }); flows.push(`resD ${cm(rd)}`);
    flows.push(`commitD ${cm(await post(`/v1/delegations/${f.del}/commit-consumption`, RCC, { reservationId: rd.json().reservationId }))}`);
    const rows = await db().all(`SELECT action, before_state, after_state FROM audit_event`);
    const out: string[] = []; const seen: Record<string, number> = {}; const unpinnedActions = new Set<string>();
    for (const r of rows) { const a = String(r.action); seen[a] = (seen[a] ?? 0) + 1;
      for (const [col, v] of [['before_state', r.before_state], ['after_state', r.after_state]] as const) { const o = pj(v); if (!o || typeof o !== 'object' || Array.isArray(o)) continue;
        const pin = PIN[`${a}.${col}`]; if (!pin) { if (Object.keys(PIN).some((p) => p.startsWith(`${a}.`))) out.push(`${a}.${col}: object but no pin entry keys=${Object.keys(o).join(',')}`); else unpinnedActions.add(a); continue; }
        const extra = Object.keys(o).filter((k) => !pin.includes(k)); if (extra.length) out.push(`${a}.${col}: unpinned keys ${extra.join(',')}`); } }
    note(`L flows: ${flows.join(' | ')}`); note(`L actions seen ${JSON.stringify(seen)}; object-shaped actions without any pin (AU catalog writers or others): ${[...unpinnedActions].join(',')}`);
    REC.live = { flows, seen, out, unpinnedActions: [...unpinnedActions] };
    finding('R-RAW-2', `live: every object-shaped before/after of a pinned raw emitter uses only its pinned keys (violations=${out.length}); no product test compares live emitter keys to RAW_AUDIT_EMITTER_ALLOWED_KEYS`, out.length === 0, out.slice(0, 6).join(' ; '));
  });
});
