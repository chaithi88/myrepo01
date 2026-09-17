import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RECOMMENDED_STALE_AFTER_MS,
  HEARTBEAT_MISS_MULTIPLIER,
  isHeartbeatMissed,
  isSnapshotAgeStale,
  shouldShowStaleBanner,
} from './freshness.js';

describe('freshness', () => {
  const t0 = Date.parse('2026-09-17T19:00:00.000Z');

  it('isSnapshotAgeStale false within recommended window', () => {
    expect(
      isSnapshotAgeStale(
        { generatedAt: new Date(t0).toISOString(), recommendedStaleAfterMs: 10_000 },
        t0 + 9_999,
      ),
    ).toBe(false);
  });

  it('isSnapshotAgeStale true when age exceeds recommendedStaleAfterMs', () => {
    expect(
      isSnapshotAgeStale(
        { generatedAt: new Date(t0).toISOString(), recommendedStaleAfterMs: 10_000 },
        t0 + 10_001,
      ),
    ).toBe(true);
  });

  it('defaults recommendedStaleAfterMs to 10000', () => {
    expect(DEFAULT_RECOMMENDED_STALE_AFTER_MS).toBe(10_000);
    expect(
      isSnapshotAgeStale({ generatedAt: new Date(t0).toISOString() }, t0 + 10_001),
    ).toBe(true);
  });

  it('treats missing/invalid generatedAt as stale', () => {
    expect(isSnapshotAgeStale(null, t0)).toBe(true);
    expect(isSnapshotAgeStale({ generatedAt: 'not-a-date' }, t0)).toBe(true);
  });

  it('isHeartbeatMissed after 2× heartbeat interval', () => {
    const hb = 15_000;
    expect(isHeartbeatMissed(t0, hb, t0 + HEARTBEAT_MISS_MULTIPLIER * hb)).toBe(false);
    expect(isHeartbeatMissed(t0, hb, t0 + HEARTBEAT_MISS_MULTIPLIER * hb + 1)).toBe(true);
  });

  it('shouldShowStaleBanner on disconnect even if snapshot fresh', () => {
    expect(
      shouldShowStaleBanner({
        generatedAt: new Date(t0).toISOString(),
        recommendedStaleAfterMs: 10_000,
        sseDisconnected: true,
        nowMs: t0 + 100,
      }),
    ).toBe(true);
  });

  it('shouldShowStaleBanner on missed heartbeat', () => {
    expect(
      shouldShowStaleBanner({
        generatedAt: new Date(t0).toISOString(),
        recommendedStaleAfterMs: 60_000,
        sseDisconnected: false,
        lastSseActivityAtMs: t0,
        heartbeatIntervalMs: 1_000,
        nowMs: t0 + 2_001,
      }),
    ).toBe(true);
  });

  it('shouldShowStaleBanner false when live and fresh', () => {
    expect(
      shouldShowStaleBanner({
        generatedAt: new Date(t0).toISOString(),
        recommendedStaleAfterMs: 10_000,
        sseDisconnected: false,
        lastSseActivityAtMs: t0 + 500,
        heartbeatIntervalMs: 15_000,
        nowMs: t0 + 1_000,
      }),
    ).toBe(false);
  });
});
