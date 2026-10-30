/**
 * P2-108 (QA-owned, independent black box). Real HTTP against the QA cloud-api (127.0.0.1:${P2091_API_PORT:-4185},
 * AUTH_MODE=signed-synthetic, product entry services/cloud-api/src/index.ts) on a FRESH throwaway TCP Postgres
 * database migrated by the REAL infra/tcp-postgres/migrate.mjs. Fail loud: /health must say persistence=pg; no
 * sql.js / PGlite fallback. The DB is observed read-only with node-pg (plus ONE documented fixture write: expires_at).
 *
 * Oracles come from the contract and specs, NOT from the implementation:
 *  - OpenAPI createInvitation 201 (P2-097l): first 201 carries acceptToken; same-key same-body replay = 201, the stored
 *    invitation WITHOUT acceptToken and with no replay flag; same key + different body = 409 IDEMPOTENCY_KEY_REUSE.
 *    Fixtures packages/contracts/fixtures/responses/invitation.created.json / invitation.created-replay.response.json.
 *  - OpenAPI acceptInvitation: 200 never includes acceptToken; does not create guardianship (school approve required);
 *    409 order INVITATION_TOKEN_CONSUMED, INVITATION_EXPIRED, INVITATION_NOT_OPEN.
 *  - OpenAPI approveInvitation / denyInvitation: 200 active (relationship created) / denied; 409 INVITATION_EXPIRED,
 *    INVITATION_NOT_OPEN, VERSION_CONFLICT; "A 409 leaves the invitation undecided and creates no relationship".
 *  - NF-16 (TASK-P2-107 handoff, Security P2-106s): concurrent approve/deny/approve -> exactly one 200, losers get the
 *    frozen 409 codes above, never 5xx, at most one current relationship, none for a denied invite.
 *  - OpenAPI Delegation.claimToken "One-time plaintext claim token returned only on create (hash stored)" +
 *    TASK-P2-105b / Security NF-15: a same-key replay of createDelegation returns 201 with the same delegation WITHOUT
 *    claimToken; same key + different body = 409 IDEMPOTENCY_KEY_REUSE; the token from the FIRST 201 still claims
 *    (OpenAPI resolveClaim / approveClaimAccess / mintClaimPresentation).
 *  - NF-13 / NF-15: no plaintext acceptToken / claimToken at rest in idempotency_record.
 * Synthetic data only. Never 5432 / rideguard_cloud / demo ports.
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
import { delegationWindow } from '../../e2e-journeys/p2-091/lib/common.ts';
import { createMigratedDb, dropDb } from './make-migrated-db.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const OUT = process.env.P2108_OUT ?? path.join(repoRoot, 'evidence/test-runs/2026-10-30-p2-108/item2-blackbox');
const DB_NAME = `rg_qa_p2108_bb_${randomUUID().replace(/-/g, '').slice(0, 10)}`;
const KEEP_DB = process.env.P2108_KEEP_DB === '1';
const OAK = IDS.schoolOak;
const ADMIN = IDS.userOakAdmin;
const AVERY = IDS.userOakGuardianAvery;
const CASEY = IDS.userOakGuardianCasey;
const OPEN = ['proposed', 'pending_guardian_approval', 'pending_school_approval'];

let api: ApiHandle | undefined;
let obs: pg.Client;
let dbUrl = '';

const code = (r: Res) => (r.body && typeof r.body === 'object' ? r.body.code : undefined);
const show = (r: Res) => `${r.status} ${r.text.slice(0, 300)}`;
function no5xx(...rs: Res[]) { for (const r of rs) assert.ok(r.status > 0 && r.status < 500, `never 5xx/transport error: ${show(r)}`); }
const without = (o: Record<string, unknown>, k: string) => { const c = { ...o }; delete c[k]; return c; };

async function currentRelationships(guardian: string, student: string): Promise<number> {
  const r = await obs.query(`SELECT count(*)::int n FROM guardian_student_relationship WHERE school_id=$1 AND guardian_user_id=$2 AND student_id=$3 AND effective_to IS NULL`, [OAK, guardian, student]);
  return r.rows[0].n;
}
async function invitationRow(id: string) { return (await obs.query(`SELECT state, version, accepted_at, accept_token_hash FROM guardian_invitation WHERE id=$1`, [id])).rows[0]; }
/** Every idempotency_record row whose stored body contains the plaintext secret or a key with that name. */
async function idemLeaks(secret: string, keyName: string): Promise<number> {
  const r = await obs.query(`SELECT count(*)::int n FROM idempotency_record WHERE response_body::text LIKE $1 OR request_hash LIKE $1 OR key LIKE $1 OR jsonb_path_exists(response_body, $2::jsonpath)`, [`%${secret}%`, `$.**.${keyName}`]);
  return r.rows[0].n;
}
const createInvite = (guardian: string, student: string, key: string, extra: Record<string, unknown> = {}) =>
  http('POST', '/v1/invitations', { actor: ADMIN, school: OAK, idem: key, body: { guardianUserId: guardian, studentId: student, ...extra }, label: 'createInvitation' });
