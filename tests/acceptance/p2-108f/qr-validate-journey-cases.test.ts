/**
 * P2-108f item 2 / item 10 (QA-owned black box). Journey-level QR validate cases over REAL HTTP against the QA cloud-api
 * (127.0.0.1:${P2091_API_PORT:-4185}, AUTH_MODE=signed-synthetic) on a FRESH throwaway TCP Postgres DB migrated by
 * infra/tcp-postgres/migrate.mjs. Fail loud: /health persistence=pg; no sql.js / PGlite fallback.
 *
 * ORACLE = the contract + specs, not the implementation:
 *  - packages/contracts/openapi/openapi.yaml validateQrPresentation (P2-097q/P2-097r) + ValidateQrResult / ValidateQrRequest /
 *    ErrorBody schemas. Path from P2108F_CONTRACT (default: this checkout's contract). Item 10 runs with the 44cab34b contract.
 *    * WRONG_SCOPE causes (c)-(g): student not on visit, dismissal bound to another visit, visit disassociated,
 *      delegation.school_date != session.school_date -> 200 valid:false WRONG_SCOPE, one neutral body
 *      (message "Visit not found in school scope", ids null, consumed false); nothing written (no visit_party, no audit,
 *      no outbox, pass not consumed); the Idempotency-Key record IS stored for every 200.
 *    * Check order step 7: a consumed grant on a visit that passes binding -> ALREADY_CONSUMED, consumed:true.
 *    * 422 VALIDATION "visitId must be a uuid" for a visitId that is not a canonical lower-case UUID (44cab34b: upper/mixed
 *      case included); before any DB read; input not echoed; nothing written; NO idempotency record stored.
 *  - specs/18 §validate: matching school/session window; validation does not consume; WRONG_SCOPE / ALREADY_CONSUMED.
 *  - specs/05 step 5: backend verifies school/session/window ... scanning alone does not consume.
 * FIXTURE: through the public API (POST /v1/sessions + /start, POST /v1/visits, POST /v1/visits/:id/resolve unknown:true,
 * delegation -> claim approve-access -> presentation, reserve-release -> commit-consumption). QA observer fixture writes (P2-126b): same-session alternate visits and scoped dismissal binding; historical exception:
 * case c1 (student on visit X in visit_student while the student's dismissal is bound to visit Y in the same session) is not
 * reachable through the API (POST /v1/visits refuses a second visit for a student: 409 DISMISSAL_EXISTS, INV-01), so the
 * fixture adds one visit_student row with the observer client. All other DB access is read-only.
 * Synthetic data only. Never 5432 / rideguard_cloud / demo ports.
 * Env: P2108F_OUT (evidence dir), P2108F_API_ROOT (negative control: API from another checkout, e.g. 424f39e),
 *      P2108F_CONTRACT (openapi.yaml path), P2108F_KEEP_DB=1.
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
import { ACT, LANE, delegationWindow, post, get, findAll } from '../../e2e-journeys/p2-091/lib/common.ts';
import { createMigratedDb, dropDb } from '../p2-108/make-migrated-db.ts';

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const OUT = process.env.P2108F_OUT ?? path.join(repoRoot, 'evidence/test-runs/2026-10-30-p2-108f/item2-journey-cases');
const API_ROOT = process.env.P2108F_API_ROOT ?? repoRoot;
const CONTRACT = process.env.P2108F_CONTRACT ?? path.join(repoRoot, 'packages/contracts/openapi/openapi.yaml');
const DB_NAME = `rg_qa_p2108_f_j_${randomUUID().replace(/-/g, '').slice(0, 10)}`;
const OAK = IDS.schoolOak;
const S = IDS.sessionOakEnhanced;
const A = IDS.studentRiley;
const NEUTRAL = 'Visit not found in school scope';
const UUID_ANY = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const TABLES = ['visit_party', 'audit_event', 'outbox_event', 'delegation', 'qr_presentation', 'release_reservation',
  'student_dismissal', 'visit_disassociation', 'vehicle_visit', 'visit_student'];

let api: ApiHandle | undefined;
let obs: pg.Client;
const st: Record<string, any> = {};
const red = (s: string) => s.replace(/(claim|pres|synth-qr)[-_][A-Za-z0-9_-]+/g, '$1_<redacted>');
const show = (r: Res) => `${r.status} ${red(String(r.text).slice(0, 400))}`;
const q = async (sql: string, args: unknown[] = []) => (await obs.query(sql, args)).rows;
const n = async (sql: string, args: unknown[] = []) => Number((await q(sql, args))[0].n);
const log: string[] = [];
const note = (s: string) => { log.push(`${new Date().toISOString()} ${s}`); };
const results: Record<string, unknown> = {};

// ---- contract validators (ajv 2020 + formats; OpenAPI nullable -> null union, same as packages/contracts/scripts/validate-schemas.mjs)
let vResult: any; let vError: any; let vRequest: any; let contractInfo: any;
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
  vResult = ajv.getSchema('rg#/components/schemas/ValidateQrResult');
  vError = ajv.getSchema('rg#/components/schemas/ErrorBody');
  vRequest = ajv.getSchema('rg#/components/schemas/ValidateQrRequest');
  const op = doc.paths['/qr-presentations/validate'].post;
  const ex422 = op.responses['422'].content['application/json'].examples ?? {};
  contractInfo = {
    path: CONTRACT,
    visitIdSchema: doc.components.schemas.ValidateQrRequest.properties.visitId,
    examples422: Object.fromEntries(Object.entries(ex422).map(([k, v]: any) => [k, v.value])),
    upperCaseIs422: Boolean(ex422.visitIdUpperCase) || /pattern/.test(JSON.stringify(doc.components.schemas.ValidateQrRequest.properties.visitId)),
  };
}
const schemaErr = (v: any) => JSON.stringify(v.errors ?? []).slice(0, 600);

/** Whole-table fingerprints + idempotency count + visit state via the RCC API. */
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
const changedTables = (a: Record<string, any>, b: Record<string, any>) => TABLES.filter((t) => a[t] !== b[t]);
const validate = (opaqueToken: string, visitId: string, label: string, idem?: string) =>
  post('/v1/qr-presentations/validate', ACT.verifier, { opaqueToken, visitId }, { label, idem });

