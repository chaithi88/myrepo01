/**
 * P2-108e item 2 (QA-owned black box, NF-17 / P2-111). Real HTTP against the QA cloud-api
 * (127.0.0.1:${P2091_API_PORT:-4185}, AUTH_MODE=signed-synthetic) on a FRESH throwaway TCP Postgres DB migrated by
 * infra/tcp-postgres/migrate.mjs. Fail loud: /health persistence=pg; no sql.js / PGlite fallback.
 *
 * Oracle (stated behaviour, not the implementation):
 *  - specs/18 §validate: "Require ... matching school/session window ... Validation does not consume. Return reason codes
 *    ... WRONG_SCOPE ..."; minimal display fields only.
 *  - Coordinator brief P2-108e (NF-17): a valid pass for student A validated against a visit A is NOT on ->
 *    200 valid:false reasonCode WRONG_SCOPE, nothing written (no visit_party row, no audit row), visit state unchanged,
 *    and the pass is not burned: it still validates valid:true on the correct visit afterwards.
 * Fixture: everything through the public API (seeded Oak fixture; Avery is an eligible guardian of Riley):
 *  A = Riley. Pass = Avery delegation for Riley -> claim -> approve-access -> presentation (opaque token).
 *  W1 = seeded Enhanced visit (Jordan only). W2 = new visit (POST /v1/visits) carrying only Bob.
 *  VR = new visit carrying Riley (the correct visit).
 * DB reads (observer pg client) are read-only. Synthetic data only. Never 5432 / rideguard_cloud / demo ports.
 * Env: P2108E_OUT (evidence dir), P2108E_API_ROOT (negative control: start the API from another checkout, e.g. 66775d3),
 *      P2108E_KEEP_DB=1 keeps the DB.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { openCloudDb } from '../../../services/cloud-api/src/db/client.js';
import { seedSyntheticFixture } from '../../../services/cloud-api/src/db/seed.js';
import { IDS } from '../../../services/cloud-api/src/db/ids.js';
import { startApi, API_BASE, type ApiHandle } from '../../e2e-journeys/p2-091/lib/stack.ts';
import { http, setBodiesFile, setCtx, type Res } from '../../e2e-journeys/p2-091/lib/http.ts';
import { ACT, LANE, delegationWindow, post, get, findAll } from '../../e2e-journeys/p2-091/lib/common.ts';
import { createMigratedDb, dropDb } from '../p2-108/make-migrated-db.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const OUT = process.env.P2108E_OUT ?? path.join(repoRoot, 'evidence/test-runs/2026-10-30-p2-108e/item2-wrong-visit');
const API_ROOT = process.env.P2108E_API_ROOT ?? repoRoot;
const DB_NAME = `rg_qa_p2108_e_w_${randomUUID().replace(/-/g, '').slice(0, 10)}`;
const OAK = IDS.schoolOak;
const S = IDS.sessionOakEnhanced;
const W1 = IDS.visitOakEnhanced; // seeded, Jordan only
const A = IDS.studentRiley;

let api: ApiHandle | undefined;
let obs: pg.Client;
const st: Record<string, any> = {};
const red = (s: string) => s.replace(/(claim|pres|synth-qr)[-_][A-Za-z0-9_-]+/g, '$1_<redacted>');
const show = (r: Res) => `${r.status} ${red(String(r.text).slice(0, 300))}`;
const q1 = async (sql: string, args: unknown[] = []) => (await obs.query(sql, args)).rows[0];
const n = async (sql: string, args: unknown[] = []) => Number((await q1(sql, args)).n);
const log: string[] = [];
const note = (s: string) => { log.push(`${new Date().toISOString()} ${s}`); };

/** Everything the oracle says must not change on a refusal, scoped to the wrong visit / student A / the pass. */
async function snap(visitId: string) {
  return {
    vpTotal: await n(`SELECT count(*)::int n FROM visit_party`),
    vpVisit: await n(`SELECT count(*)::int n FROM visit_party WHERE visit_id=$1`, [visitId]),
    vpStudentA: await n(`SELECT count(*)::int n FROM visit_party WHERE student_id=$1`, [A]),
    vpDelegation: await n(`SELECT count(*)::int n FROM visit_party WHERE delegation_id=$1`, [st.delegationId]),
    auditTotal: await n(`SELECT count(*)::int n FROM audit_event`),
    auditScoped: await n(
      `SELECT count(*)::int n FROM audit_event WHERE entity_id=$1 OR coalesce(after_state,'') LIKE $2 OR coalesce(after_state,'') LIKE $3 OR coalesce(after_state,'') LIKE $4`,
      [visitId, `%${visitId}%`, `%${A}%`, `%${st.delegationId}%`]),
    reservations: await n(`SELECT count(*)::int n FROM release_reservation`),
    outbox: await n(`SELECT count(*)::int n FROM outbox_event`),
    visit: await q1(`SELECT state, version FROM vehicle_visit WHERE id=$1`, [visitId]),
    visitStudents: (await obs.query(`SELECT student_id FROM visit_student WHERE visit_id=$1 ORDER BY 1`, [visitId])).rows.map((r) => r.student_id),
    delegation: await q1(`SELECT state, authorization_revision, version, consumption_release_commit_id FROM delegation WHERE id=$1`, [st.delegationId]),
    presentations: await n(`SELECT count(*)::int n FROM qr_presentation WHERE delegation_id=$1`, [st.delegationId]),
  };
}
async function visitApiRow(visitId: string) {
  const r = await get(`/v1/visits?sessionId=${S}`, ACT.rcc, OAK, 'rcc visits');
  assert.equal(r.status, 200, show(r));
  const row = findAll(r.body, (o) => (o.visitId ?? o.id) === visitId && 'version' in o)[0];
  assert.ok(row, `visit ${visitId} not in RCC visits`);
  return { state: row.state, version: row.version };
}
const validate = (visitId: string, label: string) =>
  post('/v1/qr-presentations/validate', ACT.verifier, { opaqueToken: st.opaqueToken, visitId }, { label });