const decide = (id: string, kind: 'approve' | 'deny', expectedVersion: number, key = randomUUID()) =>
  http('POST', `/v1/invitations/${id}/${kind}`, { actor: ADMIN, school: OAK, idem: key, body: { expectedVersion }, label: `${kind}Invitation` });
const accept = (guardian: string, token: string, key = randomUUID()) =>
  http('POST', '/v1/invitations/accept', { actor: guardian, school: OAK, idem: key, body: { token }, label: 'acceptInvitation' });

before(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  setBodiesFile(path.join(OUT, 'http-bodies.jsonl'));
  const { url, migrateOutput } = await createMigratedDb(DB_NAME);
  dbUrl = url;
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
  if (!KEEP_DB) await dropDb(DB_NAME);
});

describe('P2-108 BB invitation lifecycle + idempotency replay (real HTTP, TCP pg)', { concurrency: 1 }, () => {
  let inv: Record<string, any>; let token = ''; const K = randomUUID();

  it('BB-I1 create (Avery->Bob) with Idempotency-Key -> 201, first response carries acceptToken; DB stores only a hash', async () => {
    setCtx('BB', 'I1');
    const r = await createInvite(AVERY, IDS.studentBob, K);
    assert.equal(r.status, 201, show(r));
    inv = r.body; token = r.body.acceptToken;
    assert.equal(typeof token, 'string'); assert.ok(token.length >= 28, 'acceptToken minLength 28 (acceptInvitation token schema)');
    assert.ok(OPEN.includes(inv.state), `open state, got ${inv.state}`);
    assert.equal(inv.acceptedAt, null);
    const row = await invitationRow(inv.invitationId);
    assert.ok(row, 'invitation row exists');
    assert.notEqual(row.accept_token_hash, token, 'accept token stored as hash, not plaintext');
  });

  it('BB-I2 same key + same body replay -> 201, same stored invitation, NO acceptToken, no replay flag, no new row', async () => {
    setCtx('BB', 'I2');
    const before = (await obs.query(`SELECT count(*)::int n FROM guardian_invitation WHERE guardian_user_id=$1 AND student_id=$2`, [AVERY, IDS.studentBob])).rows[0].n;
    const r = await createInvite(AVERY, IDS.studentBob, K);
    assert.equal(r.status, 201, show(r));
    assert.ok(!('acceptToken' in r.body), 'replay omits acceptToken');
    assert.ok(!('replay' in r.body), 'no replay flag (P2-097l)');
    assert.deepEqual(r.body, without(inv, 'acceptToken'), 'replay = first 201 minus acceptToken (invitation.created-replay.response.json)');
    const afterN = (await obs.query(`SELECT count(*)::int n FROM guardian_invitation WHERE guardian_user_id=$1 AND student_id=$2`, [AVERY, IDS.studentBob])).rows[0].n;
    assert.equal(afterN, before, 'no new invitation row');
  });

  it('BB-I3 same key + different body -> 409 IDEMPOTENCY_KEY_REUSE, nothing written', async () => {
    setCtx('BB', 'I3');
    const before = (await obs.query(`SELECT count(*)::int n FROM guardian_invitation`)).rows[0].n;
    const r = await createInvite(AVERY, IDS.studentAlice, K);
    assert.equal(r.status, 409, show(r)); assert.equal(code(r), 'IDEMPOTENCY_KEY_REUSE');
    assert.ok(!r.text.includes(token), 'no token in the 409 body');
    assert.equal((await obs.query(`SELECT count(*)::int n FROM guardian_invitation`)).rows[0].n, before);
  });

  it('BB-I4 NF-13: no idempotency_record row holds the plaintext acceptToken or an acceptToken key', async () => {
    setCtx('BB', 'I4');
    assert.equal(await idemLeaks(token, 'acceptToken'), 0);
    // oracle sanity: the same query DOES find a value that is stored (the invitationId) and a key that is stored (state)
    assert.ok((await idemLeaks(inv.invitationId, 'state')) >= 1, 'leak query self-check: finds stored values');
  });

  it('BB-I5 accept (guardian, token from the FIRST 201) -> 200, no acceptToken, acceptedAt set, still pending; NO relationship yet', async () => {
    setCtx('BB', 'I5');
    const r = await accept(AVERY, token);
    assert.equal(r.status, 200, show(r));
    assert.ok(!('acceptToken' in r.body), 'accept never includes acceptToken');
    assert.ok(r.body.acceptedAt, 'acceptedAt set');
    assert.ok(OPEN.includes(r.body.state), `still open (school approval required), got ${r.body.state}`);
    assert.equal(await currentRelationships(AVERY, IDS.studentBob), 0, 'accept grants no guardianship');
    inv = r.body;
  });

  it('BB-I6 reuse token -> 409 INVITATION_TOKEN_CONSUMED; replay of the create after accept still omits acceptToken', async () => {
    setCtx('BB', 'I6');
    const r = await accept(AVERY, token);
    assert.equal(r.status, 409, show(r)); assert.equal(code(r), 'INVITATION_TOKEN_CONSUMED');
    const rep = await createInvite(AVERY, IDS.studentBob, K);
    assert.equal(rep.status, 201, show(rep)); assert.ok(!('acceptToken' in rep.body)); assert.equal(rep.body.invitationId, inv.invitationId);
  });

  it('BB-I7 approve (school_admin, current expectedVersion) -> 200 active, exactly one relationship; second approve -> 409 INVITATION_NOT_OPEN', async () => {
    setCtx('BB', 'I7');
    const r = await decide(inv.invitationId, 'approve', inv.version);
    assert.equal(r.status, 200, show(r)); assert.equal(r.body.state, 'active'); assert.ok(!('acceptToken' in r.body));
    assert.equal(await currentRelationships(AVERY, IDS.studentBob), 1);
    const again = await decide(inv.invitationId, 'approve', r.body.version);
    assert.equal(again.status, 409, show(again)); assert.equal(code(again), 'INVITATION_NOT_OPEN');
    assert.equal(await currentRelationships(AVERY, IDS.studentBob), 1);
    assert.equal(await idemLeaks(token, 'acceptToken'), 0, 'still no token at rest after accept/approve');
  });

  it('BB-I8 deny (Casey->Bob) -> 200 denied, no relationship; accept/approve after deny -> 409 INVITATION_NOT_OPEN', async () => {
    setCtx('BB', 'I8');
    const c = await createInvite(CASEY, IDS.studentBob, randomUUID());
    assert.equal(c.status, 201, show(c)); const t = c.body.acceptToken; assert.ok(t);
    const d = await decide(c.body.invitationId, 'deny', c.body.version);
    assert.equal(d.status, 200, show(d)); assert.equal(d.body.state, 'denied');
    assert.equal(await currentRelationships(CASEY, IDS.studentBob), 0);
    const a = await accept(CASEY, t);
    assert.equal(a.status, 409, show(a)); assert.equal(code(a), 'INVITATION_NOT_OPEN');
    const ap = await decide(c.body.invitationId, 'approve', d.body.version);
    assert.equal(ap.status, 409, show(ap)); assert.equal(code(ap), 'INVITATION_NOT_OPEN');
    assert.equal((await invitationRow(c.body.invitationId)).state, 'denied');
    assert.equal(await currentRelationships(CASEY, IDS.studentBob), 0);
    assert.equal(await idemLeaks(t, 'acceptToken'), 0);
  });

  it('BB-I9 expire (Casey->Alice; FIXTURE: expires_at moved into the past, no API sets it) -> accept/approve/deny 409 INVITATION_EXPIRED, state expired, no relationship', async () => {
    setCtx('BB', 'I9');
    const c = await createInvite(CASEY, IDS.studentAlice, randomUUID());
    assert.equal(c.status, 201, show(c)); const t = c.body.acceptToken;
    await obs.query(`UPDATE guardian_invitation SET expires_at = now() - interval '1 minute' WHERE id=$1`, [c.body.invitationId]);
    const a = await accept(CASEY, t);
    assert.equal(a.status, 409, show(a)); assert.equal(code(a), 'INVITATION_EXPIRED');
    const ap = await decide(c.body.invitationId, 'approve', c.body.version);
    assert.equal(ap.status, 409, show(ap)); assert.equal(code(ap), 'INVITATION_EXPIRED');
    const dn = await decide(c.body.invitationId, 'deny', c.body.version);
    assert.equal(dn.status, 409, show(dn)); assert.equal(code(dn), 'INVITATION_EXPIRED');
    const row = await invitationRow(c.body.invitationId);
    assert.equal(row.state, 'expired'); assert.equal(row.accepted_at, null, 'a 409 does not accept');
    assert.equal(await currentRelationships(CASEY, IDS.studentAlice), 0);
  });
});

