/**
 * TASK-P2-012 / SEC-014 — Claims public route rate-limit + possession gate.
 * Synthetic only. No G1.
 */
import { describe, it, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import { seedSyntheticFixture } from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import { claimsRateLimiter } from '../src/util/claimsRateLimit.js';
import type { FastifyInstance } from 'fastify';

let db: DbClient;
let app: FastifyInstance;

const prevEnv: Record<string, string | undefined> = {};

function stashEnv(keys: string[]) {
  for (const k of keys) prevEnv[k] = process.env[k];
}

function restoreEnv(keys: string[]) {
  for (const k of keys) {
    if (prevEnv[k] === undefined) delete process.env[k];
    else process.env[k] = prevEnv[k];
  }
}

before(async () => {
  db = await openCloudDb({
    filePath: null,
    seed: seedSyntheticFixture,
  });
  app = await buildApp(db);
  await app.ready();
});

after(async () => {
  await app.close();
  await db.close();
});

describe('P2-012 claims rate-limit', () => {
  const envKeys = [
    'CLAIMS_RATE_LIMIT_WINDOW_MS',
    'CLAIMS_RATE_LIMIT_MAX_PER_CLAIM',
    'CLAIMS_RATE_LIMIT_MAX_PER_IP',
    'CLAIMS_RATE_LIMIT_DISABLED',
  ];

  beforeEach(() => {
    stashEnv(envKeys);
    claimsRateLimiter.reset();
    claimsRateLimiter.resetClock();
    process.env.CLAIMS_RATE_LIMIT_WINDOW_MS = '1000';
    process.env.CLAIMS_RATE_LIMIT_MAX_PER_CLAIM = '3';
    process.env.CLAIMS_RATE_LIMIT_MAX_PER_IP = '100';
    delete process.env.CLAIMS_RATE_LIMIT_DISABLED;
  });

  afterEach(() => {
    claimsRateLimiter.reset();
    claimsRateLimiter.resetClock();
    restoreEnv(envKeys);
  });

  it('burst resolve → 429 RATE_LIMITED with Retry-After; recovers after window', async () => {
    const claim = IDS.claimTokenJordanLive;
    const url = `/v1/claims/${encodeURIComponent(claim)}`;

    let fakeNow = 1_000_000;
    claimsRateLimiter.setNow(() => fakeNow);

    for (let i = 0; i < 3; i++) {
      const res = await app.inject({ method: 'GET', url });
      assert.equal(res.statusCode, 200, `hit ${i}: ${res.body}`);
    }

    const limited = await app.inject({ method: 'GET', url });
    assert.equal(limited.statusCode, 429, limited.body);
    const body = limited.json() as { code: string; message: string };
    assert.equal(body.code, 'RATE_LIMITED');
    assert.match(body.message, /rate|limited|retry/i);
    const retryAfter = limited.headers['retry-after'];
    assert.ok(retryAfter, 'Retry-After header required');
    assert.ok(Number(retryAfter) >= 1);

    // Advance past window → bucket recovers
    fakeNow += 1_001;
    const recovered = await app.inject({ method: 'GET', url });
    assert.equal(recovered.statusCode, 200, recovered.body);
    assert.equal(recovered.json().outcome, 'eligible');
  });

  it('per-IP limit trips independently of claim key', async () => {
    process.env.CLAIMS_RATE_LIMIT_MAX_PER_CLAIM = '100';
    process.env.CLAIMS_RATE_LIMIT_MAX_PER_IP = '2';
    process.env.CLAIMS_RATE_LIMIT_WINDOW_MS = '5000';
    claimsRateLimiter.reset();

    let fakeNow = 2_000_000;
    claimsRateLimiter.setNow(() => fakeNow);

    const a = await app.inject({
      method: 'GET',
      url: `/v1/claims/${encodeURIComponent(IDS.claimTokenJordanLive)}`,
    });
    assert.equal(a.statusCode, 200, a.body);

    const b = await app.inject({
      method: 'GET',
      url: '/v1/claims/other-probe-token-xyz',
    });
    assert.equal(b.statusCode, 200, b.body);

    const limited = await app.inject({
      method: 'GET',
      url: `/v1/claims/${encodeURIComponent(IDS.claimTokenJordanLive)}`,
    });
    assert.equal(limited.statusCode, 429, limited.body);
    assert.equal(limited.json().code, 'RATE_LIMITED');
    assert.match(String(limited.json().message), /ip/i);
  });
});

describe('P2-012 possession-before-mint', () => {
  beforeEach(() => {
    claimsRateLimiter.reset();
    // Generous limits so this suite is not flaky under shared process limiter.
    process.env.CLAIMS_RATE_LIMIT_MAX_PER_CLAIM = '200';
    process.env.CLAIMS_RATE_LIMIT_MAX_PER_IP = '200';
  });

  it('approve then mint succeeds; renew after approve+mint succeeds', async () => {
    await db.run(`UPDATE delegation_claim SET access_approved_at = NULL WHERE id = ?`, [
      IDS.claimJordanLive,
    ]);

    const denied = await app.inject({
      method: 'POST',
      url: `/v1/claims/${encodeURIComponent(IDS.claimTokenJordanLive)}/presentations`,
      headers: { 'content-type': 'application/json' },
      payload: {},
    });
    assert.equal(denied.statusCode, 403);
    assert.equal(denied.json().code, 'ACCESS_NOT_APPROVED');

    const approve = await app.inject({
      method: 'POST',
      url: `/v1/claims/${encodeURIComponent(IDS.claimTokenJordanLive)}/approve-access`,
    });
    assert.equal(approve.statusCode, 200);
    assert.equal(approve.json().accessApproved, true);

    const mint = await app.inject({
      method: 'POST',
      url: `/v1/claims/${encodeURIComponent(IDS.claimTokenJordanLive)}/presentations`,
      headers: { 'content-type': 'application/json' },
      payload: {},
    });
    assert.equal(mint.statusCode, 200, mint.body);
    const minted = mint.json() as {
      presentation: { opaqueToken: string; mockMint: boolean } | null;
    };
    assert.ok(minted.presentation);
    assert.equal(minted.presentation!.mockMint, false);

    const renew = await app.inject({
      method: 'POST',
      url: `/v1/claims/${encodeURIComponent(IDS.claimTokenJordanLive)}/presentations/renew`,
      headers: { 'content-type': 'application/json' },
      payload: { previousOpaque: minted.presentation!.opaqueToken },
    });
    assert.equal(renew.statusCode, 200, renew.body);
    assert.ok(renew.json().presentation);
    assert.notEqual(
      renew.json().presentation.opaqueToken,
      minted.presentation!.opaqueToken,
    );
  });
});