async function wrongVisit(tag: string, visitId: string) {
  const b = await snap(visitId); const bApi = await visitApiRow(visitId);
  const r = await validate(visitId, `QR validate ${tag} (wrong visit)`);
  const a = await snap(visitId); const aApi = await visitApiRow(visitId);
  note(`${tag} status=${r.status} valid=${r.body?.valid} reason=${r.body?.reasonCode} consumed=${r.body?.consumed}`);
  note(`${tag} before=${JSON.stringify(b)} after=${JSON.stringify(a)} apiVisit before=${JSON.stringify(bApi)} after=${JSON.stringify(aApi)}`);
  return { r, b, a, bApi, aApi };
}
function assertRefusedNothingWritten(tag: string, x: Awaited<ReturnType<typeof wrongVisit>>) {
  assert.equal(x.r.status, 200, `${tag}: ${show(x.r)}`);
  assert.equal(x.r.body?.valid, false, `${tag} valid must be false: ${show(x.r)}`);
  assert.equal(x.r.body?.reasonCode, 'WRONG_SCOPE', `${tag} reasonCode: ${show(x.r)}`);
  assert.notEqual(x.r.body?.consumed, true, `${tag} must not consume`);
  assert.deepEqual(x.a, x.b, `${tag}: DB state changed on a refusal`);
  assert.deepEqual(x.aApi, x.bApi, `${tag}: visit state/version (API) changed`);
}

before(async () => {
  fs.mkdirSync(OUT, { recursive: true });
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
  fs.writeFileSync(path.join(OUT, 'stack.json'), JSON.stringify({ apiBase: API_BASE, apiRoot: API_ROOT, health: api.health, db: who.d, port: who.p, version: who.v, at: new Date().toISOString() }, null, 2) + '\n');
  assert.equal(api.health.persistence, 'pg');
  assert.equal(who.d, DB_NAME);
});

after(async () => {
  fs.writeFileSync(path.join(OUT, 'observations.txt'), log.join('\n') + '\n');
  await obs?.end().catch(() => {});
  await api?.stop();
  if (process.env.P2108E_KEEP_DB !== '1') await dropDb(DB_NAME);
});

