/**
 * SIMULATED Fastify edge HTTP + optional cloud-api inject (W1-007 / P2-019d).
 */
import assert from 'node:assert/strict';
import { describe, it, afterEach } from 'node:test';
import { existsSync, rmSync } from 'node:fs';
import { mintSyntheticToken } from '@rideguard/api-client';
import { DurableEventLog } from '../src/durable-event-log.ts';
import { ObservationPipeline } from '../src/observation-pipeline.ts';
import { ObservationForwarder } from '../src/observation-forwarder.ts';
import { buildEdgeHttpApp } from '../src/http-server.ts';
import { loadEdgeConfig, SIMULATED_SEED, looksLikeCompactJwt } from '../src/config.ts';
import { assertBearerIsSignedJwt, simObs, tempDataDir } from './helpers.ts';

const dirs: string[] = [];

afterEach(() => {
  for (const d of dirs.splice(0)) {
    if (existsSync(d)) rmSync(d, { recursive: true, force: true });
  }
});

describe('Edge Fastify HTTP (SIMULATED)', () => {
  it('GET /health includes storage/inhibit and simulationMode', async () => {
    const dataDir = tempDataDir();
    dirs.push(dataDir);
    const config = loadEdgeConfig({ dataDir, sessionId: '' });
    const log = new DurableEventLog({ dataDir });
    const pipeline = new ObservationPipeline(log);
    const app = await buildEdgeHttpApp({ config, pipeline, log });
    await app.ready();
    const res = await app.inject({ method: 'GET', url: '/health' });
    assert.equal(res.statusCode, 200);
    const body = res.json();
    assert.equal(body.simulationMode, true);
    assert.equal(body.service, 'edge');
    assert.equal(typeof body.inhibitCritical, 'boolean');
    assert.ok(body.storage);
    assert.equal(body.storage.inhibitCritical, false);
    await app.close();
  });

  it('POST /v1/local/observations persists then forwards with mocked fetch', async () => {
    const dataDir = tempDataDir();
    dirs.push(dataDir);
    const config = loadEdgeConfig({
      dataDir,
      sessionId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      schoolId: SIMULATED_SEED.schoolOak,
      // omit bearerToken — loadEdgeConfig mints for EDGE_ACTOR_ID / userOakRcc
    });
    assert.ok(looksLikeCompactJwt(config.bearerToken));
    assert.notEqual(config.bearerToken, SIMULATED_SEED.userOakRcc);
    const log = new DurableEventLog({ dataDir });
    const pipeline = new ObservationPipeline(log);
    let forwarded = 0;
    let authHeader = '';
    const forwarder = new ObservationForwarder({
      baseUrl: 'http://127.0.0.1:4000',
      schoolId: config.schoolId,
      sessionId: config.sessionId,
      bearerToken: config.bearerToken,
      log,
      fetchFn: async (_url, init) => {
        forwarded += 1;
        authHeader = (init?.headers as Record<string, string>)?.authorization ?? '';
        return new Response(JSON.stringify({ receiptId: 'local-r', duplicate: false }), {
          status: 202,
        });
      },
    });
    const app = await buildEdgeHttpApp({ config, pipeline, log, forwarder });
    await app.ready();

    const obs = simObs({
      deviceId: 'sim-rfid-http',
      deviceSequence: 10,
      laneId: 'L1',
      observationType: 'rfid',
      credentialRef: 'TAG-HTTP',
    });
    const res = await app.inject({
      method: 'POST',
      url: '/v1/local/observations',
      payload: obs,
    });
    assert.equal(res.statusCode, 202);
    const body = res.json();
    assert.equal(body.simulationMode, true);
    assert.equal(body.accepted, 1);
    assert.equal(forwarded, 1);
    assert.equal(body.forward[0].ok, true);
    assert.equal(log.accepted().length, 1);
    assert.equal(log.pendingForwardEventIds().length, 0);
    assertBearerIsSignedJwt(authHeader, SIMULATED_SEED.userOakRcc);
    await app.close();
  });

  it('POST returns 503 when storage inhibits critical accepts', async () => {
    const dataDir = tempDataDir();
    dirs.push(dataDir);
    const config = loadEdgeConfig({ dataDir });
    const log = new DurableEventLog({
      dataDir,
      journalMaxBytes: 10 * 1024 * 1024,
      queueMaxPending: 1,
    });
    // Fill pending forward queue to inhibit; use RFID with distinct credentials
    // so identity-window dedupe does not mask the inhibit path.
    log.persist(
      simObs({
        deviceId: 'sim-rfid-inhibit',
        deviceSequence: 1,
        laneId: 'L1',
        observationType: 'rfid',
        credentialRef: 'TAG-A',
      }),
      false,
    );
    const pipeline = new ObservationPipeline(log);
    const app = await buildEdgeHttpApp({ config, pipeline, log });
    await app.ready();
    const res = await app.inject({
      method: 'POST',
      url: '/v1/local/observations',
      payload: simObs({
        deviceId: 'sim-rfid-inhibit',
        deviceSequence: 2,
        laneId: 'L1',
        observationType: 'rfid',
        credentialRef: 'TAG-B',
      }),
    });
    assert.equal(res.statusCode, 503);
    assert.equal(res.json().code, 'CRITICAL_STORAGE_INHIBIT');
    await app.close();
  });
});

