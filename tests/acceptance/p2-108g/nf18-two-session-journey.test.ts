/**
 * P2-108g item 2 (QA-owned black box). NF-18 "one release per student per school date" journey cases over REAL HTTP against
 * the QA cloud-api (127.0.0.1:${P2091_API_PORT:-4185}, AUTH_MODE=signed-synthetic) on a FRESH throwaway TCP Postgres DB
 * migrated by infra/tcp-postgres/migrate.mjs. Fail loud: /health persistence=pg; no sql.js / PGlite fallback.
 *
 * ORACLE (f5a52e12 contract + specs, NOT the implementation):
 *  - The f5a52e12 OpenAPI (identical to 44cab34b) and docs/source-package specs do NOT pin a cross-session / per-school-date
 *    refusal: commitReservation 409 ALREADY_CONSUMED is "One committed consumption per (session, student, visit)"; specs/13
 *    INV-01 is "At most one handoff commit for a student in a session"; authorizeHandoff / confirmPhysicalHandoff 409 lists
 *    have no per-date code ("or another state conflict"). The rule itself comes from the P2-108g brief / NF-18 (P2-114s,
 *    P2-114a scenario D, P2-115b). Therefore the second release on the same school date is asserted as:
 *      HTTP 409 + body valid against the contract ErrorBody + NOTHING written (visit_party, student_dismissal, audit_event,
 *      outbox_event, vehicle_visit, release_reservation, qr_presentation, delegation, delegation_claim, driver_verification,
 *      visit_student, batch, batch_visit unchanged; visit state/version via the RCC API unchanged) + the first release intact.
 *    The actual error code/message is RECORDED (results.json), together with whether the operation's contract 409 text names it;
 *    it is NOT asserted (not contract-pinned).
 *  - Pinned and asserted: Enhanced handoff with no committed consumption -> 403 AUTHORIZATION_INVALID (authorizeHandoff P2-086a),
 *    nothing written.
 * FIXTURE through the public API (sessions create/start, visits, batches lock/stage, teacher acknowledge/ready, guardian-arrival,
 * driver-verifications, invitations approve (seeded pending invitation), delegations/claims/presentations, reserve/commit, handoff,
 * confirm-physical). Documented exceptions (no product API writes them):
 *  - authorized_driver row for Riley (OpenAPI authorizeHandoff P2-097b "no API writes it (seed only)"), same as p2-091 J1/J2.
 *  - Case E (confirm-physical guard) needs a second release_authorized dismissal, which the fixed API refuses at handoff. It is
 *    produced by the PRE-FIX API (P2108G_LEGACY_API_ROOT, e.g. a 27c4e6de worktree) on the same DB; if that env is unset the
 *    case falls back to one documented UPDATE of student_dismissal (legacy row, same as Backend's P2-115b test).
 * Dates: each case uses its own school date (per-date rule) - C = today (delegate pass), others = today + k (CT).
 * Synthetic data only. Never 5432 / rideguard_cloud / demo ports.
 * Env: P2108G_OUT (evidence dir), P2108G_API_ROOT (negative control: API from another checkout, e.g. 27c4e6de),
 *      P2108G_LEGACY_API_ROOT (case E legacy writer), P2108G_CONTRACT (openapi.yaml), P2108G_KEEP_DB=1.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { openCloudDb } from '../../../services/cloud-api/src/db/client.js';
import { seedSyntheticFixture } from '../../../services/cloud-api/src/db/seed.js';
import { IDS } from '../../../services/cloud-api/src/db/ids.js';
import { startApi, API_BASE, type ApiHandle } from '../../e2e-journeys/p2-091/lib/stack.ts';
import { http, setBodiesFile, setCtx, type Res } from '../../e2e-journeys/p2-091/lib/http.ts';
import { ACT, ctDate, delegationWindow, post, get, findAll, rccDismissalRow } from '../../e2e-journeys/p2-091/lib/common.ts';
import { createMigratedDb, dropDb } from '../p2-108/make-migrated-db.ts';

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const OUT = process.env.P2108G_OUT ?? path.join(repoRoot, 'evidence/test-runs/2026-10-30-p2-108g/item2-nf18');
const API_ROOT = process.env.P2108G_API_ROOT ?? repoRoot;
const LEGACY_ROOT = process.env.P2108G_LEGACY_API_ROOT ?? '';
const CONTRACT = process.env.P2108G_CONTRACT ?? path.join(repoRoot, 'packages/contracts/openapi/openapi.yaml');
const DB_NAME = `rg_qa_p2108_g_j_${randomUUID().replace(/-/g, '').slice(0, 10)}`;
const OAK = IDS.schoolOak;
const R = IDS.studentRiley;
const TABLES = ['visit_party', 'student_dismissal', 'audit_event', 'outbox_event', 'vehicle_visit', 'release_reservation', 'qr_presentation',
  'delegation', 'delegation_claim', 'driver_verification', 'visit_student', 'batch', 'batch_visit'];
const OPS: Record<string, [string, string]> = {
  commit: ['/release-reservations/{reservationId}/commit-consumption', 'post'],
  handoff: ['/dismissals/{dismissalId}/handoff', 'post'],
  confirm: ['/dismissals/{dismissalId}/confirm-physical-handoff', 'post'],
};

let api: ApiHandle | undefined;
let obs: pg.Client;
let dbUrl = '';
const st: Record<string, any> = {};
const red = (s: string) => s.replace(/(claim|pres|synth-qr|tok)[-_][A-Za-z0-9_-]+/g, '$1_<redacted>');
const show = (r: Res) => `${r.status} ${red(String(r.text).slice(0, 400))}`;
const q = async (sql: string, args: unknown[] = []) => (await obs.query(sql, args)).rows;
const n = async (sql: string, args: unknown[] = []) => Number((await q(sql, args))[0].n);
const log: string[] = [];
const note = (s: string) => { log.push(`${new Date().toISOString()} ${s}`); };
const results: Record<string, any> = {};

let vError: any; let contract409: Record<string, string> = {};
function loadContract() {
  const yaml = require('js-yaml'); const Ajv2020 = require('ajv/dist/2020'); const addFormats = require('ajv-formats');
  const doc = yaml.load(fs.readFileSync(CONTRACT, 'utf8'));
  const conv = (node: any): any => {
    if (Array.isArray(node)) return node.map(conv);
    if (!node || typeof node !== 'object') return node;
    const o: any = {}; for (const [k, v] of Object.entries(node)) if (k !== 'nullable') o[k] = conv(v);
    return node.nullable === true ? { anyOf: [o, { type: 'null' }] } : o;
  };
  const ajv = new Ajv2020({ allErrors: true, strict: false }); addFormats(ajv);
  ajv.addSchema({ $id: 'rg', components: { schemas: conv(doc.components.schemas) } });
  vError = ajv.getSchema('rg#/components/schemas/ErrorBody');
  for (const [k, [p, m]] of Object.entries(OPS)) contract409[k] = JSON.stringify(doc.paths[p][m].responses['409'] ?? null);
}

async function snap(visitId: string, sessionId: string) {
  const o: Record<string, any> = {};
  for (const t of TABLES) o[t] = JSON.stringify(await q(`SELECT * FROM ${t} ORDER BY 1, 2`));
  o.idem = await n(`SELECT count(*)::int n FROM idempotency_record`);
  const r = await get(`/v1/visits?sessionId=${sessionId}`, ACT.rcc, OAK, 'rcc visits');
  assert.equal(r.status, 200, show(r));
  const row = findAll(r.body, (x) => (x.visitId ?? x.id) === visitId && 'version' in x)[0];
  o.apiVisit = row ? JSON.stringify({ state: row.state, version: row.version }) : 'absent';
  return o;
}
const changed = (a: Record<string, any>, b: Record<string, any>) => TABLES.filter((t) => a[t] !== b[t]);

/** Refusal oracle: 409 + ErrorBody + nothing written + visit unchanged. Records code/message and contract coverage first. */
async function expectRefused(tag: string, op: keyof typeof OPS, call: () => Promise<Res>, visitId: string, sessionId: string) {
  const s0 = await snap(visitId, sessionId);
  const r = await call();
  const s1 = await snap(visitId, sessionId);
  const code = r.body?.code ?? null;
  const rec = { op, status: r.status, code, message: r.body?.message ?? null, bodyKeys: r.body && typeof r.body === 'object' ? Object.keys(r.body).sort() : null,
    tablesChanged: changed(s0, s1), idemDelta: s1.idem - s0.idem, apiVisit: [s0.apiVisit, s1.apiVisit],
    codeNamedInContract409ForOp: code ? contract409[op].includes(String(code)) : false, contractPinsPerDateRefusal: false };
  results[tag] = rec; note(`${tag} ${JSON.stringify(rec)}`);
  const j = JSON.stringify(rec);
  assert.equal(r.status, 409, `${tag}: second same-date release must be refused with 409: ${show(r)}`);
  assert.ok(vError(r.body), `${tag}: body violates ErrorBody: ${JSON.stringify(vError.errors)}`);
  assert.deepEqual(changed(s0, s1), [], `${tag}: rows written on refusal: ${j}`);
  assert.equal(s1.apiVisit, s0.apiVisit, `${tag}: visit state/version changed`);
  return r;
}
/** Pinned: Enhanced handoff without a committed consumption -> 403 AUTHORIZATION_INVALID, nothing written. */
async function expectNoCommitHandoff(tag: string, x: Stage, sessionId: string) {
  const s0 = await snap(x.visitId, sessionId);
  const r = await handoffCall(sessionId, x, { visitId: x.visitId, ...(x.verificationId ? { verificationId: x.verificationId } : {}) });
  const s1 = await snap(x.visitId, sessionId);
  results[tag] = { status: r.status, code: r.body?.code ?? null, tablesChanged: changed(s0, s1), idemDelta: s1.idem - s0.idem };
  note(`${tag} ${JSON.stringify(results[tag])}`);
  assert.equal(r.status, 403, `${tag}: ${show(r)}`); assert.equal(r.body?.code, 'AUTHORIZATION_INVALID', show(r));
  assert.deepEqual(changed(s0, s1), [], `${tag}: rows written`);
}

