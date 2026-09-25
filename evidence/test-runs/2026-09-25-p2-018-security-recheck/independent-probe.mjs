/**
 * Independent SEC-003 / P2-018 probe (Security re-check). Synthetic fixture only.
 * Verifies: raw reject, expired, wrong aud, wrong secret, tampered, valid accept + membership.
 * Does NOT claim networked/OIDC/MFA readiness. ADR-006 remains proposed.
 */
import assert from 'node:assert/strict';
import { openCloudDb } from '../../../services/cloud-api/src/db/client.ts';
import { seedSyntheticFixture } from '../../../services/cloud-api/src/db/seed.ts';
import { IDS } from '../../../services/cloud-api/src/db/ids.ts';
import { buildApp } from '../../../services/cloud-api/src/app.ts';
import {
  INSECURE_DEFAULT_SYNTHETIC_HMAC_SECRET,
  mintSyntheticToken,
} from '../../../services/cloud-api/src/auth/syntheticToken.ts';

const results = [];
function pass(name) {
  results.push({ name, ok: true });
  console.log(`PASS  ${name}`);
}
function fail(name, err) {
  results.push({ name, ok: false, err: String(err) });
  console.error(`FAIL  ${name}: ${err}`);
}

// Ensure default signed-synthetic mode
delete process.env.AUTH_MODE;
delete process.env.SYNTHETIC_AUTH_HMAC_SECRET;
delete process.env.SYNTHETIC_AUTH_AUD;

const db = await openCloudDb({ filePath: null, seed: seedSyntheticFixture });
const app = await buildApp(db);
await app.ready();

try {
  // 1. Raw user-id Bearer → UNSIGNED_TOKEN_REJECTED
  {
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
    pass('raw Bearer user-id → UNSIGNED_TOKEN_REJECTED');
  }

  // 2. Expired → INVALID_TOKEN
  {
    const nowSec = Math.floor(Date.now() / 1000);
    const token = mintSyntheticToken(IDS.userOakRcc, { nowSec: nowSec - 120, ttlSec: 60 });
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
    assert.match(String(res.json().message), /expired/i);
    pass('expired signed token → INVALID_TOKEN');
  }

  // 3. Wrong aud → INVALID_TOKEN
  {
    const token = mintSyntheticToken(IDS.userOakRcc, { aud: 'not-rideguard-local' });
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
    assert.match(String(res.json().message), /audience/i);
    pass('wrong aud → INVALID_TOKEN');
  }

  // 4. Wrong secret → INVALID_TOKEN
  {
    const token = mintSyntheticToken(IDS.userOakRcc, { secret: 'wrong-secret-for-probe' });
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
    pass('wrong HMAC secret → INVALID_TOKEN');
  }

  // 5. Tampered signature → INVALID_TOKEN
  {
    const token = mintSyntheticToken(IDS.userOakRcc);
    const parts = token.split('.');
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
    pass('tampered signature → INVALID_TOKEN');
  }

  // 6. Valid signed token accepted; actorId = sub; membership resolved
  {
    const token = mintSyntheticToken(IDS.userOakRcc);
    const parts = token.split('.');
    assert.equal(parts.length, 3);
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    assert.equal(payload.sub, IDS.userOakRcc);
    assert.equal(payload.aud, 'rideguard-local');
    assert.equal(payload.syn, true);
    assert.ok(Number.isFinite(payload.exp));
    assert.ok(Number.isFinite(payload.iat));
    const res = await app.inject({
      method: 'GET',
      url: '/v1/me',
      headers: {
        authorization: `Bearer ${token}`,
        'x-school-id': IDS.schoolOak,
      },
    });
    assert.equal(res.statusCode, 200, res.body);
    const body = res.json();
    assert.equal(body.actorId, IDS.userOakRcc);
    assert.ok(Array.isArray(body.memberships) && body.memberships.length >= 1);
    assert.equal(body.memberships[0].schoolId, IDS.schoolOak);
    pass('valid HS256 JWT accepted; sub → actorId + membership');
  }

  // 7. Cross-school membership still required after verified sub
  {
    const token = mintSyntheticToken(IDS.userOakRcc);
    const res = await app.inject({
      method: 'GET',
      url: '/v1/me',
      headers: {
        authorization: `Bearer ${token}`,
        'x-school-id': IDS.schoolPine,
      },
    });
    assert.equal(res.statusCode, 403);
    assert.equal(res.json().code, 'CROSS_SCHOOL_DENIED');
    pass('verified sub without membership → CROSS_SCHOOL_DENIED');
  }

  // 8. legacy-user-id opt-in still accepts raw (emergency residual)
  {
    process.env.AUTH_MODE = 'legacy-user-id';
    const res = await app.inject({
      method: 'GET',
      url: '/v1/me',
      headers: {
        authorization: `Bearer ${IDS.userOakRcc}`,
        'x-school-id': IDS.schoolOak,
      },
    });
    delete process.env.AUTH_MODE;
    assert.equal(res.statusCode, 200, res.body);
    pass('AUTH_MODE=legacy-user-id opt-in accepts raw id (emergency residual)');
  }
} catch (e) {
  fail('probe-fatal', e);
  console.error(e);
} finally {
  await app.close();
  await db.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\nSUMMARY: ${results.filter((r) => r.ok).length}/${results.length} pass`);
if (failed.length) {
  process.exitCode = 1;
}