/** Contracted WRONG_SCOPE: 200, neutral body, schema-valid, no ids, nothing written (idempotency +1 only), same-key replay identical. */
async function expectWrongScope(tag: string, token: string, visitId: string, sessionId: string) {
  const key = randomUUID();
  const s0 = await snap(visitId, sessionId);
  const r = await validate(token, visitId, `${tag} validate`, key);
  const s1 = await snap(visitId, sessionId);
  const r2 = await validate(token, visitId, `${tag} same-key replay`, key);
  const s2 = await snap(visitId, sessionId);
  const ch = changedTables(s0, s1);
  results[tag] = { status: r.status, body: r.body, tablesChanged: ch, apiVisitBefore: s0.apiVisit, apiVisitAfter: s1.apiVisit,
    idemDelta: s1.idem - s0.idem, replayStatus: r2.status, replaySame: JSON.stringify(r2.body) === JSON.stringify(r.body), replayTablesChanged: changedTables(s1, s2) };
  note(`${tag} ${JSON.stringify(results[tag])}`);
  const j = JSON.stringify(results[tag]);
  assert.equal(r.status, 200, `${tag}: ${show(r)}`);
  assert.equal(r.body?.valid, false, `${tag}: must be refused: ${j}`);
  assert.equal(r.body?.reasonCode, 'WRONG_SCOPE', `${tag}: ${j}`);
  assert.equal(r.body?.message, NEUTRAL, `${tag}: neutral message: ${j}`);
  assert.equal(r.body?.consumed, false, j);
  for (const k of ['delegationId', 'studentId', 'state', 'authorizationRevision']) assert.equal(r.body?.[k], null, `${tag}: ${k} must be null`);
  assert.ok(!UUID_ANY.test(r.text), `${tag}: identifier echoed`);
  assert.ok(vResult(r.body), `${tag}: body violates ValidateQrResult: ${schemaErr(vResult)}`);
  assert.deepEqual(ch, [], `${tag}: rows written on a refusal: ${j}`);
  assert.equal(s1.apiVisit, s0.apiVisit, `${tag}: visit state/version changed`);
  assert.equal(s1.idem - s0.idem, 1, `${tag}: a 200 stores exactly one idempotency record`);
  assert.equal(r2.status, 200); assert.deepEqual(r2.body, r.body, `${tag}: same-key replay differs`);
  assert.deepEqual(changedTables(s1, s2), [], `${tag}: replay wrote`); assert.equal(s2.idem, s1.idem);
}