interface Stage { visitId: string; dismissalId: string; verificationId?: string; reservationId?: string; releaseCommitId?: string }
async function newSession(schoolDate: string, mode: 'STANDARD' | 'ENHANCED_SECURITY', label: string) {
  const c = await post('/v1/sessions', ACT.admin, { schoolId: OAK, schoolDate, mode, policyRevision: st.policyRevision }, { label: `create session ${label}` });
  assert.equal(c.status, 201, show(c));
  const id = c.body.sessionId ?? c.body.id; assert.ok(id, show(c));
  const s = await post(`/v1/sessions/${id}/start`, ACT.admin, { expectedVersion: Number(c.body.version ?? 1) }, { label: `start session ${label}` });
  assert.equal(s.status, 200, show(s));
  const lanes = (await q(`SELECT id FROM lane WHERE session_id=$1`, [id])).map((r) => r.id);
  assert.equal(lanes.length, 1);
  return { id: id as string, lane: lanes[0] as string };
}
/** Public RCC/Teacher APIs up to ready_for_pickup (stageToReady with an explicit lane and no vehicle). */
async function stage(sessionId: string, lane: string, label: string): Promise<Stage> {
  const v = await post('/v1/visits', ACT.rcc, { sessionId, laneId: lane, studentIds: [R], queueImmediately: true }, { label: `create visit ${label}` });
  assert.equal(v.status, 201, `${label} ${show(v)}`);
  const visitId = v.body.visitId ?? v.body.visit?.visitId; assert.ok(visitId);
  const b = await post('/v1/batches', ACT.rcc, { sessionId, laneId: lane, visitIds: [visitId] }, { label: `batch ${label}` });
  assert.ok(b.status === 201 || b.status === 200, show(b));
  const batchId = b.body.batchId ?? b.body.batch?.batchId;
  const l = await post(`/v1/batches/${batchId}/lock`, ACT.rcc, { expectedVersion: Number(b.body.version ?? b.body.batch?.version ?? 1), physicalOrderConfirmed: true }, { label: `lock ${label}` });
  assert.equal(l.status, 200, show(l));
  const s = await post(`/v1/batches/${batchId}/stage`, ACT.rcc, { expectedVersion: Number(l.body.version ?? l.body.batch?.version), studentIds: [R] }, { label: `stage ${label}` });
  assert.equal(s.status, 200, show(s));
  const list = await get(`/v1/dismissals?sessionId=${sessionId}`, ACT.rcc);
  const d = findAll(list.body, (o) => o.studentId === R && typeof o.state === 'string' && (o.visitId === visitId || o.visitId == null))[0];
  assert.ok(d, `${label} dismissal`);
  const dismissalId = d.dismissalId ?? d.id;
  const a = await post(`/v1/dismissals/${dismissalId}/acknowledge-staging`, ACT.teacher, { expectedVersion: Number(d.version) }, { label: `ack ${label}` });
  assert.equal(a.status, 200, show(a));
  const d2 = await rccDismissalRow(sessionId, dismissalId);
  const rd = await post(`/v1/dismissals/${dismissalId}/ready`, ACT.teacher, { expectedVersion: Number(d2.version) }, { label: `ready ${label}` });
  assert.equal(rd.status, 200, show(rd));
  assert.equal((await rccDismissalRow(sessionId, dismissalId)).state, 'ready_for_pickup');
  return { visitId, dismissalId };
}
async function verify(x: Stage, sessionId: string, authorizationRevision = 1) {
  const rows = await get(`/v1/visits?sessionId=${sessionId}`, ACT.rcc);
  const v = findAll(rows.body, (o) => (o.visitId ?? o.id) === x.visitId && 'version' in o)[0];
  const r = await post(`/v1/visits/${x.visitId}/driver-verifications`, ACT.verifier,
    { expectedVersion: Number(v.version), driverPersonId: 'p2108g-synthetic-driver', approvedMethod: 'staff_visual_id_check', authorizationRevision }, { label: 'driver verification' });
  assert.equal(r.status, 201, show(r));
  x.verificationId = r.body.verificationId ?? r.body.id;
}
async function handoffCall(sessionId: string, x: Stage, body: Record<string, unknown>) {
  const d = await rccDismissalRow(sessionId, x.dismissalId);
  return post(`/v1/dismissals/${x.dismissalId}/handoff`, ACT.pickup, { expectedVersion: Number(d.version), ...body }, { label: 'handoff' });
}
async function confirmCall(sessionId: string, x: Stage, releaseCommitId: string | undefined) {
  const d = await rccDismissalRow(sessionId, x.dismissalId);
  return post(`/v1/dismissals/${x.dismissalId}/confirm-physical-handoff`, ACT.pickup, { expectedVersion: Number(d.version), ...(releaseCommitId ? { releaseCommitId } : {}) }, { label: 'confirm physical' });
}
const arrive = (x: Stage, guardian: string) => post(`/v1/visits/${x.visitId}/guardian-arrival`, ACT.pickup, { studentId: R, guardianUserId: guardian }, { label: 'guardian arrival' });
const reserve = (x: Stage, sessionId: string) => post(`/v1/visits/${x.visitId}/students/${R}/reserve-release`, ACT.pickup, { sessionId, edgeEpoch: 1 }, { label: 'reserve' });
const commit = (x: Stage) => post(`/v1/release-reservations/${x.reservationId}/commit-consumption`, ACT.pickup, {}, { label: 'commit' });

