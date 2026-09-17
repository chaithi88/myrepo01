import { describe, it, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import {
  CloudClaimClient,
  mapCloudSnapshot,
} from '../src/api/cloudClaimClient';
import { DEMO_CLAIM_TOKENS, SEED_IDS } from '../src/api/seedIds';

const config = {
  baseUrl: 'http://127.0.0.1:4000',
  schoolId: SEED_IDS.schoolOak,
  guardianActorId: SEED_IDS.userOakGuardianAvery,
  presentationTtlMs: 60_000,
};

function snapshotDto(overrides: Record<string, unknown> = {}) {
  return {
    claimTokenFingerprint: 'abc123def456',
    outcome: 'eligible',
    schoolName: 'Oakridge Elementary',
    schoolDate: '2026-09-17',
    windowLabel: 'window',
    windowStart: '2026-09-17T19:00:00.000Z',
    windowEnd: '2026-09-17T23:00:00.000Z',
    instructions: 'Show QR',
    childLabel: null,
    accessApproved: false,
    presentation: null,
    source: 'cloud',
    apiGaps: ['live'],
    generatedAt: '2026-09-17T20:00:00.000Z',
    ...overrides,
  };
}

describe('mapCloudSnapshot', () => {
  it('maps expired/revoked/consumed without inventing presentation', () => {
    for (const outcome of ['expired', 'revoked', 'consumed'] as const) {
      const snap = mapCloudSnapshot(snapshotDto({ outcome, presentation: null }));
      assert.equal(snap.outcome, outcome);
      assert.equal(snap.presentation, null);
      assert.equal(snap.source, 'cloud');
    }
  });

  it('passes through wrong-window and already-in-progress', () => {
    assert.equal(
      mapCloudSnapshot(snapshotDto({ outcome: 'wrong-window' })).outcome,
      'wrong-window',
    );
    assert.equal(
      mapCloudSnapshot(snapshotDto({ outcome: 'already-in-progress' })).outcome,
      'already-in-progress',
    );
  });

  it('falls back unknown outcome to unavailable', () => {
    assert.equal(
      mapCloudSnapshot(snapshotDto({ outcome: 'weird' })).outcome,
      'unavailable',
    );
  });
});

describe('CloudClaimClient HTTP mapping', () => {
  const originalFetch = globalThis.fetch;
  let calls: { url: string; method: string; body?: string }[] = [];

  beforeEach(() => {
    calls = [];
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  function stubFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({
        url,
        method: (init?.method ?? 'GET').toUpperCase(),
        body: typeof init?.body === 'string' ? init.body : undefined,
      });
      return handler(url, init);
    }) as typeof fetch;
  }

  function jsonResponse(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  it('resolveClaim GETs then POSTs mint when eligible', async () => {
    stubFetch((url, init) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      if (method === 'GET' && url.includes('/v1/claims/')) {
        return jsonResponse(snapshotDto({ outcome: 'eligible', presentation: null }));
      }
      if (method === 'POST' && url.endsWith('/presentations')) {
        return jsonResponse(
          snapshotDto({
            outcome: 'eligible',
            presentation: {
              opaqueToken: 'pres_live_test_opaque',
              expiresAt: new Date(Date.now() + 60_000).toISOString(),
              mockMint: false,
              keyVersion: 1,
            },
          }),
        );
      }
      return jsonResponse({ message: 'unexpected' }, 500);
    });

    const api = new CloudClaimClient(config);
    const snap = await api.resolveClaim(DEMO_CLAIM_TOKENS.jordanLive);
    assert.equal(snap.outcome, 'eligible');
    assert.equal(snap.presentation?.opaqueToken, 'pres_live_test_opaque');
    assert.equal(snap.presentation?.mockMint, false);
    assert.equal(snap.source, 'cloud');
    assert.equal(calls.length, 2);
    assert.match(calls[0]!.url, /\/v1\/claims\/synth-claim-jordan$/);
    assert.match(calls[1]!.url, /\/presentations$/);
  });

  it('resolveClaim does not mint for expired/revoked/consumed', async () => {
    for (const outcome of ['expired', 'revoked', 'consumed'] as const) {
      calls = [];
      stubFetch(() => jsonResponse(snapshotDto({ outcome, presentation: null })));
      const api = new CloudClaimClient(config);
      const snap = await api.resolveClaim(`demo-${outcome}`);
      assert.equal(snap.outcome, outcome);
      assert.equal(snap.presentation, null);
      assert.equal(calls.length, 1);
      assert.equal(calls[0]!.method, 'GET');
    }
  });

  it('renewPresentation posts renew with previousOpaque', async () => {
    stubFetch(() =>
      jsonResponse(
        snapshotDto({
          presentation: {
            opaqueToken: 'pres_renewed',
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
            mockMint: false,
            keyVersion: 2,
          },
        }),
      ),
    );
    const api = new CloudClaimClient(config);
    const snap = await api.renewPresentation(DEMO_CLAIM_TOKENS.jordanLive, 'pres_old');
    assert.equal(snap.presentation?.opaqueToken, 'pres_renewed');
    assert.equal(calls[0]!.method, 'POST');
    assert.match(calls[0]!.url, /\/presentations\/renew$/);
    assert.match(calls[0]!.body ?? '', /pres_old/);
  });

  it('approveAccessStep restores cached presentation', async () => {
    let phase = 0;
    stubFetch((url, init) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      if (method === 'GET') {
        return jsonResponse(snapshotDto({ presentation: null }));
      }
      if (method === 'POST' && url.endsWith('/presentations')) {
        phase = 1;
        return jsonResponse(
          snapshotDto({
            presentation: {
              opaqueToken: 'pres_cached',
              expiresAt: new Date(Date.now() + 60_000).toISOString(),
              mockMint: false,
              keyVersion: 1,
            },
          }),
        );
      }
      if (method === 'POST' && url.endsWith('/approve-access')) {
        return jsonResponse(
          snapshotDto({
            accessApproved: true,
            childLabel: 'Jordan Q.',
            presentation: null,
          }),
        );
      }
      return jsonResponse({ message: 'unexpected' }, 500);
    });

    const api = new CloudClaimClient(config);
    const first = await api.resolveClaim(DEMO_CLAIM_TOKENS.jordanLive);
    assert.equal(first.presentation?.opaqueToken, 'pres_cached');
    assert.equal(phase, 1);
    const approved = await api.approveAccessStep(DEMO_CLAIM_TOKENS.jordanLive);
    assert.equal(approved.accessApproved, true);
    assert.equal(approved.childLabel, 'Jordan Q.');
    assert.equal(approved.presentation?.opaqueToken, 'pres_cached');
  });

  it('health returns false on network failure', async () => {
    globalThis.fetch = (async () => {
      throw new Error('ECONNREFUSED');
    }) as typeof fetch;
    const api = new CloudClaimClient(config);
    assert.equal(await api.health(), false);
  });
});
