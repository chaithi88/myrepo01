/**
 * P2-019d smoke: loadEdgeConfig minted Bearer vs raw UUID against cloud-api inject.
 * Run: npm run smoke:signed-token -w @rideguard/edge
 * (in-process; does not require a listening cloud-api process)
 *
 * LOCAL DEMO ONLY — not OIDC. Does not close SEC-004. No G1.
 */
import assert from 'node:assert/strict';
import { mintSyntheticToken } from '@rideguard/api-client';
import {
  loadEdgeConfig,
  looksLikeCompactJwt,
  SIMULATED_SEED,
} from '../src/config.ts';
import { ObservationForwarder } from '../src/observation-forwarder.ts';
import { InMemoryEventLog } from '../src/event-log.ts';
import { simObs } from './helpers.ts';

async function main(): Promise<void> {
  const { SqliteDb } = await import('../../cloud-api/src/db/client.ts');
  const { seedSyntheticFixture } = await import('../../cloud-api/src/db/seed.ts');
  const { IDS } = await import('../../cloud-api/src/db/ids.ts');
  const { buildApp } = await import('../../cloud-api/src/app.ts');

  // Ensure default AUTH_MODE (signed-synthetic) — do not set legacy-user-id
  delete process.env.AUTH_MODE;
  delete process.env.EDGE_BEARER_TOKEN;

  const db = await SqliteDb.open({ filePath: null, seed: seedSyntheticFixture });
  const cloud = await buildApp(db);
  await cloud.ready();

  const staffToken = mintSyntheticToken(IDS.userOakRcc);

  // 1) Raw UUID Bearer → UNSIGNED_TOKEN_REJECTED
  const raw = await cloud.inject({
    method: 'GET',
    url: '/v1/me',
    headers: {
      authorization: `Bearer ${IDS.userOakRcc}`,
      'x-school-id': IDS.schoolOak,
    },
  });
  assert.equal(raw.statusCode, 401, `raw expected 401 got ${raw.statusCode}`);
  assert.equal(raw.json().code, 'UNSIGNED_TOKEN_REJECTED');
  console.log('raw_reject_ok', raw.json().code);

  // 2) loadEdgeConfig mints JWT (not raw seed)
  const config = loadEdgeConfig({
    dataDir: '/tmp/rg-edge-p2019d-smoke',
    schoolId: IDS.schoolOak,
    actorId: IDS.userOakRcc,
  });
  assert.ok(looksLikeCompactJwt(config.bearerToken), 'config.bearerToken must be JWT');
  assert.notEqual(config.bearerToken, IDS.userOakRcc);
  console.log('config_mint_ok', {
    actorId: config.actorId,
    bearerSegments: config.bearerToken.split('.').length,
  });

  const me = await cloud.inject({
    method: 'GET',
    url: '/v1/me',
    headers: {
      authorization: `Bearer ${config.bearerToken}`,
      'x-school-id': IDS.schoolOak,
    },
  });
  assert.equal(me.statusCode, 200, `minted /v1/me expected 200 got ${me.statusCode} ${me.body}`);
  console.log('minted_me_ok', me.json());

  // 3) Session + POST /v1/observations with minted forwarder Bearer
  const sessionRes = await cloud.inject({
    method: 'POST',
    url: '/v1/sessions',
    headers: {
      authorization: `Bearer ${staffToken}`,
      'x-school-id': IDS.schoolOak,
      'idempotency-key': 'edge-p2019d-smoke-sess',
      'content-type': 'application/json',
    },
    payload: {
      schoolId: IDS.schoolOak,
      schoolDate: '2026-09-17',
      mode: 'STANDARD',
      policyRevision: 1,
    },
  });
  assert.equal(sessionRes.statusCode, 201);
  const sessionId = sessionRes.json().sessionId as string;
  await cloud.inject({
    method: 'POST',
    url: `/v1/sessions/${sessionId}/start`,
    headers: {
      authorization: `Bearer ${staffToken}`,
      'x-school-id': IDS.schoolOak,
      'idempotency-key': 'edge-p2019d-smoke-start',
      'content-type': 'application/json',
    },
    payload: { expectedVersion: 1 },
  });

  const log = new InMemoryEventLog();
  const entry = log.persist(
    simObs({
      deviceId: 'sim-edge-smoke',
      deviceSequence: 7,
      laneId: 'L1',
      observationType: 'lpr',
      plateNormalized: 'SYN001',
      observedAt: '2026-09-17T16:05:00.000Z',
    }),
    false,
  );
  const forwarder = new ObservationForwarder({
    baseUrl: 'http://cloud-inject.local',
    schoolId: IDS.schoolOak,
    sessionId,
    bearerToken: config.bearerToken,
    log,
    fetchFn: async (url, init) => {
      const path = new URL(String(url)).pathname;
      const res = await cloud.inject({
        method: 'POST',
        url: path,
        headers: init?.headers as Record<string, string>,
        payload: JSON.parse(String(init?.body)),
      });
      return new Response(res.body, {
        status: res.statusCode,
        headers: { 'content-type': 'application/json' },
      });
    },
  });
  const fwd = await forwarder.forwardLogged(entry);
  assert.equal(fwd.ok, true, `forward failed: ${JSON.stringify(fwd)}`);
  console.log('observation_forward_ok', fwd);
  console.log('EDGE_SIGNED_TOKEN_SMOKE_OK');

  await cloud.close();
  db.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