describe('P2-108 BB NF-16 races over real HTTP on TCP pg', { concurrency: 1 }, () => {
  it('BB-R1 approve vs deny fired together (same expectedVersion), up to 6 rounds on Avery->Alice: exactly one 200, loser 409 frozen code, never 5xx, relationship iff approve won', async () => {
    setCtx('BB', 'R1');
    const tally = { approveWon: 0, denyWon: 0 };
    for (let round = 0; round < 6 && tally.approveWon === 0; round++) {
      const c = await createInvite(AVERY, IDS.studentAlice, randomUUID());
      assert.equal(c.status, 201, show(c));
      const [ap, dn] = await Promise.all([decide(c.body.invitationId, 'approve', c.body.version), decide(c.body.invitationId, 'deny', c.body.version)]);
      no5xx(ap, dn);
      const wins = [ap, dn].filter((r) => r.status === 200);
      assert.equal(wins.length, 1, `exactly one 200 (approve ${show(ap)} | deny ${show(dn)})`);
      const loser = ap.status === 200 ? dn : ap;
      assert.equal(loser.status, 409, show(loser));
      assert.ok(['INVITATION_NOT_OPEN', 'VERSION_CONFLICT'].includes(code(loser)), `frozen loser code, got ${code(loser)}`);
      const row = await invitationRow(c.body.invitationId);
      const rel = await currentRelationships(AVERY, IDS.studentAlice);
      if (ap.status === 200) { tally.approveWon++; assert.equal(row.state, 'active'); assert.equal(rel, 1); }
      else { tally.denyWon++; assert.equal(row.state, 'denied'); assert.equal(rel, 0); }
    }
    fs.appendFileSync(path.join(OUT, 'race-tally.txt'), `R1 ${JSON.stringify(tally)}\n`);
  });

  it('BB-R2 approve vs approve (distinct keys) fired together on Casey->Alice: exactly one 200, one 409, exactly one relationship, never 5xx', async () => {
    setCtx('BB', 'R2');
    const c = await createInvite(CASEY, IDS.studentAlice, randomUUID());
    assert.equal(c.status, 201, show(c));
    const rs = await Promise.all([decide(c.body.invitationId, 'approve', c.body.version), decide(c.body.invitationId, 'approve', c.body.version), decide(c.body.invitationId, 'approve', c.body.version)]);
    no5xx(...rs);
    assert.equal(rs.filter((r) => r.status === 200).length, 1, rs.map(show).join(' | '));
    for (const r of rs.filter((x) => x.status !== 200)) {
      assert.equal(r.status, 409, show(r));
      assert.ok(['INVITATION_NOT_OPEN', 'VERSION_CONFLICT'].includes(code(r)), `frozen loser code, got ${code(r)}`);
    }
    assert.equal(await currentRelationships(CASEY, IDS.studentAlice), 1);
    fs.appendFileSync(path.join(OUT, 'race-tally.txt'), `R2 ${rs.map((r) => `${r.status}${code(r) ? ':' + code(r) : ''}`).join(',')}\n`);
  });
});

