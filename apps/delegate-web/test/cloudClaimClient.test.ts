import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  CloudClaimClient,
  mapCloudSnapshot,
} from '../src/api/cloudClaimClient';
import { DelegateApiError } from '../src/api/errors';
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

describe('CloudClaimClient HTTP mapping (P2-012 approve-before-mint)', () => {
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

  it('resolveClaim GETs only — does not mint when eligible', async () => {
    stubFetch((url, init) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      if (method === 'GET' && url.includes('/v1/claims/')) {
        return jsonResponse(snapshotDto({ outcome: 'eligible', presentation: null }));
      }
      return jsonResponse({ message: 'unexpected mint' }, 500);
    });

    const api = new CloudClaimClient(config);
    const snap = await api.resolveClaim(DEMO_CLAIM_TOKENS.jordanLive);
    assert.equal(snap.outcome, 'eligible');
    assert.equal(snap.presentation, null);
    assert.equal(snap.source, 'cloud');
    assert.equal(calls.length, 1);
    assert.equal(calls[0]!.method, 'GET');
    assert.match(calls[0]!.url, /\/v1\/claims\/synth-claim-jordan$/);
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

  it('approveAccessStep POSTs approve-access then presentations (mint)', async () => {
    stubFetch((url, init) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      if (method === 'POST' && url.endsWith('/approve-access')) {
        return jsonResponse(
          snapshotDto({
            accessApproved: true,
            childLabel: 'Jordan Q.',
            presentation: null,
          }),
        );
      }
      if (method === 'POST' && url.endsWith('/presentations')) {
        return jsonResponse(
          snapshotDto({
            accessApproved: true,
            childLabel: 'Jordan Q.',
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
    const approved = await api.approveAccessStep(DEMO_CLAIM_TOKENS.jordanLive);
    assert.equal(approved.accessApproved, true);
    assert.equal(approved.childLabel, 'Jordan Q.');
    assert.equal(approved.presentation?.opaqueToken, 'pres_live_test_opaque');
    assert.equal(approved.presentation?.mockMint, false);
    assert.equal(calls.length, 2);
    assert.match(calls[0]!.url, /\/approve-access$/);
    assert.match(calls[1]!.url, /\/presentations$/);
  });

  it('resolve after approve restores cached presentation without reminting', async () => {
    stubFetch((url, init) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      if (method === 'POST' && url.endsWith('/approve-access')) {
        return jsonResponse(
          snapshotDto({ accessApproved: true, childLabel: 'Jordan Q.', presentation: null }),
        );
      }
      if (method === 'POST' && url.endsWith('/presentations')) {
        return jsonResponse(
          snapshotDto({
            accessApproved: true,
            presentation: {
              opaqueToken: 'pres_cached',
              expiresAt: new Date(Date.now() + 60_000).toISOString(),
              mockMint: false,
              keyVersion: 1,
            },
          }),
        );
      }
      if (method === 'GET') {
        return jsonResponse(
          snapshotDto({ accessApproved: true, childLabel: 'Jordan Q.', presentation: null }),
        );
      }
      return jsonResponse({ message: 'unexpected' }, 500);
    });

    const api = new CloudClaimClient(config);
    await api.approveAccessStep(DEMO_CLAIM_TOKENS.jordanLive);
    calls = [];
    const resolved = await api.resolveClaim(DEMO_CLAIM_TOKENS.jordanLive);
    assert.equal(resolved.presentation?.opaqueToken, 'pres_cached');
    assert.equal(calls.length, 1);
    assert.equal(calls[0]!.method, 'GET');
  });

  it('renewPresentation posts renew; maps ACCESS_NOT_APPROVED', async () => {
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

    calls = [];
    stubFetch(() =>
      jsonResponse({ code: 'ACCESS_NOT_APPROVED', message: 'need approve' }, 403),
    );
    await assert.rejects(
      () => api.renewPresentation(DEMO_CLAIM_TOKENS.jordanLive, 'pres_old'),
      (err: unknown) => {
        assert.ok(err instanceof DelegateApiError);
        assert.equal(err.code, 'ACCESS_NOT_APPROVED');
        assert.equal(err.status, 403);
        assert.doesNotMatch(err.message, /synth-claim|pres_old|Bearer/i);
        return true;
      },
    );
  });

  it('mintPresentationRaw without approve maps ACCESS_NOT_APPROVED', async () => {
    stubFetch(() =>
      jsonResponse({ code: 'ACCESS_NOT_APPROVED', message: 'need approve' }, 403),
    );
    const api = new CloudClaimClient(config);
    await assert.rejects(
      () => api.mintPresentationRaw(DEMO_CLAIM_TOKENS.jordanLive),
      (err: unknown) => {
        assert.ok(err instanceof DelegateApiError);
        assert.equal(err.code, 'ACCESS_NOT_APPROVED');
        return true;
      },
    );
  });

  it('maps RATE_LIMITED 429 with clear message (SEC-015)', async () => {
    stubFetch(() => jsonResponse({ code: 'RATE_LIMITED', message: 'slow down' }, 429));
    const api = new CloudClaimClient(config);
    await assert.rejects(
      () => api.resolveClaim(DEMO_CLAIM_TOKENS.jordanLive),
      (err: unknown) => {
        assert.ok(err instanceof DelegateApiError);
        assert.equal(err.code, 'RATE_LIMITED');
        assert.equal(err.status, 429);
        assert.match(err.message, /Too many attempts/i);
        return true;
      },
    );
  });

  it('health returns false on network failure', async () => {
    globalThis.fetch = (async () => {
      throw new Error('ECONNREFUSED');
    }) as typeof fetch;
    const api = new CloudClaimClient(config);
    assert.equal(await api.health(), false);
  });
});
