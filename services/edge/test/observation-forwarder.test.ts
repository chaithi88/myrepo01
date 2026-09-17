/**
 * SIMULATED observation forwarder tests (W1-007).
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { InMemoryEventLog } from '../src/event-log.ts';
import { ObservationForwarder } from '../src/observation-forwarder.ts';
import { simObs } from './helpers.ts';

const SCHOOL = '22222222-2222-4222-8222-222222222201';
const SESSION = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const BEARER = '33333333-3333-4333-8333-333333333301';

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
    assert.equal(h['authorization'], `Bearer ${BEARER}`);
    assert.equal(h['x-school-id'], SCHOOL);
    assert.equal(h['idempotency-key'], 'edge-obs:sim-lpr-1:3');
    assert.deepEqual(seenBody, {
      sessionId: SESSION,
      deviceId: 'sim-lpr-1',
      deviceSequence: 3,
      observedAt: obs.observedAt,
      laneId: 'L1',
      observationType: 'lpr',
      credentialRef: null,
      plateNormalized: 'SYN001',
    });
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