/** Enhanced guardian release, full (arrival -> verify -> reserve -> commit -> handoff -> confirm). */
async function guardianFull(sessionId: string, lane: string, guardian: string, label: string): Promise<Stage> {
  const x = await stage(sessionId, lane, label);
  const a = await arrive(x, guardian); assert.equal(a.status, 200, show(a));
  await verify(x, sessionId);
  const rs = await reserve(x, sessionId); assert.equal(rs.status, 200, show(rs)); x.reservationId = rs.body.reservationId;
  const cm = await commit(x); assert.equal(cm.status, 200, show(cm)); x.releaseCommitId = cm.body.releaseCommitId;
  const h = await handoffCall(sessionId, x, { visitId: x.visitId, verificationId: x.verificationId }); assert.equal(h.status, 200, show(h));
  const p = await confirmCall(sessionId, x, x.releaseCommitId); assert.equal(p.status, 200, show(p));
  assert.equal((await rccDismissalRow(sessionId, x.dismissalId)).state, 'handed_over');
  return x;
}
/** Exact DB image of the first release (dismissal + reservation) for the "first release intact" check. */
async function firstImage(x: Stage) {
  return JSON.stringify({ d: await q(`SELECT id, state, version, visit_id, release_commit_id FROM student_dismissal WHERE id=$1`, [x.dismissalId]),
    r: x.reservationId ? await q(`SELECT id, release_commit_id FROM release_reservation WHERE id=$1`, [x.reservationId]) : null,
    party: await q(`SELECT * FROM visit_party WHERE visit_id=$1 ORDER BY 1`, [x.visitId]) });
}
async function releasedOn(date: string) {
  return { handedOver: await n(`SELECT count(*)::int n FROM student_dismissal d JOIN dismissal_session s ON s.id=d.session_id WHERE d.student_id=$1 AND s.school_date=$2 AND d.state='handed_over'`, [R, date]),
    authorizedOrHanded: await n(`SELECT count(*)::int n FROM student_dismissal d JOIN dismissal_session s ON s.id=d.session_id WHERE d.student_id=$1 AND s.school_date=$2 AND d.state IN ('release_authorized','handed_over')`, [R, date]),
    committed: await n(`SELECT count(*)::int n FROM release_reservation r JOIN dismissal_session s ON s.id=r.session_id WHERE r.student_id=$1 AND s.school_date=$2 AND r.release_commit_id IS NOT NULL`, [R, date]) };
}
/** Second Enhanced guardian attempt on another same-date session: arrival/verify/reserve recorded; commit must be refused. */
async function guardianSecond(tag: string, S2: { id: string; lane: string }, guardian: string, first: Stage, date: string) {
  const img = await firstImage(first);
  const y = await stage(S2.id, S2.lane, `${tag} S2`);
  const a = await arrive(y, guardian);
  await verify(y, S2.id);
  const rs = await reserve(y, S2.id);
  results[`${tag}-pre`] = { arrival: a.status, reserve: rs.status, reserveCode: rs.body?.code ?? null, partyType: rs.body?.partyType ?? null };
  note(`${tag}-pre ${JSON.stringify(results[`${tag}-pre`])}`);
  assert.equal(a.status, 200, `${tag} arrival ${show(a)}`);
  if (rs.status !== 200) { // refused before commit: still must be a no-write 409 (recorded); nothing further reachable
    assert.equal(rs.status, 409, `${tag} reserve ${show(rs)}`);
  } else {
    y.reservationId = rs.body.reservationId;
    await expectRefused(`${tag}-commit`, 'commit', () => commit(y), y.visitId, S2.id);
    await expectNoCommitHandoff(`${tag}-handoff-after-refused-commit`, y, S2.id);
  }
  assert.equal(await firstImage(first), img, `${tag}: first release changed`);
  const rel = await releasedOn(date); results[`${tag}-released`] = rel;
  assert.deepEqual(rel, { handedOver: 1, authorizedOrHanded: 1, committed: 1 }, `${tag}: exactly one release on ${date}`);
}