/** Contracted 422 VALIDATION for a non-canonical visitId: ErrorBody, fixed message, no echo, nothing written, NO idempotency record. */
async function expect422(tag: string, token: string, badVisitId: string, canonical: string, sessionId: string) {
  assert.equal(vRequest(  { opaqueToken: 'x', visitId: badVisitId }), !contractInfo.upperCaseIs422,
    `${tag}: oracle sanity: contract request schema ${contractInfo.upperCaseIs422 ? 'must reject' : 'accepts'} ${badVisitId}`);
  const key = randomUUID();
  const s0 = await snap(canonical, sessionId);
  const r = await validate(token, badVisitId, `${tag} validate`, key);
  const s1 = await snap(canonical, sessionId);
  // Same Idempotency-Key, different (canonical) body: contract says 409 IDEMPOTENCY_KEY_REUSE if a record was stored.
  const follow = await validate(token, canonical, `${tag} same key, canonical visitId`, key);
  results[tag] = { sent: badVisitId, status: r.status, body: r.body, tablesChanged: changedTables(s0, s1), idemDelta: s1.idem - s0.idem,
    apiVisitBefore: s0.apiVisit, apiVisitAfter: s1.apiVisit, followSameKeyCanonical: { status: follow.status, valid: follow.body?.valid, code: follow.body?.code } };
  note(`${tag} ${JSON.stringify(results[tag])}`);
  const j = JSON.stringify(results[tag]);
  assert.equal(r.status, 422, `${tag}: expected 422: ${j}`);
  assert.ok(vError(r.body), `${tag}: body violates ErrorBody: ${schemaErr(vError)}`);
  assert.equal(r.body?.code, 'VALIDATION', j);
  assert.equal(r.body?.message, 'visitId must be a uuid', j);
  assert.ok(!r.text.toLowerCase().includes(canonical.toLowerCase()), `${tag}: input echoed`);
  assert.deepEqual(changedTables(s0, s1), [], `${tag}: rows written: ${j}`);
  assert.equal(s1.idem, s0.idem, `${tag}: idempotency record stored on 422`);
  assert.equal(s1.apiVisit, s0.apiVisit);
  assert.notEqual(follow.status, 409, `${tag}: same key reused after 422 -> 409 means a record was stored`);
  return follow;
}