describe('Edge → cloud-api in-process inject (SIMULATED / P2-019d)', () => {
  it('forwards observation to real cloud-api buildApp when available', async () => {
    // Soft import — cloud-api is a sibling workspace; do not edit it
    const { SqliteDb } = await import('../../cloud-api/src/db/client.ts');
    const { seedSyntheticFixture } = await import('../../cloud-api/src/db/seed.ts');
    const { IDS } = await import('../../cloud-api/src/db/ids.ts');
    const { buildApp } = await import('../../cloud-api/src/app.ts');

    const db = await SqliteDb.open({ filePath: null, seed: seedSyntheticFixture });
    const cloud = await buildApp(db);
    await cloud.ready();

    // Minted Bearer required under default AUTH_MODE=signed-synthetic
    const staffToken = mintSyntheticToken(IDS.userOakRcc);
    assert.ok(looksLikeCompactJwt(staffToken));

    const sessionRes = await cloud.inject({
      method: 'POST',
      url: '/v1/sessions',
      headers: {
        authorization: `Bearer ${staffToken}`,
        'x-school-id': IDS.schoolOak,
        'idempotency-key': 'edge-w1-007-sess',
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
        'idempotency-key': 'edge-w1-007-start',
        'content-type': 'application/json',
      },
      payload: { expectedVersion: 1 },
    });

    // Negative: raw UUID Bearer → UNSIGNED_TOKEN_REJECTED
    const rawReject = await cloud.inject({
      method: 'POST',
      url: '/v1/observations',
      headers: {
        authorization: `Bearer ${IDS.userOakRcc}`,
        'x-school-id': IDS.schoolOak,
        'x-session-id': sessionId,
        'idempotency-key': 'edge-p2019d-raw-reject',
        'content-type': 'application/json',
      },
      payload: {
        sessionId,
        deviceId: 'sim-edge-raw',
        deviceSequence: 1,
        observedAt: '2026-09-17T16:00:00.000Z',
        laneId: 'L1',
        observationType: 'lpr',
        plateNormalized: 'SYN001',
        simulationMode: true,
      },
    });
    assert.equal(rawReject.statusCode, 401);
    assert.equal(rawReject.json().code, 'UNSIGNED_TOKEN_REJECTED');

    const dataDir = tempDataDir();
    dirs.push(dataDir);
    const config = loadEdgeConfig({
      dataDir,
      sessionId,
      schoolId: IDS.schoolOak,
      actorId: IDS.userOakRcc,
      // no bearerToken override — mint via loadEdgeConfig
    });
    assert.ok(looksLikeCompactJwt(config.bearerToken));
    assert.notEqual(config.bearerToken, IDS.userOakRcc);

    const log = new DurableEventLog({ dataDir });
    const pipeline = new ObservationPipeline(log);
    let forwardedAuth = '';
    const forwarder = new ObservationForwarder({
      baseUrl: 'http://cloud-inject.local',
      schoolId: IDS.schoolOak,
      sessionId,
      bearerToken: config.bearerToken,
      log,
      fetchFn: async (url, init) => {
        const path = new URL(String(url)).pathname;
        const headers = init?.headers as Record<string, string>;
        forwardedAuth = headers?.authorization ?? '';
        const res = await cloud.inject({
          method: 'POST',
          url: path,
          headers,
          payload: JSON.parse(String(init?.body)),
        });
        return new Response(res.body, {
          status: res.statusCode,
          headers: { 'content-type': 'application/json' },
        });
      },
    });

    const app = await buildEdgeHttpApp({ config, pipeline, log, forwarder });
    await app.ready();

    const obs = simObs({
      deviceId: 'sim-edge-cloud',
      deviceSequence: 42,
      laneId: 'L1',
      observationType: 'lpr',
      plateNormalized: 'SYN001',
      observedAt: '2026-09-17T16:00:00.000Z',
    });
    const res = await app.inject({
      method: 'POST',
      url: '/v1/local/observations',
      payload: obs,
    });
    assert.equal(res.statusCode, 202);
    assert.equal(res.json().forward[0].ok, true);
    assertBearerIsSignedJwt(forwardedAuth, IDS.userOakRcc);

    // Duplicate forward via same idempotency / device sequence
    const res2 = await app.inject({
      method: 'POST',
      url: '/v1/local/observations',
      payload: obs,
    });
    assert.equal(res2.statusCode, 202);
    assert.equal(res2.json().duplicates, 1);
    assert.equal(res2.json().forward.length, 0, 'local duplicate not re-forwarded');

    await app.close();
    await cloud.close();
    db.close();
  });
});