describe('P2-108 BB delegation claimToken idempotency (real HTTP, TCP pg)', { concurrency: 1 }, () => {
  let first: Record<string, any>; let claimToken = ''; const K = randomUUID(); let body: Record<string, unknown>;

  it('BB-D1 create (Avery->Jordan) with Idempotency-Key -> 201 with claimToken', async () => {
    setCtx('BB', 'D1');
    body = { studentId: IDS.studentJordan, delegateName: 'P2-108 Synthetic Delegate', delegateContact: 'p2108-delegate@example.invalid', ...delegationWindow(), consentAcknowledged: true };
    const r = await http('POST', '/v1/delegations', { actor: AVERY, school: OAK, idem: K, body, label: 'createDelegation' });
    assert.equal(r.status, 201, show(r));
    first = r.body; claimToken = r.body.claimToken;
    assert.equal(typeof claimToken, 'string'); assert.ok(claimToken.length > 12);
  });

  it('BB-D2 same key + same body replay -> 201, same delegationId, NO claimToken, no new delegation row', async () => {
    setCtx('BB', 'D2');
    const n0 = (await obs.query(`SELECT count(*)::int n FROM delegation`)).rows[0].n;
    const r = await http('POST', '/v1/delegations', { actor: AVERY, school: OAK, idem: K, body, label: 'createDelegation replay' });
    assert.equal(r.status, 201, show(r));
    assert.equal(r.body.delegationId, first.delegationId);
    assert.ok(!('claimToken' in r.body), 'replay omits claimToken');
    assert.ok(!r.text.includes(claimToken), 'token string nowhere in the replay');
    assert.equal((await obs.query(`SELECT count(*)::int n FROM delegation`)).rows[0].n, n0);
  });

  it('BB-D3 same key + different body -> 409 IDEMPOTENCY_KEY_REUSE, nothing written', async () => {
    setCtx('BB', 'D3');
    const n0 = (await obs.query(`SELECT count(*)::int n FROM delegation`)).rows[0].n;
    const r = await http('POST', '/v1/delegations', { actor: AVERY, school: OAK, idem: K, body: { ...body, delegateName: 'P2-108 Other Delegate' }, label: 'createDelegation mismatch' });
    assert.equal(r.status, 409, show(r)); assert.equal(code(r), 'IDEMPOTENCY_KEY_REUSE');
    assert.ok(!r.text.includes(claimToken));
    assert.equal((await obs.query(`SELECT count(*)::int n FROM delegation`)).rows[0].n, n0);
  });

  it('BB-D4 NF-15: no idempotency_record row holds the plaintext claimToken or a claimToken key', async () => {
    setCtx('BB', 'D4');
    assert.equal(await idemLeaks(claimToken, 'claimToken'), 0);
    assert.ok((await idemLeaks(first.delegationId, 'delegationId')) >= 1, 'leak query self-check: finds stored values');
  });

  it('BB-D5 after the replay, the claimToken from the FIRST 201 still claims: resolve 200, approve-access 200, mint presentation 200', async () => {
    setCtx('BB', 'D5');
    const g = await http('GET', `/v1/claims/${claimToken}`, { label: 'resolveClaim' });
    assert.equal(g.status, 200, show(g));
    const ap = await http('POST', `/v1/claims/${claimToken}/approve-access`, { body: {}, label: 'approveClaimAccess' });
    assert.equal(ap.status, 200, show(ap));
    const m = await http('POST', `/v1/claims/${claimToken}/presentations`, { body: {}, label: 'mintClaimPresentation' });
    assert.equal(m.status, 200, show(m));
    assert.ok(m.body?.presentation, 'presentation issued');
  });

  it('BB-D6 replay after the claim was used still omits claimToken; still no token at rest', async () => {
    setCtx('BB', 'D6');
    const r = await http('POST', '/v1/delegations', { actor: AVERY, school: OAK, idem: K, body, label: 'createDelegation replay after claim' });
    assert.equal(r.status, 201, show(r)); assert.equal(r.body.delegationId, first.delegationId); assert.ok(!('claimToken' in r.body));
    assert.equal(await idemLeaks(claimToken, 'claimToken'), 0);
  });
});
