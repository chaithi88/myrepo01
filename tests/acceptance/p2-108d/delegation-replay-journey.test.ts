/**
 * P2-108d item 2 (QA-owned black box). Delegation journey with a same-key create REPLAY, over real HTTP against the
 * QA cloud-api (127.0.0.1:${P2091_API_PORT:-4185}, AUTH_MODE=signed-synthetic) on a FRESH throwaway TCP Postgres DB
 * migrated by infra/tcp-postgres/migrate.mjs. Fail loud: /health persistence=pg; no sql.js / PGlite fallback.
 *
 * Oracle (stated behaviour; OpenAPI Delegation.claimToken "returned only on create", TASK-P2-105b/P2-110 NF-15,
 * specs/05 + specs/09 delegate flow), not the implementation:
 *  D1 Parent (Avery) creates a delegation for Jordan with Idempotency-Key K -> 201 with claimToken.
 *  D2 Same key + same body replay -> 2xx, same delegationId, NO claimToken, no new delegation / claim row.
 *  D3 The delegate claims with the token from the FIRST 201: resolve -> eligible; approve-access 200; presentation 200.
 *  D4 Teacher-side QR validate (enhanced_verifier) -> valid, not consumed.
 *  D5 reserve (pickup_staff) -> partyType delegate with this delegationId; D6 commit -> delegationState consumed.
 *  D7 Teacher verification (enhanced_verifier) -> 201; D8 handoff with delegationId -> release_authorized;
 *  D9 physical -> handed_over; D10 claim outcome consumed, QR no longer valid; a further replay still has no token.
 * Synthetic data only (seeded Oak fixture; Jordan enhanced visit). Never 5432 / rideguard_cloud / demo ports.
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
import { ACT, delegationWindow, post, get, verify, handoff, physical, rccDismissalRow } from '../../e2e-journeys/p2-091/lib/common.ts';
import { createMigratedDb, dropDb } from '../p2-108/make-migrated-db.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const OUT = process.env.P2108D_OUT ?? path.join(repoRoot, 'evidence/test-runs/2026-10-30-p2-108d/item2-journey');
const DB_NAME = `rg_qa_p2108_d_j_${randomUUID().replace(/-/g, '').slice(0, 10)}`;
const OAK = IDS.schoolOak;
const S = IDS.sessionOakEnhanced;
const VISIT = IDS.visitOakEnhanced;
const DISMISSAL = IDS.dismissalJordanEnhanced;
const JORDAN = IDS.studentJordan;

let api: ApiHandle | undefined;
let obs: pg.Client;
const st: Record<string, any> = {};
const show = (r: Res) => `${r.status} ${String(r.text).slice(0, 240).replace(/(claim|pres)_[A-Za-z0-9_-]+/g, '$1_<redacted>')}`;
const n = async (sql: string, args: unknown[]) => (await obs.query(sql, args)).rows[0].n as number;

before(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  setBodiesFile(path.join(OUT, 'http-bodies.jsonl'));
  const { url, migrateOutput } = await createMigratedDb(DB_NAME);
  fs.writeFileSync(path.join(OUT, 'migrate.txt'), migrateOutput.replace(/(postgres(?:ql)?:\/\/[^:/@]+:)[^@]*@/gi, '$1***@'));
  const seedDb = await openCloudDb({ driver: 'pg', databaseUrl: url, seed: seedSyntheticFixture } as never);
  assert.equal(seedDb.driver, 'pg', 'seed store must be pg (no fallback)');
  await seedDb.close();
  api = await startApi({ repoRoot, databaseUrl: url, logFile: path.join(OUT, 'api.txt') });
  obs = new pg.Client({ connectionString: url });
  await obs.connect();
  const who = (await obs.query(`SELECT current_database() d, inet_server_port() p, version() v`)).rows[0];
  fs.writeFileSync(path.join(OUT, 'stack.json'), JSON.stringify({ apiBase: API_BASE, health: api.health, db: who.d, port: who.p, version: who.v, at: new Date().toISOString() }, null, 2) + '\n');
  assert.equal(api.health.persistence, 'pg');
  assert.equal(who.d, DB_NAME);
});

after(async () => {
  await obs?.end().catch(() => {});
  await api?.stop();
  if (process.env.P2108D_KEEP_DB !== '1') await dropDb(DB_NAME);
});

describe('P2-108d item 2: delegation journey with same-key create replay (real HTTP, TCP pg)', { concurrency: 1 }, () => {
  const K = randomUUID();
  it('D1 Parent creates delegation (Avery -> Jordan) with Idempotency-Key -> 201 with claimToken', async () => {
    setCtx('P2108D-J', 'D1');
    st.body = { studentId: JORDAN, delegateName: 'P2-108d Synthetic Delegate', delegateContact: 'p2108d-delegate@example.invalid', ...delegationWindow(), consentAcknowledged: true };
    const r = await http('POST', '/v1/delegations', { actor: ACT.avery, school: OAK, idem: K, body: st.body, label: 'createDelegation' });
    assert.equal(r.status, 201, show(r));
    assert.equal(typeof r.body.claimToken, 'string'); assert.ok(r.body.claimToken.length >= 16);
    st.delegationId = r.body.delegationId; st.claimToken = r.body.claimToken;
    st.rows = await n(`SELECT count(*)::int n FROM delegation WHERE student_id=$1`, [JORDAN]);
    st.claims = await n(`SELECT count(*)::int n FROM delegation_claim WHERE delegation_id=$1`, [st.delegationId]);
    assert.equal(st.claims, 1, 'one claim row for the new delegation');
  });
  it('D2 same key + same body replay -> 2xx, same delegationId, NO claimToken, no new delegation/claim row', async () => {
    setCtx('P2108D-J', 'D2');
    const r = await http('POST', '/v1/delegations', { actor: ACT.avery, school: OAK, idem: K, body: st.body, label: 'createDelegation replay' });
    assert.ok(r.status >= 200 && r.status < 300, show(r));
    assert.equal(r.body.delegationId, st.delegationId);
    assert.ok(!('claimToken' in r.body) || r.body.claimToken == null, 'replay omits claimToken');
    assert.ok(!r.text.includes(st.claimToken), 'first token not echoed anywhere in the replay');
    assert.equal(await n(`SELECT count(*)::int n FROM delegation WHERE student_id=$1`, [JORDAN]), st.rows);
    assert.equal(await n(`SELECT count(*)::int n FROM delegation_claim WHERE delegation_id=$1`, [st.delegationId]), 1);
  });
  it('D3 delegate claims with the FIRST-201 token: resolve eligible, approve-access 200, presentation 200 (opaqueToken)', async () => {
    setCtx('P2108D-J', 'D3');
    const g = await http('GET', `/v1/claims/${st.claimToken}`, { label: 'resolveClaim' });
    assert.equal(g.status, 200, show(g)); assert.equal(g.body.outcome, 'eligible');
    const ap = await http('POST', `/v1/claims/${st.claimToken}/approve-access`, { body: {}, label: 'approveClaimAccess' });
    assert.equal(ap.status, 200, show(ap));
    const pr = await http('POST', `/v1/claims/${st.claimToken}/presentations`, { body: {}, label: 'mintClaimPresentation' });
    assert.equal(pr.status, 200, show(pr));
    st.opaqueToken = pr.body?.presentation?.opaqueToken ?? pr.body?.opaqueToken; assert.ok(st.opaqueToken, 'opaqueToken');
  });
  it('D4 Teacher-side QR validate (enhanced_verifier) -> 200 valid, not consumed', async () => {
    setCtx('P2108D-J', 'D4');
    const r = await post('/v1/qr-presentations/validate', ACT.verifier, { opaqueToken: st.opaqueToken, visitId: VISIT }, { label: 'QR validate' });
    assert.equal(r.status, 200, show(r)); assert.equal(r.body.valid, true, show(r)); assert.equal(r.body.consumed, false);
    st.authRev = Number(r.body.authorizationRevision ?? 1);
  });
  it('D5 reserve (pickup_staff) -> 200 partyType delegate with this delegationId', async () => {
    setCtx('P2108D-J', 'D5');
    const r = await post(`/v1/visits/${VISIT}/students/${JORDAN}/reserve-release`, ACT.pickup, { sessionId: S, edgeEpoch: 1 }, { label: 'reserve (delegate)' });
    assert.equal(r.status, 200, show(r)); assert.equal(r.body.partyType, 'delegate'); assert.equal(r.body.delegationId, st.delegationId);
    st.reservationId = r.body.reservationId;
  });
  it('D6 commit -> 200 delegationState consumed', async () => {
    setCtx('P2108D-J', 'D6');
    const r = await post(`/v1/release-reservations/${st.reservationId}/commit-consumption`, ACT.pickup, {}, { label: 'commit (delegate)' });
    assert.equal(r.status, 200, show(r)); assert.equal(r.body.delegationState, 'consumed'); st.releaseCommitId = r.body.releaseCommitId;
  });
  it('D7 Teacher verification (enhanced_verifier) -> 201', async () => {
    setCtx('P2108D-J', 'D7');
    const r = await verify(VISIT, S, 'p2108d-synthetic-delegate', st.authRev ?? 1);
    assert.equal(r.status, 201, show(r)); st.verificationId = r.body.verificationId ?? r.body.id;
  });
  it('D8 handoff with delegationId -> 200 release_authorized with the commit', async () => {
    setCtx('P2108D-J', 'D8');
    const r = await handoff(S, DISMISSAL, { visitId: VISIT, verificationId: st.verificationId, delegationId: st.delegationId });
    assert.equal(r.status, 200, show(r)); const d = r.body.dismissal ?? r.body;
    assert.equal(d.state, 'release_authorized'); assert.equal(d.releaseCommitId, st.releaseCommitId);
  });
  it('D9 physical handoff -> 200 handed_over', async () => {
    setCtx('P2108D-J', 'D9');
    const r = await physical(S, DISMISSAL, st.releaseCommitId);
    assert.equal(r.status, 200, show(r)); assert.equal((await rccDismissalRow(S, DISMISSAL)).state, 'handed_over');
  });
  it('D10 claim outcome consumed; QR no longer valid; delegation consumed; a further same-key replay still has no claimToken', async () => {
    setCtx('P2108D-J', 'D10');
    const g = await http('GET', `/v1/claims/${st.claimToken}`, { label: 'claim after consume' });
    assert.equal(g.status, 200, show(g)); assert.equal(g.body.outcome, 'consumed');
    const v = await post('/v1/qr-presentations/validate', ACT.verifier, { opaqueToken: st.opaqueToken, visitId: VISIT }, { label: 'QR validate after consume' });
    assert.ok(!(v.status === 200 && v.body?.valid === true), `consumed QR still valid: ${show(v)}`);
    const d = await get(`/v1/delegations/${st.delegationId}`, ACT.avery); assert.equal(d.body?.state, 'consumed', show(d));
    const r = await http('POST', '/v1/delegations', { actor: ACT.avery, school: OAK, idem: K, body: st.body, label: 'createDelegation replay after consume' });
    assert.ok(r.status >= 200 && r.status < 300, show(r)); assert.ok(!r.text.includes(st.claimToken)); assert.ok(!('claimToken' in r.body) || r.body.claimToken == null);
  });
});
