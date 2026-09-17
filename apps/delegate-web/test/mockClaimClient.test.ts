import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  MockClaimClient,
  resetMockSessions,
} from '../src/api/mockClaimClient';
import { DelegateApiError, sanitizeErrorMessage } from '../src/api/errors';
import { DEMO_CLAIM_TOKENS, SEED_IDS } from '../src/api/seedIds';

const config = {
  baseUrl: 'http://127.0.0.1:4000',
  schoolId: SEED_IDS.schoolOak,
  guardianActorId: SEED_IDS.userOakGuardianAvery,
  presentationTtlMs: 60_000,
};

describe('MockClaimClient states (P2-012 order)', () => {
  beforeEach(() => resetMockSessions());

  it('renders terminal outcomes without presentation', async () => {
    const api = new MockClaimClient(config);
    for (const [token, outcome] of [
      [DEMO_CLAIM_TOKENS.expired, 'expired'],
      [DEMO_CLAIM_TOKENS.revoked, 'revoked'],
      [DEMO_CLAIM_TOKENS.consumed, 'consumed'],
      [DEMO_CLAIM_TOKENS.wrongWindow, 'wrong-window'],
      [DEMO_CLAIM_TOKENS.unavailable, 'unavailable'],
      [DEMO_CLAIM_TOKENS.alreadyInProgress, 'already-in-progress'],
    ] as const) {
      const snap = await api.resolveClaim(token);
      assert.equal(snap.outcome, outcome, token);
      assert.equal(snap.presentation, null, token);
    }
  });

  it('maps invalid claim to denied and minimizes child label', async () => {
    const api = new MockClaimClient(config);
    const snap = await api.resolveClaim(DEMO_CLAIM_TOKENS.invalid);
    assert.equal(snap.outcome, 'denied');
    assert.equal(snap.childLabel, null);
    assert.equal(snap.presentation, null);
  });

  it('resolve eligible does not mint; approve mints; renew rotates (SEC-014)', async () => {
    const api = new MockClaimClient(config);
    const first = await api.resolveClaim(DEMO_CLAIM_TOKENS.active);
    assert.equal(first.outcome, 'eligible');
    assert.equal(first.presentation, null);

    const approved = await api.approveAccessStep(DEMO_CLAIM_TOKENS.active);
    assert.ok(approved.presentation);
    assert.equal(approved.accessApproved, true);
    const oldOpaque = approved.presentation!.opaqueToken;
    assert.ok(approved.childLabel);

    const second = await api.renewPresentation(DEMO_CLAIM_TOKENS.active, oldOpaque);
    assert.ok(second.presentation);
    assert.notEqual(second.presentation!.opaqueToken, oldOpaque);
    assert.equal(api.isInvalidated(DEMO_CLAIM_TOKENS.active, oldOpaque), true);
    assert.equal(second.presentation!.mockMint, true);
  });

  it('jordan live claim uses seed opaque on first mint after approve', async () => {
    const api = new MockClaimClient(config);
    const before = await api.resolveClaim(DEMO_CLAIM_TOKENS.jordanLive);
    assert.equal(before.presentation, null);
    const snap = await api.approveAccessStep(DEMO_CLAIM_TOKENS.jordanLive);
    assert.equal(snap.outcome, 'eligible');
    assert.equal(snap.presentation?.opaqueToken, SEED_IDS.qrOpaqueTokenJordan);
    assert.equal(snap.presentation?.mockMint, false);
  });

  it('renew without approve throws ACCESS_NOT_APPROVED', async () => {
    const api = new MockClaimClient(config);
    await api.resolveClaim(DEMO_CLAIM_TOKENS.active);
    await assert.rejects(
      () => api.renewPresentation(DEMO_CLAIM_TOKENS.active, null),
      (err: unknown) => {
        assert.ok(err instanceof DelegateApiError);
        assert.equal(err.code, 'ACCESS_NOT_APPROVED');
        return true;
      },
    );
  });
});

describe('SEC-015 sanitize', () => {
  it('redacts claim and opaque tokens from error text', () => {
    const msg = sanitizeErrorMessage(
      `failed Bearer abc.def demo-claim-active synth-qr-opaque-jordan-2026-09-17`,
    );
    assert.doesNotMatch(msg, /demo-claim-active/);
    assert.doesNotMatch(msg, /synth-qr-opaque/);
    assert.doesNotMatch(msg, /Bearer abc/);
    assert.match(msg, /redacted/i);
  });
});