describe('P2-108e item 2: QR validate refuses a pass on a visit its student is not on (real HTTP, TCP pg)', { concurrency: 1 }, () => {
  it('E1 setup via API: Riley pass (create -> claim -> approve -> presentation); W2 = Bob-only visit; VR = Riley visit', async () => {
    setCtx('P2108E-W', 'E1');
    const create = await post('/v1/delegations', ACT.avery, { studentId: A, delegateName: 'P2-108e Synthetic Delegate', delegateContact: 'p2108e-delegate@example.invalid', ...delegationWindow(), consentAcknowledged: true }, { label: 'createDelegation (Riley)' });
    assert.equal(create.status, 201, show(create));
    st.delegationId = create.body.delegationId; const claimToken = create.body.claimToken; assert.ok(claimToken);
    const ap = await http('POST', `/v1/claims/${claimToken}/approve-access`, { body: {}, label: 'approveClaimAccess' }); assert.equal(ap.status, 200, show(ap));
    const pr = await http('POST', `/v1/claims/${claimToken}/presentations`, { body: {}, label: 'mintClaimPresentation' }); assert.equal(pr.status, 200, show(pr));
    st.opaqueToken = pr.body?.presentation?.opaqueToken ?? pr.body?.opaqueToken; assert.ok(st.opaqueToken, 'opaqueToken');
    for (const [k, sid] of [['W2', IDS.studentBob], ['VR', A]] as const) {
      const v = await post('/v1/visits', ACT.rcc, { sessionId: S, laneId: LANE, studentIds: [sid], queueImmediately: true }, { label: `create visit ${k}` });
      assert.equal(v.status, 201, `${k} ${show(v)}`);
      st[k] = v.body.visitId ?? v.body.visit?.visitId; assert.ok(st[k], `${k} visitId`);
    }
    // Preconditions (read-only): A is on VR only; W1 and W2 do not carry A.
    for (const w of [W1, st.W2]) assert.equal(await n(`SELECT count(*)::int n FROM visit_student WHERE visit_id=$1 AND student_id=$2`, [w, A]), 0);
    assert.equal(await n(`SELECT count(*)::int n FROM visit_student WHERE visit_id=$1 AND student_id=$2`, [st.VR, A]), 1);
    assert.equal(await n(`SELECT count(*)::int n FROM visit_party WHERE student_id=$1`, [A]), 0);
    note(`E1 delegation=${st.delegationId} W1=${W1}(Jordan) W2=${st.W2}(Bob) VR=${st.VR}(Riley)`);
  });
  it('E2 Riley pass on W1 (seeded Jordan-only visit) -> 200 valid:false WRONG_SCOPE; no visit_party / audit / reservation / outbox write; visit + delegation unchanged', async () => {
    setCtx('P2108E-W', 'E2'); const x = await wrongVisit('E2/W1', W1); st.e2 = x; assertRefusedNothingWritten('E2/W1', x);
  });
  it('E3 Riley pass on W2 (Bob-only visit) -> 200 valid:false WRONG_SCOPE; nothing written; visit unchanged', async () => {
    setCtx('P2108E-W', 'E3'); assertRefusedNothingWritten('E3/W2', await wrongVisit('E3/W2', st.W2));
  });
  it('E4 refusal discloses no student / delegation identifiers of the pass (minimal display fields)', async () => {
    setCtx('P2108E-W', 'E4');
    const t = st.e2.r.text as string;
    for (const [k, v] of [['studentId(A)', A], ['delegationId', st.delegationId]]) assert.ok(!t.includes(v), `refusal echoes ${k}`);
  });
  it('E5 same pass on the correct visit VR afterwards -> 200 valid:true, not consumed (wrong-visit attempts did not burn it); party recorded for VR', async () => {
    setCtx('P2108E-W', 'E5');
    const b = await snap(st.VR);
    const r = await validate(st.VR, 'QR validate VR (correct visit)');
    const a = await snap(st.VR);
    note(`E5 status=${r.status} valid=${r.body?.valid} reason=${r.body?.reasonCode} consumed=${r.body?.consumed} before=${JSON.stringify(b)} after=${JSON.stringify(a)}`);
    assert.equal(r.status, 200, show(r)); assert.equal(r.body?.valid, true, show(r)); assert.equal(r.body?.consumed, false, show(r));
    assert.equal(a.delegation.state, 'active', 'delegation still active after validate');
    // Positive control for the counting oracle: a successful validate on the right visit is observable in the same counters.
    assert.equal(a.vpStudentA, b.vpStudentA + 1, 'one visit_party row for (VR, Riley)');
    assert.ok(a.auditScoped > b.auditScoped, 'success path audited (counter is live)');
  });
  it('E6 after a successful validate, the wrong visit W1 is still refused with nothing written; VR still valid (idempotent)', async () => {
    setCtx('P2108E-W', 'E6');
    assertRefusedNothingWritten('E6/W1', await wrongVisit('E6/W1', W1));
    const r = await validate(st.VR, 'QR validate VR again');
    assert.equal(r.status, 200, show(r)); assert.equal(r.body?.valid, true, show(r)); assert.equal(r.body?.consumed, false);
    assert.equal(await n(`SELECT count(*)::int n FROM visit_party WHERE student_id=$1`, [A]), 1, 'Riley party only on VR');
    assert.equal(await n(`SELECT count(*)::int n FROM visit_party WHERE student_id=$1 AND visit_id<>$2`, [A, st.VR]), 0);
  });
});
