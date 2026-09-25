/**
 * TASK-P2-018 / SEC-003 — Signed synthetic auth tokens (local hardening).
 * Does NOT close SEC-003 for networked/pilot. No G1. ADR-006 remains proposed.
 */
import { describe, it, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { openCloudDb, type DbClient } from '../src/db/client.js';
import { seedSyntheticFixture } from '../src/db/seed.js';
import { IDS } from '../src/db/ids.js';
import { buildApp } from '../src/app.js';
import {
  INSECURE_DEFAULT_SYNTHETIC_HMAC_SECRET,
  mintSyntheticToken,
} from '../src/auth/syntheticToken.js';
import { authHeaders, mintTestToken } from './helpers/authHeaders.js';
import type { FastifyInstance } from 'fastify';

let db: DbClient;
let app: FastifyInstance;

const envKeys = ['AUTH_MODE', 'SYNTHETIC_AUTH_HMAC_SECRET', 'SYNTHETIC_AUTH_AUD', 'SYNTHETIC_AUTH_TTL_SEC'];
const prevEnv: Record<string, string | undefined> = {};

function stashEnv() {
  for (const k of envKeys) prevEnv[k] = process.env[k];
}
function restoreEnv() {
  for (const k of envKeys) {
    if (prevEnv[k] === undefined) delete process.env[k];
    else process.env[k] = prevEnv[k];
  }
}

before(async () => {
  stashEnv();
  delete process.env.AUTH_MODE; // default signed-synthetic
  delete process.env.SYNTHETIC_AUTH_HMAC_SECRET;
  delete process.env.SYNTHETIC_AUTH_AUD;
  db = await openCloudDb({ filePath: null, seed: seedSyntheticFixture });
  app = await buildApp(db);
  await app.ready();
});

after(async () => {
  await app.close();
  await db.close();
  restoreEnv();
});

beforeEach(() => {
  stashEnv();
  delete process.env.AUTH_MODE;
  delete process.env.SYNTHETIC_AUTH_HMAC_SECRET;
  delete process.env.SYNTHETIC_AUTH_AUD;
});

afterEach(() => {
  restoreEnv();
});

describe('P2-018 signed synthetic auth (SEC-003 local)', () => {
  it('rejects raw user-id Bearer with UNSIGNED_TOKEN_REJECTED', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/v1/me',
      headers: {
        authorization: `Bearer ${IDS.userOakRcc}`,
        'x-school-id': IDS.schoolOak,
      },
    });
    assert.equal(res.statusCode, 401);
    assert.equal(res.json().code, 'UNSIGNED_TOKEN_REJECTED');
  });

  it('accepts valid signed synthetic token', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/v1/me',
      headers: authHeaders(IDS.userOakRcc, IDS.schoolOak),
    });
    assert.equal(res.statusCode, 200, res.body);
    assert.equal(res.json().actorId, IDS.userOakRcc);
  });

  it('rejects expired signed token', async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const token = mintSyntheticToken(IDS.userOakRcc, {
      nowSec: nowSec - 120,
      ttlSec: 60, // expired 60s ago
    });
    const res = await app.inject({
      method: 'GET',
      url: '/v1/me',
      headers: {
        authorization: `Bearer ${token}`,
        'x-school-id': IDS.schoolOak,
      },
    });
    assert.equal(res.statusCode, 401);
    assert.equal(res.json().code, 'INVALID_TOKEN');
    assert.match(res.json().message, /expired/i);
  });

  it('rejects wrong audience', async () => {
    const token = mintSyntheticToken(IDS.userOakRcc, { aud: 'wrong-audience' });
    const res = await app.inject({
      method: 'GET',
      url: '/v1/me',
      headers: {
        authorization: `Bearer ${token}`,
        'x-school-id': IDS.schoolOak,
      },
    });
    assert.equal(res.statusCode, 401);
    assert.equal(res.json().code, 'INVALID_TOKEN');
    assert.match(res.json().message, /audience/i);
  });

  it('rejects tampered signature', async () => {
    const token = mintTestToken(IDS.userOakRcc);
    const parts = token.split('.');
    // Flip first signature char (last-char a↔b can be base64url-padding-equivalent).
    const sig = parts[2];
    const flipped = (sig[0] === 'A' ? 'B' : 'A') + sig.slice(1);
    const tampered = `${parts[0]}.${parts[1]}.${flipped}`;
    const res = await app.inject({
      method: 'GET',
      url: '/v1/me',
      headers: {
        authorization: `Bearer ${tampered}`,
        'x-school-id': IDS.schoolOak,
      },
    });
    assert.equal(res.statusCode, 401);
    assert.equal(res.json().code, 'INVALID_TOKEN');
  });

  it('rejects token signed with wrong secret', async () => {
    const token = mintSyntheticToken(IDS.userOakRcc, {
      secret: 'totally-different-secret',
    });
    // verify path uses default insecure secret
    assert.equal(
      process.env.SYNTHETIC_AUTH_HMAC_SECRET ?? INSECURE_DEFAULT_SYNTHETIC_HMAC_SECRET,
      INSECURE_DEFAULT_SYNTHETIC_HMAC_SECRET,
    );
    const res = await app.inject({
      method: 'GET',
      url: '/v1/me',
      headers: {
        authorization: `Bearer ${token}`,
        'x-school-id': IDS.schoolOak,
      },
    });
    assert.equal(res.statusCode, 401);
    assert.equal(res.json().code, 'INVALID_TOKEN');
  });

  it('legacy-user-id mode accepts raw id when explicitly opted in', async () => {
    process.env.AUTH_MODE = 'legacy-user-id';
    const res = await app.inject({
      method: 'GET',
      url: '/v1/me',
      headers: {
        authorization: `Bearer ${IDS.userOakRcc}`,
        'x-school-id': IDS.schoolOak,
      },
    });
    assert.equal(res.statusCode, 200, res.body);
    assert.equal(res.json().actorId, IDS.userOakRcc);
  });
});
