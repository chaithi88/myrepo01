/**
 * SIMULATED observation forwarder tests (W1-007 / P2-019d signed Bearer).
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mintSyntheticToken } from '@rideguard/api-client';
import { InMemoryEventLog } from '../src/event-log.ts';
import { ObservationForwarder } from '../src/observation-forwarder.ts';
import { SIMULATED_SEED } from '../src/config.ts';
import { assertBearerIsSignedJwt, simObs } from './helpers.ts';

const SCHOOL = '22222222-2222-4222-8222-222222222201';
const SESSION = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ACTOR = SIMULATED_SEED.userOakRcc;
const BEARER = mintSyntheticToken(ACTOR);

describe('ObservationForwarder (SIMULATED)', () => {
  it('maps NormalizedObservation → ObservationRequest and succeeds on 202', async () => {
    const log = new InMemoryEventLog();
    const obs = simObs({
      deviceId: 'sim-lpr-1',
      deviceSequence: 3,
      laneId: 'L1',
      observationType: 'lpr',
      plateNormalized: 'SYN001',
    });
    const entry = log.persist(obs, false);

    let seenHeaders: HeadersInit | undefined;
    let seenBody: unknown;
    const forwarder = new ObservationForwarder({
      baseUrl: 'http://127.0.0.1:4000',
      schoolId: SCHOOL,
      sessionId: SESSION,
      bearerToken: BEARER,
      log,
      fetchFn: async (_url, init) => {
        seenHeaders = init?.headers;
        seenBody = JSON.parse(String(init?.body));
        return new Response(JSON.stringify({ receiptId: 'r1', duplicate: false, visitId: null }), {
          status: 202,
          headers: { 'content-type': 'application/json' },
        });
      },
    });

    const result = await forwarder.forwardLogged(entry);
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.duplicateReceipt, false);
      assert.equal(result.receiptId, 'r1');
    }
    assert.equal(log.pendingForwardEventIds().length, 0);

    const h = seenHeaders as Record<string, string>;
    assertBearerIsSignedJwt(h['authorization'], ACTOR);
    assert.equal(h['authorization'], `Bearer ${BEARER}`);
    assert.equal(h['x-school-id'], SCHOOL);
    assert.equal(h['x-session-id'], SESSION);
    assert.equal(h['idempotency-key'], 'edge-obs:sim-lpr-1:3');
    assert.equal((seenBody as { sessionId: string }).sessionId, SESSION);
    assert.equal((seenBody as { deviceId: string }).deviceId, 'sim-lpr-1');
    assert.equal((seenBody as { deviceSequence: number }).deviceSequence, 3);
    assert.equal((seenBody as { plateNormalized: string }).plateNormalized, 'SYN001');
    assert.equal((seenBody as { simulationMode: boolean }).simulationMode, true);
  });

  it('treats 202 duplicate receipt as success (idempotent)', async () => {
    const log = new InMemoryEventLog();
    const obs = simObs({
      deviceId: 'sim-rfid-1',
      deviceSequence: 1,
      laneId: 'L1',
      observationType: 'rfid',
      credentialRef: 'TAG-1',
    });
    const entry = log.persist(obs, false);
    const forwarder = new ObservationForwarder({
      baseUrl: 'http://example.invalid',
      schoolId: SCHOOL,
      sessionId: SESSION,
      bearerToken: BEARER,
      log,
      fetchFn: async () =>
        new Response(JSON.stringify({ receiptId: 'r-dup', duplicate: true, visitId: null }), {
          status: 202,
        }),
    });
    const result = await forwarder.forwardLogged(entry);
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.duplicateReceipt, true);
    assert.equal(log.pendingForwardEventIds().length, 0);
  });


  it('forwardBatch POSTs /v1/observations/batch with X-Session-Id and auth', async () => {
    const log = new InMemoryEventLog();
    const a = log.persist(
      simObs({
        deviceId: 'sim-rfid-b',
        deviceSequence: 1,
        laneId: 'L1',
        observationType: 'rfid',
        credentialRef: 'TAG-B1',
      }),
      false,
    );
    const b = log.persist(
      simObs({
        deviceId: 'sim-lpr-b',
        deviceSequence: 1,
        laneId: 'L1',
        observationType: 'lpr',
        plateNormalized: 'SYN001',
      }),
      false,
    );
    let urlSeen = '';
    let headersSeen: Record<string, string> = {};
    let bodySeen: { sessionId?: string; observations?: unknown[] } = {};
    const forwarder = new ObservationForwarder({
      baseUrl: 'http://127.0.0.1:4000',
      schoolId: SCHOOL,
      sessionId: SESSION,
      bearerToken: BEARER,
      log,
      fetchFn: async (url, init) => {
        urlSeen = String(url);
        headersSeen = init?.headers as Record<string, string>;
        bodySeen = JSON.parse(String(init?.body));
        return new Response(
          JSON.stringify({
            receipts: [
              { receiptId: 'r-a', duplicate: false, associationConflict: false, autoAuthorize: false },
              { receiptId: 'r-b', duplicate: false, associationConflict: false, autoAuthorize: false },
            ],
          }),
          { status: 202, headers: { 'content-type': 'application/json' } },
        );
      },
    });
    const result = await forwarder.forwardBatch([a, b]);
    assert.equal(result.ok, true);
    assert.ok(urlSeen.endsWith('/v1/observations/batch'));
    assert.equal(headersSeen['x-session-id'], SESSION);
    assert.equal(headersSeen['x-school-id'], SCHOOL);
    assertBearerIsSignedJwt(headersSeen['authorization'], ACTOR);
    assert.equal(headersSeen['authorization'], `Bearer ${BEARER}`);
    assert.ok(headersSeen['idempotency-key']?.startsWith('edge-obs-batch:'));
    assert.equal(bodySeen.sessionId, SESSION);
    assert.equal(bodySeen.observations?.length, 2);
    assert.equal(log.pendingForwardEventIds().length, 0);
  });

  it('retries network errors then fails without clearing pending (no false cloud ack)', async () => {
    const log = new InMemoryEventLog();
    const obs = simObs({
      deviceId: 'sim-loop-1',
      deviceSequence: 5,
      laneId: 'L2',
      observationType: 'loop',
    });
    const entry = log.persist(obs, false);
    let calls = 0;
    const forwarder = new ObservationForwarder({
      baseUrl: 'http://example.invalid',
      schoolId: SCHOOL,
      sessionId: SESSION,
      bearerToken: BEARER,
      maxRetries: 2,
      backoffMs: 1,
      log,
      fetchFn: async () => {
        calls += 1;
        throw new Error('network down');
      },
    });
    const result = await forwarder.forwardLogged(entry);
    assert.equal(result.ok, false);
    assert.ok(calls >= 3); // attempt 0..2
    assert.equal(log.pendingForwardEventIds().length, 1, 'still pending — no double-ack to cloud');
  });
});