async function newPass(label: string) {
  const create = await post('/v1/delegations', ACT.avery, { studentId: A, delegateName: `P2-108f Synthetic Delegate ${label}`, delegateContact: `p2108f-${label}@example.invalid`, ...delegationWindow(), consentAcknowledged: true }, { label: `createDelegation ${label}` });
  assert.equal(create.status, 201, show(create));
  const claimToken = create.body.claimToken; assert.ok(claimToken);
  const ap = await http('POST', `/v1/claims/${claimToken}/approve-access`, { body: {}, label: `approveClaimAccess ${label}` }); assert.equal(ap.status, 200, show(ap));
  const pr = await http('POST', `/v1/claims/${claimToken}/presentations`, { body: {}, label: `mintClaimPresentation ${label}` }); assert.equal(pr.status, 200, show(pr));
  const token = pr.body?.presentation?.opaqueToken ?? pr.body?.opaqueToken; assert.ok(token, 'opaqueToken');
  return { delegationId: create.body.delegationId as string, token: token as string };
}
async function newSession(schoolDate: string, label: string) {
  const c = await post('/v1/sessions', ACT.admin, { schoolId: OAK, schoolDate, mode: 'ENHANCED_SECURITY', policyRevision: st.policyRevision }, { label: `create session ${label}` });
  assert.equal(c.status, 201, show(c));
  const id = c.body.sessionId ?? c.body.id ?? c.body.session?.sessionId; assert.ok(id, `session id ${show(c)}`);
  const s = await post(`/v1/sessions/${id}/start`, ACT.admin, { expectedVersion: Number(c.body.version ?? 1) }, { label: `start session ${label}` });
  assert.equal(s.status, 200, show(s));
  const lanes = (await q(`SELECT id FROM lane WHERE session_id=$1`, [id])).map((r) => r.id);
  assert.equal(lanes.length, 1, 'createSession makes one default lane');
  return { id: id as string, lane: lanes[0] as string };
}
async function newVisit(sessionId: string, lane: string, studentIds: string[], label: string, queueImmediately = true) {
  const v = await post('/v1/visits', ACT.rcc, { sessionId, laneId: lane, studentIds, queueImmediately }, { label: `create visit ${label}` });
  assert.equal(v.status, 201, `${label} ${show(v)}`);
  const id = v.body.visitId ?? v.body.visit?.visitId; assert.ok(id, `${label} visitId`);
  return { id: id as string, version: Number(v.body.version ?? v.body.visit?.version ?? 1) };
}
const plusDays = (d: string, k: number) => new Date(Date.parse(`${d}T12:00:00Z`) + k * 86400000).toISOString().slice(0, 10);

// QA-only alternate-visit topology, not a product reassignment workflow. Recorded decision15
// forbids the former concurrent same-date sessions; public API forbids duplicate student visits.
async function alternateVisit(label:string,disassociated=false) {
 const id=randomUUID();
 await obs.query(`INSERT INTO vehicle_visit(id,tenant_id,school_id,session_id,lane_id,state,version) VALUES ($1,$2,$3,$4,$5,$6,1)`,[id,IDS.tenant,OAK,S,LANE,disassociated?'needs_resolution':'queued']);
 await obs.query('INSERT INTO visit_student(visit_id,student_id) VALUES($1,$2)',[id,A]);
 if(disassociated){const r=await post(`/v1/visits/${id}/resolve`,ACT.rcc,{expectedVersion:1,unknown:true,reason:'P2-126b synthetic false observation'},{label});assert.equal(r.status,200,show(r));}
 return id;
}
async function withRileyBinding<T>(visitId:string,fn:()=>Promise<T>):Promise<T> {
 const before=(await q('SELECT visit_id FROM student_dismissal WHERE session_id=$1 AND student_id=$2',[S,A]))[0].visit_id;
 await obs.query('UPDATE student_dismissal SET visit_id=$1 WHERE session_id=$2 AND student_id=$3',[visitId,S,A]);
 try {
  assert.equal(await n('SELECT count(*)::int n FROM student_dismissal WHERE session_id=$1 AND student_id=$2 AND visit_id=$3',[S,A,visitId]),1);
  return await fn();
 }finally{await obs.query('UPDATE student_dismissal SET visit_id=$1 WHERE session_id=$2 AND student_id=$3',[before,S,A]);}
}
before(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  loadContract();
  setBodiesFile(path.join(OUT, 'http-bodies.jsonl'));
  const { url, migrateOutput } = await createMigratedDb(DB_NAME);
  fs.writeFileSync(path.join(OUT, 'migrate.txt'), migrateOutput.replace(/(postgres(?:ql)?:\/\/[^:/@]+:)[^@]*@/gi, '$1***@'));
  const seedDb = await openCloudDb({ driver: 'pg', databaseUrl: url, seed: seedSyntheticFixture } as never);
  assert.equal(seedDb.driver, 'pg', 'seed store must be pg (no fallback)');
  await seedDb.close();
  api = await startApi({ repoRoot: API_ROOT, databaseUrl: url, logFile: path.join(OUT, 'api.txt') });
  obs = new pg.Client({ connectionString: url });
  await obs.connect();
  const who = (await obs.query(`SELECT current_database() d, inet_server_port() p, version() v`)).rows[0];
  fs.writeFileSync(path.join(OUT, 'stack.json'), JSON.stringify({ apiBase: API_BASE, apiRoot: API_ROOT, health: api.health, db: who.d, port: who.p, version: who.v, contract: contractInfo, at: new Date().toISOString() }, null, 2) + '\n');
  assert.equal(api.health.persistence, 'pg');
  assert.equal(who.d, DB_NAME);
  assert.ok(Number(who.p) !== 5432);
});

