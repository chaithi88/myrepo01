/**
 * Unit tests for teacher-web freshness helpers (W1-017 / P2-023).
 * Mirrors RCC freshness contract. VERSION_CONFLICT is a separate concern.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_RECOMMENDED_STALE_AFTER_MS,
  HEARTBEAT_MISS_MULTIPLIER,
  isHeartbeatMissed,
  isSnapshotAgeStale,
  shouldShowStaleBanner,
} from '../src/lib/freshness.ts';

describe('teacher-web freshness', () => {
  const t0 = Date.parse('2026-09-17T19:00:00.000Z');

  it('isSnapshotAgeStale false within recommended window', () => {
    assert.equal(
      isSnapshotAgeStale(
        { generatedAt: new Date(t0).toISOString(), recommendedStaleAfterMs: 10_000 },
        t0 + 9_999,
      ),
      false,
    );
  });

  it('isSnapshotAgeStale true when age exceeds recommendedStaleAfterMs', () => {
    assert.equal(
      isSnapshotAgeStale(
        { generatedAt: new Date(t0).toISOString(), recommendedStaleAfterMs: 10_000 },
        t0 + 10_001,
      ),
      true,
    );
  });

  it('defaults recommendedStaleAfterMs to 10000', () => {
    assert.equal(DEFAULT_RECOMMENDED_STALE_AFTER_MS, 10_000);
    assert.equal(
      isSnapshotAgeStale({ generatedAt: new Date(t0).toISOString() }, t0 + 10_001),
      true,
    );
  });

  it('treats missing/invalid generatedAt as stale', () => {
    assert.equal(isSnapshotAgeStale(null, t0), true);
    assert.equal(isSnapshotAgeStale({ generatedAt: 'not-a-date' }, t0), true);
  });

  it('isHeartbeatMissed after 2× heartbeat interval', () => {
    const hb = 15_000;
    assert.equal(isHeartbeatMissed(t0, hb, t0 + HEARTBEAT_MISS_MULTIPLIER * hb), false);
    assert.equal(isHeartbeatMissed(t0, hb, t0 + HEARTBEAT_MISS_MULTIPLIER * hb + 1), true);
  });

  it('shouldShowStaleBanner on disconnect even if snapshot fresh', () => {
    assert.equal(
      shouldShowStaleBanner({
        generatedAt: new Date(t0).toISOString(),
        recommendedStaleAfterMs: 10_000,
        sseDisconnected: true,
        nowMs: t0 + 100,
      }),
      true,
    );
  });

  it('shouldShowStaleBanner on missed heartbeat', () => {
    assert.equal(
      shouldShowStaleBanner({
        generatedAt: new Date(t0).toISOString(),
        recommendedStaleAfterMs: 60_000,
        sseDisconnected: false,
        lastSseActivityAtMs: t0,
        heartbeatIntervalMs: 1_000,
        nowMs: t0 + 2_001,
      }),
      true,
    );
  });

  it('shouldShowStaleBanner false when live and fresh', () => {
    assert.equal(
      shouldShowStaleBanner({
        generatedAt: new Date(t0).toISOString(),
        recommendedStaleAfterMs: 10_000,
        sseDisconnected: false,
        lastSseActivityAtMs: t0 + 500,
        heartbeatIntervalMs: 15_000,
        nowMs: t0 + 1_000,
      }),
      false,
    );
  });
});
