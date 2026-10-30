/**
 * TASK-P2-095d — Backend P2-105b: POST /v1/delegations returns claimToken only on the first 201;
 * a replay with the same Idempotency-Key returns the delegation without it.
 * Parent-web shows the claim link from the first 201 only, shows an explicit "not shown again"
 * state on a replay, and never substitutes a seeded/fabricated token.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, describe, it } from 'node:test';
import { CloudGuardianApi } from '../src/api/cloudClient';
import { SEED_IDS } from '../src/api/demoActors';
import { CLAIM_NOT_RETURNED_INFO, claimLinkFromCreate } from '../src/lib/claimLink';

const DELEG = '7d1f5a3e-0000-4000-8000-0000000095d0';
const TOKEN = 'synth-claim-p2095d-first-201';
const base = {
  delegationId: DELEG,
  tenantId: 't',
  schoolId: SEED_IDS.schoolOak,
  studentId: SEED_IDS.studentJordan,
  schoolDate: '2026-10-30',
  windowStart: '2026-10-30T17:54:00.000Z',
  windowEnd: '2026-10-30T22:54:00.000Z',
  delegateName: 'P2095d Delegate (synthetic)',
  state: 'active',
  parentStatus: 'completed',
  authorizationRevision: 1,
  version: 1,
  createdAt: '2026-10-30T18:54:00.000Z',
  consumptionReleaseCommitId: null,
  claimExpiresAt: '2026-10-30T22:54:00.000Z',
};
const input = {
  studentId: SEED_IDS.studentJordan,
  schoolDate: '2026-10-30',
  windowStart: base.windowStart,
  windowEnd: base.windowEnd,
  delegateName: base.delegateName,
  delegateContact: '+15555550950',
  consentAcknowledged: true,
};

describe('claimLinkFromCreate', () => {
  it('first 201 with claimToken → issued opaque /d/ path', () => {
    const l = claimLinkFromCreate({ claimToken: TOKEN });
    assert.deepEqual(l, { kind: 'issued', claimToken: TOKEN, path: `/d/${TOKEN}` });
  });
  it('replay without claimToken (absent / null / "" / whitespace) → not-returned, never an empty /d/ path', () => {
    for (const c of [{}, { claimToken: null }, { claimToken: '' }, { claimToken: '   ' }, null, undefined]) {
      const l = claimLinkFromCreate(c as never);
      assert.deepEqual(l, { kind: 'not-returned' }, JSON.stringify(c));
      assert.equal('path' in l, false);
    }
  });
  it('not-returned guidance is honest: no seeded-claim suggestion, tells the guardian to revoke + recreate', () => {
    assert.doesNotMatch(CLAIM_NOT_RETURNED_INFO, /seed|Jordan/i);
    assert.match(CLAIM_NOT_RETURNED_INFO, /only once/);
    assert.match(CLAIM_NOT_RETURNED_INFO, /revoke/);
  });
});

describe('CloudGuardianApi.createDelegation first 201 vs replay', () => {
  const original = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = original;
  });

  it('takes claimToken only from the first 201; the replay (same key) has none and nothing is fabricated', async () => {
    const keys: Array<string | null> = [];
    let n = 0;
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      keys.push(new Headers(init?.headers).get('Idempotency-Key'));
      n += 1;
      // P2-105b server: first 201 carries the plaintext token; the replay is also 201 but omits it.
      const body = n === 1 ? { ...base, claimToken: TOKEN } : { ...base };
      return new Response(JSON.stringify(body), { status: 201, headers: { 'Content-Type': 'application/json' } });
    }) as typeof fetch;
    const api = new CloudGuardianApi({ baseUrl: 'http://127.0.0.1:1', actorId: SEED_IDS.guardianAvery, schoolId: SEED_IDS.schoolOak, schoolDate: null, bearerToken: 'synthetic-test' });
    const first = await api.createDelegation(input, { idempotencyKey: 'deleg-create-p2095d' });
    const replay = await api.createDelegation(input, { idempotencyKey: 'deleg-create-p2095d' });
    assert.deepEqual(keys, ['deleg-create-p2095d', 'deleg-create-p2095d']);
    assert.equal(first.claimToken, TOKEN);
    assert.deepEqual(claimLinkFromCreate(first), { kind: 'issued', claimToken: TOKEN, path: `/d/${TOKEN}` });
    assert.equal(replay.delegationId, first.delegationId);
    assert.equal(replay.claimToken, undefined);
    assert.equal(replay.demoClaimToken, null);
    for (const v of [replay.claimToken, replay.demoClaimToken]) {
      assert.notEqual(v, SEED_IDS.claimTokenJordanLive);
      assert.notEqual(v, TOKEN);
    }
    assert.deepEqual(claimLinkFromCreate(replay), { kind: 'not-returned' });
  });

  it('an empty-string claimToken is not turned into a token', async () => {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ ...base, claimToken: '' }), { status: 201 })) as typeof fetch;
    const api = new CloudGuardianApi({ baseUrl: 'http://127.0.0.1:1', actorId: SEED_IDS.guardianAvery, schoolId: SEED_IDS.schoolOak, schoolDate: null, bearerToken: 'synthetic-test' });
    const r = await api.createDelegation(input, { idempotencyKey: 'k' });
    assert.equal(r.demoClaimToken, null);
    assert.deepEqual(claimLinkFromCreate(r), { kind: 'not-returned' });
  });
});

describe('DelegationPanel source wiring', () => {
  const src = readFileSync(new URL('../src/components/DelegationPanel.tsx', import.meta.url), 'utf8');
  it('create path uses claimLinkFromCreate only — no demoClaimToken/seed fallback, explicit unavailable state', () => {
    const onCreate = src.slice(src.indexOf('async function onCreate'), src.indexOf('async function onRevoke'));
    assert.match(onCreate, /claimLinkFromCreate\(created\)/);
    assert.doesNotMatch(onCreate, /demoClaimToken|SEED_IDS|claimTokenJordanLive|seeded Jordan/);
    assert.match(src, /data-testid="deleg-claim-unavailable"/);
    assert.match(src, /lastClaim\?\.kind === 'issued'/);
  });
});