after(async () => {
  fs.writeFileSync(path.join(OUT, 'observations.txt'), log.join('\n') + '\n');
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2).replace(/(claim|pres|synth-qr)[-_][A-Za-z0-9_-]+/g, '$1_<redacted>') + '\n');
  await obs?.end().catch(() => {});
  await api?.stop();
  if (process.env.P2108F_KEEP_DB !== '1') await dropDb(DB_NAME);
});

describe('P2-108f: QR validate journey cases (real HTTP, TCP pg; contract oracle)', { concurrency: 1 }, () => {
  it('F1 current setup: API pass and primary visit; other-date control; observer alternate same-session visits; public disassociation; exactly one operational school/date session', async () => {
    setCtx('P2108F', 'F1');
    const ss = await get('/v1/sessions', ACT.admin, OAK, 'list sessions');
    assert.equal(ss.status, 200, show(ss));
    const seeded = findAll(ss.body, (o) => (o.sessionId ?? o.id) === S && 'schoolDate' in o)[0];
    assert.ok(seeded, 'seeded session listed');
    st.date = seeded.schoolDate; st.policyRevision = Number(seeded.policyRevision ?? 1);
    assert.equal(st.date, delegationWindow().schoolDate, 'seeded session is today (delegation date = session date for VR)');
    st.P = await newPass('P');
    st.VR = (await newVisit(S, LANE, [A], 'VR (Riley, seeded session)')).id;
    st.VB = (await newVisit(S, LANE, [IDS.studentBob], 'VB (Bob only)')).id;
    st.Sday = await newSession(plusDays(st.date, 1), 'S_day (+1 day)');
    st.Vday = (await newVisit(st.Sday.id, st.Sday.lane, [A], 'V_day (Riley, other date)')).id;
    // P2-126b: one operational dated session; alternate visit fixtures are isolated from requests under test.
    st.Ssame = {id:S,lane:LANE}; st.VS=await alternateVisit('VS same-session fixture');
    st.Sdis = {id:S,lane:LANE}; st.Vdis=await alternateVisit('Vdis public disassociation',true);
    assert.equal(await n(`SELECT count(*)::int n FROM visit_disassociation WHERE visit_id=$1`,[st.Vdis]),1);
    for(const v of [st.VR,st.VS,st.Vdis])assert.equal(await n(`SELECT count(*)::int n FROM visit_student WHERE visit_id=$1 AND student_id=$2`,[v,A]),1);
    assert.equal(await n(`SELECT count(*)::int n FROM dismissal_session WHERE school_id=$1 AND school_date=$2 AND status IN ('active','reopened')`,[OAK,st.date]),1);
    assert.equal(await n(`SELECT count(*)::int n FROM visit_party WHERE student_id=$1`, [A]), 0);
    note(`F1 date=${st.date} P.delegation=${st.P.delegationId} VR=${st.VR} VB=${st.VB} Sday=${st.Sday.id}/${st.Vday} Ssame=${st.Ssame.id}/${st.VS} Sdis=${st.Sdis.id}/${st.Vdis}`);
  });

  it('F2 (a) wrong day: pass for today on a Riley visit in a session for another date -> 200 WRONG_SCOPE (neutral), nothing written', async () => {
    setCtx('P2108F', 'F2'); await expectWrongScope('a-wrong-day', st.P.token, st.Vday, st.Sday.id);
  });

  it('F3 (b) disassociated visit that carries Riley (dismissal bound to it) -> 200 WRONG_SCOPE (neutral), nothing written', async () => {
    setCtx('P2108F', 'F3'); await withRileyBinding(st.Vdis,()=>expectWrongScope('b-disassociated', st.P.token, st.Vdis, st.Sdis.id));
  });

  it('F4 (c1) bound elsewhere: Riley added to VB (visit_student, fixture write) while her dismissal stays bound to VR -> 200 WRONG_SCOPE, nothing written', async () => {
    setCtx('P2108F', 'F4');
    await obs.query(`INSERT INTO visit_student (visit_id, student_id) VALUES ($1, $2)`, [st.VB, A]); // fixture-only (INV-01 blocks it via API)
    note(`F4 fixture: INSERT visit_student (${st.VB}, Riley)`);
    assert.equal(await n(`SELECT count(*)::int n FROM student_dismissal WHERE session_id=$1 AND student_id=$2 AND visit_id=$3`, [S, A, st.VR]), 1);
    await expectWrongScope('c1-dismissal-bound-elsewhere', st.P.token, st.VB, S);
  });

  it('F5 (d) UPPER-case visitId of the correct visit VR -> 422 VALIDATION "visitId must be a uuid", nothing written, no idempotency record', async () => {
    setCtx('P2108F', 'F5');
    const f = await expect422('d-upper-VR', st.P.token, st.VR.toUpperCase(), st.VR, S);
    st.f5follow = f;
  });

  it('F6 (d) Mixed-case visitId of VR -> 422 VALIDATION, nothing written, no idempotency record', async () => {
    setCtx('P2108F', 'F6');
    const mixed = st.VR.split('').map((ch: string, i: number) => (i % 2 ? ch.toUpperCase() : ch.toLowerCase())).join('');
    assert.notEqual(mixed, st.VR); assert.notEqual(mixed, st.VR.toUpperCase());
    await expect422('d-mixed-VR', st.P.token, mixed, st.VR, S);
  });

  it('F7 (d) UPPER-case visitId of a wrong-scope visit (V_day) -> 422 VALIDATION (format check precedes scope), nothing written', async () => {
    setCtx('P2108F', 'F7'); await expect422('d-upper-Vday', st.P.token, st.Vday.toUpperCase(), st.Vday, st.Sday.id);
  });

  it('F8 lower-case control: the same pass on its correct visit VR -> 200 valid:true, not consumed, schema-valid; one party row (VR, Riley); refusals did not burn the pass', async () => {
    setCtx('P2108F', 'F8');
    assert.equal(vRequest({ opaqueToken: 'x', visitId: st.VR }), true, 'lower-case request is contract-valid');
    const b = await n(`SELECT count(*)::int n FROM visit_party WHERE student_id=$1`, [A]);
    const r = await validate(st.P.token, st.VR, 'F8 validate VR lower-case');
    const a = await n(`SELECT count(*)::int n FROM visit_party WHERE student_id=$1`, [A]);
    results['lower-VR'] = { status: r.status, body: r.body, partyBefore: b, partyAfter: a, f5FollowSameKey: { status: st.f5follow?.status, valid: st.f5follow?.body?.valid } };
    note(`F8 ${JSON.stringify(results['lower-VR'])}`);
    assert.equal(r.status, 200, show(r)); assert.equal(r.body?.valid, true, show(r)); assert.equal(r.body?.consumed, false);
    assert.ok(vResult(r.body), `valid body violates ValidateQrResult: ${schemaErr(vResult)}`);
    assert.equal(r.body?.visitId, st.VR); assert.equal(r.body?.delegationId, st.P.delegationId); assert.equal(r.body?.studentId, A);
    assert.equal(a, 1, 'exactly one Riley party row (VR); F5 same-key canonical follow-up may have created it');
    assert.equal(await n(`SELECT count(*)::int n FROM visit_party WHERE student_id=$1 AND visit_id<>$2`, [A, st.VR]), 0, 'no party on any refused visit');
  });

  it('F9 positive control for the binding cases: the same pass on VS (same-date second session, Riley on it, dismissal bound to it, not disassociated) -> 200 valid:true', {skip:'SUPERSEDED topology: recorded Nov7 decision15 / P2-120a§4, use existing dated session; current same-session alternate-visit oracle follows'}, async () => {
    setCtx('P2108F', 'F9');
    const r = await validate(st.P.token, st.VS, 'F9 validate VS');
    results['control-VS'] = { status: r.status, body: r.body };
    assert.equal(r.status, 200, show(r)); assert.equal(r.body?.valid, true, show(r)); assert.equal(r.body?.consumed, false);
  });

  it('F9-current positive control: same pass on distinct same-session VS, valid current binding (observer fixture), not disassociated -> 200 valid:true', async () => {
    setCtx('P2108F', 'F9-current');
    await withRileyBinding(st.VS,async()=>{
    const r = await validate(st.P.token, st.VS, 'F9 validate VS');
    results['control-VS'] = { status: r.status, body: r.body };
    assert.equal(r.status, 200, show(r)); assert.equal(r.body?.valid, true, show(r)); assert.equal(r.body?.consumed, false);
    });
  });

  it('F10 (c2) committed elsewhere: reserve+commit the pass on VR, then present it at VS (passes binding) -> 200 valid:false ALREADY_CONSUMED consumed:true, nothing written; and still refused on the WRONG_SCOPE visits with the neutral body', {skip:'SUPERSEDED topology only: recorded Nov7 decision15 / P2-120a§4 forbids concurrent same-date sessions; current committed-elsewhere oracle follows'}, async () => {
    setCtx('P2108F', 'F10');
    const rs = await post(`/v1/visits/${st.VR}/students/${A}/reserve-release`, ACT.pickup, { sessionId: S, edgeEpoch: 1 }, { label: 'reserve on VR (delegate)' });
    results['c2-reserve'] = { status: rs.status, partyType: rs.body?.partyType, code: rs.body?.code };
    assert.equal(rs.status, 200, show(rs)); assert.equal(rs.body?.delegationId, st.P.delegationId);
    // Report-only: reserved but uncommitted, presented at another visit carrying Riley (contract does not pin a state for this).
    const s0 = await snap(st.VS, st.Ssame.id);
    const ro = await validate(st.P.token, st.VS, 'c3 reserved-uncommitted at VS (report-only)');
    const s1 = await snap(st.VS, st.Ssame.id);
    results['c3-reserved-elsewhere-report-only'] = { status: ro.status, body: ro.body, tablesChanged: changedTables(s0, s1) };
    note(`c3 report-only ${JSON.stringify(results['c3-reserved-elsewhere-report-only'])}`);
    assert.ok(ro.status < 500, `c3 5xx ${show(ro)}`);
    const cm = await post(`/v1/release-reservations/${rs.body.reservationId}/commit-consumption`, ACT.pickup, {}, { label: 'commit on VR' });
    results['c2-commit'] = { status: cm.status, delegationState: cm.body?.delegationState };
    assert.equal(cm.status, 200, show(cm)); assert.equal(cm.body?.delegationState, 'consumed');
    const key = randomUUID();
    const b = await snap(st.VS, st.Ssame.id);
    const r = await validate(st.P.token, st.VS, 'c2 committed-on-VR presented at VS', key);
    const a = await snap(st.VS, st.Ssame.id);
    results['c2-committed-elsewhere'] = { status: r.status, body: r.body, tablesChanged: changedTables(b, a), idemDelta: a.idem - b.idem, apiVisit: [b.apiVisit, a.apiVisit] };
    note(`c2 ${JSON.stringify(results['c2-committed-elsewhere'])}`);
    assert.equal(r.status, 200, show(r)); assert.equal(r.body?.valid, false, show(r));
    assert.equal(r.body?.reasonCode, 'ALREADY_CONSUMED', show(r)); assert.equal(r.body?.consumed, true);
    assert.ok(vResult(r.body), `ALREADY_CONSUMED body violates ValidateQrResult: ${schemaErr(vResult)}`);
    assert.deepEqual(changedTables(b, a), [], 'c2 wrote rows'); assert.equal(a.apiVisit, b.apiVisit);
    // After consumption, wrong-scope visits still get the neutral WRONG_SCOPE (binding before grant state, P2-097q).
    await expectWrongScope('c2-after-consume-wrong-day', st.P.token, st.Vday, st.Sday.id);
    await expectWrongScope('c2-after-consume-disassociated', st.P.token, st.Vdis, st.Sdis.id);
  });  it('F10-current (c2) committed at VR, distinct same-session bound VS: reserve+commit the pass on VR, then present it at VS (passes binding) -> 200 valid:false ALREADY_CONSUMED consumed:true, nothing written; and still refused on the WRONG_SCOPE visits with the neutral body', async () => {
    setCtx('P2108F', 'F10');
    const rs = await post(`/v1/visits/${st.VR}/students/${A}/reserve-release`, ACT.pickup, { sessionId: S, edgeEpoch: 1 }, { label: 'reserve on VR (delegate)' });
    results['c2-reserve'] = { status: rs.status, partyType: rs.body?.partyType, code: rs.body?.code };
    assert.equal(rs.status, 200, show(rs)); assert.equal(rs.body?.delegationId, st.P.delegationId);
    // Report-only: reserved but uncommitted, presented at another visit carrying Riley (contract does not pin a state for this).
    await withRileyBinding(st.VS,async()=>{
    const s0 = await snap(st.VS, st.Ssame.id);
    const ro = await validate(st.P.token, st.VS, 'c3 reserved-uncommitted at VS (report-only)');
    const s1 = await snap(st.VS, st.Ssame.id);
    results['c3-reserved-elsewhere-report-only'] = { status: ro.status, body: ro.body, tablesChanged: changedTables(s0, s1) };
    note(`c3 report-only ${JSON.stringify(results['c3-reserved-elsewhere-report-only'])}`);
    assert.ok(ro.status < 500, `c3 5xx ${show(ro)}`);
    });
    const cm = await post(`/v1/release-reservations/${rs.body.reservationId}/commit-consumption`, ACT.pickup, {}, { label: 'commit on VR' });
    results['c2-commit'] = { status: cm.status, delegationState: cm.body?.delegationState };
    assert.equal(cm.status, 200, show(cm)); assert.equal(cm.body?.delegationState, 'consumed');
    await withRileyBinding(st.VS,async()=>{
    const key = randomUUID();
    const b = await snap(st.VS, st.Ssame.id);
    const r = await validate(st.P.token, st.VS, 'c2 committed-on-VR presented at VS', key);
    const a = await snap(st.VS, st.Ssame.id);
    results['c2-committed-elsewhere'] = { status: r.status, body: r.body, tablesChanged: changedTables(b, a), idemDelta: a.idem - b.idem, apiVisit: [b.apiVisit, a.apiVisit] };
    note(`c2 ${JSON.stringify(results['c2-committed-elsewhere'])}`);
    assert.equal(r.status, 200, show(r)); assert.equal(r.body?.valid, false, show(r));
    assert.equal(r.body?.reasonCode, 'ALREADY_CONSUMED', show(r)); assert.equal(r.body?.consumed, true);
    assert.ok(vResult(r.body), `ALREADY_CONSUMED body violates ValidateQrResult: ${schemaErr(vResult)}`);
    assert.deepEqual(changedTables(b, a), [], 'c2 wrote rows'); assert.equal(a.apiVisit, b.apiVisit);
    });
    // After consumption, wrong-scope visits still get the neutral WRONG_SCOPE (binding before grant state, P2-097q).
    await expectWrongScope('c2-after-consume-wrong-day', st.P.token, st.Vday, st.Sday.id);
    await withRileyBinding(st.Vdis,()=>expectWrongScope('c2-after-consume-disassociated', st.P.token, st.Vdis, st.Sdis.id));
  });
});