before(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  loadContract();
  setBodiesFile(path.join(OUT, 'http-bodies.jsonl'));
  const { url, migrateOutput } = await createMigratedDb(DB_NAME);
  dbUrl = url;
  fs.writeFileSync(path.join(OUT, 'migrate.txt'), migrateOutput.replace(/(postgres(?:ql)?:\/\/[^:/@]+:)[^@]*@/gi, '$1***@'));
  const seedDb = await openCloudDb({ driver: 'pg', databaseUrl: url, seed: seedSyntheticFixture } as never);
  assert.equal(seedDb.driver, 'pg', 'seed store must be pg (no fallback)');
  await seedDb.close();
  api = await startApi({ repoRoot: API_ROOT, databaseUrl: url, logFile: path.join(OUT, 'api.txt') });
  obs = new pg.Client({ connectionString: url });
  await obs.connect();
  const who = (await obs.query(`SELECT current_database() d, inet_server_port() p, version() v`)).rows[0];
  fs.writeFileSync(path.join(OUT, 'stack.json'), JSON.stringify({ apiBase: API_BASE, apiRoot: API_ROOT, legacyApiRoot: LEGACY_ROOT || null, health: api.health, db: who.d, port: who.p, version: who.v, contract: CONTRACT, at: new Date().toISOString() }, null, 2) + '\n');
  assert.equal(api.health.persistence, 'pg');
  assert.equal(who.d, DB_NAME);
  assert.ok(Number(who.p) !== 5432);
});

after(async () => {
  fs.writeFileSync(path.join(OUT, 'observations.txt'), log.join('\n') + '\n');
  fs.writeFileSync(path.join(OUT, 'results.json'), red(JSON.stringify(results, null, 2)) + '\n');
  await obs?.end().catch(() => {});
  await api?.stop();
  if (process.env.P2108G_KEEP_DB !== '1') await dropDb(DB_NAME);
});

describe('P2-108g item 2: NF-18 one release per student per school date (real HTTP, TCP pg; 409 + no writes oracle)', { concurrency: 1 }, () => {
  it('G0 setup: seeded session (today, Enhanced); fixture: active authorized_driver for Riley; Casey becomes a second guardian of Riley: school approves the seeded pending Casey->Riley invitation (API)', async () => {
    setCtx('P2108G', 'G0');
    const ss = await get('/v1/sessions', ACT.admin, OAK, 'list sessions'); assert.equal(ss.status, 200, show(ss));
    const seeded = findAll(ss.body, (o) => (o.sessionId ?? o.id) === IDS.sessionOakEnhanced && 'schoolDate' in o)[0];
    st.today = seeded.schoolDate; st.policyRevision = Number(seeded.policyRevision ?? 1);
    assert.equal(st.today, ctDate(), 'seeded session is today (CT)');
    if ((await n(`SELECT count(*)::int n FROM authorized_driver WHERE student_id=$1 AND school_id=$2 AND status='active'`, [R, OAK])) === 0) {
      await obs.query(`INSERT INTO authorized_driver (id, tenant_id, school_id, person_ref, student_id, status, version) VALUES ($1, $2, $3, 'p2108g-authorized-driver', $4, 'active', 1)`, [randomUUID(), IDS.tenant, OAK, R]);
      note('G0 fixture: INSERT authorized_driver (Riley, active) - no product API writes it (P2-097b)');
    }
    // The seed already holds an OPEN Casey->Riley invitation (pending_school_approval; a new create -> 409 INVITATION_OPEN),
    // so the school approves that one through the API (approveInvitation) instead of creating another.
    const pend = await get('/v1/invitations', ACT.admin, OAK, 'list invitations'); assert.equal(pend.status, 200, show(pend));
    const inv = findAll(pend.body, (o) => o.invitationId === IDS.inviteCaseyRileyPending && 'version' in o)[0];
    assert.ok(inv, `seeded Casey->Riley invitation listed: ${show(pend)}`); note(`G0 seeded invitation state=${inv.state} v${inv.version}`);
    const ap = await http('POST', `/v1/invitations/${inv.invitationId}/approve`, { actor: ACT.admin, school: OAK, body: { expectedVersion: Number(inv.version) }, label: 'approveInvitation Casey->Riley (seeded, pending_school_approval)' });
    assert.equal(ap.status, 200, show(ap)); assert.equal(ap.body.state, 'active');
    assert.equal(await n(`SELECT count(*)::int n FROM guardian_student_relationship WHERE guardian_user_id=$1 AND student_id=$2 AND restriction_ref IS NULL`, [ACT.casey, R]), 1);
    note(`G0 today=${st.today} policyRevision=${st.policyRevision}`);
  });

  it('G1 control (single session, today+4): Avery full Enhanced release in ONE session -> handed_over; exactly one release that date', async () => {
    setCtx('P2108G', 'G1');
    const d = ctDate(4); const S = await newSession(d, 'ENHANCED_SECURITY', 'G1');
    const x = await guardianFull(S.id, S.lane, ACT.avery, 'G1');
    results.G1 = { date: d, released: await releasedOn(d) };
    assert.deepEqual(results.G1.released, { handedOver: 1, authorizedOrHanded: 1, committed: 1 });
    // same-session second commit (new key) keeps its pinned code (commitReservation 409 ALREADY_CONSUMED, per session/student/visit)
    const again = await commit(x); results['G1-same-session-recommit'] = { status: again.status, code: again.body?.code };
    assert.equal(again.status, 409, show(again)); assert.equal(again.body?.code, 'ALREADY_CONSUMED');
  });

  it('A (today+1) guardian Avery releases in S1 (full), then Avery again in S2 (same date): S2 commit 409, nothing written; S2 handoff 403 AUTHORIZATION_INVALID; first release intact', async () => {
    setCtx('P2108G', 'A');
    const d = ctDate(1); const S1 = await newSession(d, 'ENHANCED_SECURITY', 'A-S1'); const S2 = await newSession(d, 'ENHANCED_SECURITY', 'A-S2');
    const x = await guardianFull(S1.id, S1.lane, ACT.avery, 'A-S1');
    await guardianSecond('A', S2, ACT.avery, x, d);
  });

  it('B (today+2) two different guardians: Avery releases in S1 (full), Casey in S2: S2 commit 409, nothing written; first release intact', async () => {
    setCtx('P2108G', 'B');
    const d = ctDate(2); const S1 = await newSession(d, 'ENHANCED_SECURITY', 'B-S1'); const S2 = await newSession(d, 'ENHANCED_SECURITY', 'B-S2');
    const x = await guardianFull(S1.id, S1.lane, ACT.avery, 'B-S1');
    await guardianSecond('B', S2, ACT.casey, x, d);
  });

  it('C (today) delegate releases first in the seeded session S1 (QR validate -> reserve -> commit -> handoff -> confirm), then guardian Avery in S2: S2 commit 409, nothing written; grant consumed once; first release intact', async () => {
    setCtx('P2108G', 'C');
    const d = st.today; const S1 = { id: IDS.sessionOakEnhanced as string, lane: '' };
    S1.lane = (await q(`SELECT id FROM lane WHERE session_id=$1 ORDER BY 1 LIMIT 1`, [S1.id]))[0].id;
    const w = delegationWindow();
    const create = await post('/v1/delegations', ACT.avery, { studentId: R, delegateName: 'P2-108g Synthetic Delegate', delegateContact: 'p2108g-delegate@example.invalid', ...w, consentAcknowledged: true }, { label: 'create delegation' });
    assert.equal(create.status, 201, show(create));
    const ct = create.body.claimToken;
    assert.equal((await http('POST', `/v1/claims/${ct}/approve-access`, { body: {}, label: 'approve-access' })).status, 200);
    const pr = await http('POST', `/v1/claims/${ct}/presentations`, { body: {}, label: 'presentation' }); assert.equal(pr.status, 200, show(pr));
    const token = pr.body?.presentation?.opaqueToken ?? pr.body?.opaqueToken; assert.ok(token);
    const x = await stage(S1.id, S1.lane, 'C-S1');
    const v = await post('/v1/qr-presentations/validate', ACT.verifier, { opaqueToken: token, visitId: x.visitId }, { label: 'QR validate' });
    assert.equal(v.status, 200, show(v)); assert.equal(v.body.valid, true, show(v));
    const rs = await reserve(x, S1.id); assert.equal(rs.status, 200, show(rs)); assert.equal(rs.body.partyType, 'delegate'); x.reservationId = rs.body.reservationId;
    const cm = await commit(x); assert.equal(cm.status, 200, show(cm)); assert.equal(cm.body.delegationState, 'consumed'); x.releaseCommitId = cm.body.releaseCommitId;
    await verify(x, S1.id, Number(v.body.authorizationRevision ?? 1));
    const h = await handoffCall(S1.id, x, { visitId: x.visitId, verificationId: x.verificationId, delegationId: create.body.delegationId }); assert.equal(h.status, 200, show(h));
    const p = await confirmCall(S1.id, x, x.releaseCommitId); assert.equal(p.status, 200, show(p));
    const S2 = await newSession(d, 'ENHANCED_SECURITY', 'C-S2');
    await guardianSecond('C', S2, ACT.avery, x, d);
    const g = (await q(`SELECT state, version FROM delegation WHERE id=$1`, [create.body.delegationId]))[0];
    results['C-grant'] = g; assert.equal(g.state, 'consumed');
  });

  it('D (today+3) STANDARD pickup in both sessions: S1 handoff + confirm (handed_over); S2 handoff 409, nothing written; S2 confirm also refused, nothing written; first release intact', async () => {
    setCtx('P2108G', 'D');
    const d = ctDate(3); const S1 = await newSession(d, 'STANDARD', 'D-S1'); const S2 = await newSession(d, 'STANDARD', 'D-S2');
    const x = await stage(S1.id, S1.lane, 'D-S1');
    const h = await handoffCall(S1.id, x, { visitId: x.visitId }); assert.equal(h.status, 200, show(h));
    x.releaseCommitId = (h.body.dismissal ?? h.body).releaseCommitId;
    const p = await confirmCall(S1.id, x, x.releaseCommitId); assert.equal(p.status, 200, show(p));
    const img = await firstImage(x);
    const y = await stage(S2.id, S2.lane, 'D-S2');
    await expectRefused('D-handoff', 'handoff', () => handoffCall(S2.id, y, { visitId: y.visitId }), y.visitId, S2.id);
    // confirm on the still ready_for_pickup S2 dismissal: recorded; must not write (status is whatever the state machine says)
    const s0 = await snap(y.visitId, S2.id); const c2 = await confirmCall(S2.id, y, undefined); const s1 = await snap(y.visitId, S2.id);
    results['D-confirm-unauthorized'] = { status: c2.status, code: c2.body?.code ?? null, tablesChanged: changed(s0, s1) };
    assert.ok(c2.status >= 400 && c2.status < 500, show(c2)); assert.deepEqual(changed(s0, s1), []);
    assert.equal(await firstImage(x), img, 'D: first release changed');
    results['D-released'] = await releasedOn(d);
    assert.deepEqual(results['D-released'], { handedOver: 1, authorizedOrHanded: 1, committed: 0 });
  });

  it('E (today+5) confirm-physical guard: STANDARD S1 release_authorized; S2 handoff 409 (S1 only authorized); legacy second release_authorized in S2 (pre-fix API or documented fixture); S1 confirm 200; S2 confirm 409, nothing written', async () => {
    setCtx('P2108G', 'E');
    const d = ctDate(5); const S1 = await newSession(d, 'STANDARD', 'E-S1'); const S2 = await newSession(d, 'STANDARD', 'E-S2');
    const x = await stage(S1.id, S1.lane, 'E-S1'); const y = await stage(S2.id, S2.lane, 'E-S2');
    const h1 = await handoffCall(S1.id, x, { visitId: x.visitId }); assert.equal(h1.status, 200, show(h1)); x.releaseCommitId = (h1.body.dismissal ?? h1.body).releaseCommitId;
    await expectRefused('E-handoff-while-S1-authorized', 'handoff', () => handoffCall(S2.id, y, { visitId: y.visitId }), y.visitId, S2.id);
    if (LEGACY_ROOT && API_ROOT === repoRoot) {
      await api!.stop();
      const legacy = await startApi({ repoRoot: LEGACY_ROOT, databaseUrl: dbUrl, logFile: path.join(OUT, 'api-legacy.txt') });
      try { const h2 = await handoffCall(S2.id, y, { visitId: y.visitId }); results['E-legacy-handoff'] = { via: 'pre-fix API', root: LEGACY_ROOT, status: h2.status }; assert.equal(h2.status, 200, show(h2)); y.releaseCommitId = (h2.body.dismissal ?? h2.body).releaseCommitId; }
      finally { await legacy.stop(); api = await startApi({ repoRoot: API_ROOT, databaseUrl: dbUrl, logFile: path.join(OUT, 'api-after-legacy.txt') }); }
      assert.equal(api.health.persistence, 'pg');
    } else {
      y.releaseCommitId = randomUUID();
      await obs.query(`UPDATE student_dismissal SET state='release_authorized', version=version+1, release_commit_id=$1 WHERE id=$2`, [y.releaseCommitId, y.dismissalId]);
      results['E-legacy-handoff'] = { via: 'documented fixture UPDATE (no legacy API root)' };
    }
    note(`E legacy ${JSON.stringify(results['E-legacy-handoff'])}`);
    assert.equal((await rccDismissalRow(S2.id, y.dismissalId)).state, 'release_authorized');
    const p1 = await confirmCall(S1.id, x, x.releaseCommitId); assert.equal(p1.status, 200, show(p1));
    const img = await firstImage(x);
    await expectRefused('E-confirm', 'confirm', () => confirmCall(S2.id, y, y.releaseCommitId), y.visitId, S2.id);
    assert.equal(await firstImage(x), img);
    results['E-released'] = await releasedOn(d);
    assert.equal(results['E-released'].handedOver, 1, 'E: exactly one handed_over on the date');
  });

  it('G2 control (today+6, two sessions, different students): Riley released in S1 does not block Jordan in S2 - Standard handoff+confirm for Jordan in S2 -> 200', async () => {
    setCtx('P2108G', 'G2');
    const d = ctDate(6); const S1 = await newSession(d, 'STANDARD', 'G2-S1'); const S2 = await newSession(d, 'STANDARD', 'G2-S2');
    const x = await stage(S1.id, S1.lane, 'G2-S1');
    assert.equal((await handoffCall(S1.id, x, { visitId: x.visitId })).status, 200);
    const v = await post('/v1/visits', ACT.rcc, { sessionId: S2.id, laneId: S2.lane, studentIds: [IDS.studentJordan], queueImmediately: true }, { label: 'G2 Jordan visit' });
    assert.equal(v.status, 201, show(v));
    const b = await post('/v1/batches', ACT.rcc, { sessionId: S2.id, laneId: S2.lane, visitIds: [v.body.visitId] }, { label: 'G2 batch' });
    const l = await post(`/v1/batches/${b.body.batchId}/lock`, ACT.rcc, { expectedVersion: Number(b.body.version ?? 1), physicalOrderConfirmed: true });
    const s = await post(`/v1/batches/${b.body.batchId}/stage`, ACT.rcc, { expectedVersion: Number(l.body.version), studentIds: [IDS.studentJordan] }); assert.equal(s.status, 200, show(s));
    const list = await get(`/v1/dismissals?sessionId=${S2.id}`, ACT.rcc);
    const dj = findAll(list.body, (o) => o.studentId === IDS.studentJordan && typeof o.state === 'string')[0];
    const jx: Stage = { visitId: v.body.visitId, dismissalId: dj.dismissalId ?? dj.id };
    assert.equal((await post(`/v1/dismissals/${jx.dismissalId}/acknowledge-staging`, ACT.teacher, { expectedVersion: Number(dj.version) })).status, 200);
    const d2 = await rccDismissalRow(S2.id, jx.dismissalId);
    assert.equal((await post(`/v1/dismissals/${jx.dismissalId}/ready`, ACT.teacher, { expectedVersion: Number(d2.version) })).status, 200);
    const h = await handoffCall(S2.id, jx, { visitId: jx.visitId }); results['G2-jordan-handoff'] = h.status; assert.equal(h.status, 200, show(h));
    const p = await confirmCall(S2.id, jx, (h.body.dismissal ?? h.body).releaseCommitId); results['G2-jordan-confirm'] = p.status; assert.equal(p.status, 200, show(p));
  });
});
