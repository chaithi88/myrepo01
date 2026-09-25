/** Default from Backend W1-017 when hello/snapshot omit the field. (Teacher P2-023 mirrors RCC contract.) */
export const DEFAULT_RECOMMENDED_STALE_AFTER_MS = 10_000;

/** Reconnect / stale if no ping within this multiple of heartbeatIntervalMs. */
export const HEARTBEAT_MISS_MULTIPLIER = 2;

export type FreshnessSnapshot = {
  generatedAt: string;
  recommendedStaleAfterMs?: number;
};

/**
 * True when age of generatedAt exceeds recommendedStaleAfterMs (server guidance).
 * Invalid / missing generatedAt ⇒ treat as stale (safe default).
 */
export function isSnapshotAgeStale(
  snap: FreshnessSnapshot | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (!snap?.generatedAt) return true;
  const generated = Date.parse(snap.generatedAt);
  if (!Number.isFinite(generated)) return true;
  const threshold =
    typeof snap.recommendedStaleAfterMs === 'number' &&
    Number.isFinite(snap.recommendedStaleAfterMs) &&
    snap.recommendedStaleAfterMs > 0
      ? snap.recommendedStaleAfterMs
      : DEFAULT_RECOMMENDED_STALE_AFTER_MS;
  return nowMs - generated > threshold;
}

/**
 * True when last heartbeat/ping (or last SSE activity) is older than
 * HEARTBEAT_MISS_MULTIPLIER × heartbeatIntervalMs.
 */
export function isHeartbeatMissed(
  lastActivityAtMs: number | null | undefined,
  heartbeatIntervalMs: number,
  nowMs: number = Date.now(),
): boolean {
  if (lastActivityAtMs == null || !Number.isFinite(lastActivityAtMs)) return true;
  const interval =
    Number.isFinite(heartbeatIntervalMs) && heartbeatIntervalMs > 0
      ? heartbeatIntervalMs
      : 15_000;
  return nowMs - lastActivityAtMs > HEARTBEAT_MISS_MULTIPLIER * interval;
}

/**
 * Combined Live freshness: age of generatedAt OR SSE disconnect / missed heartbeat.
 */
export function shouldShowStaleBanner(opts: {
  generatedAt: string | null | undefined;
  recommendedStaleAfterMs?: number;
  /** When true (SSE down / aborted), always stale until Refresh or reconnect. */
  sseDisconnected?: boolean;
  lastSseActivityAtMs?: number | null;
  heartbeatIntervalMs?: number;
  nowMs?: number;
}): boolean {
  const now = opts.nowMs ?? Date.now();
  if (opts.sseDisconnected) return true;
  if (
    isSnapshotAgeStale(
      {
        generatedAt: opts.generatedAt ?? '',
        recommendedStaleAfterMs: opts.recommendedStaleAfterMs,
      },
      now,
    )
  ) {
    return true;
  }
  if (
    opts.lastSseActivityAtMs != null &&
    opts.heartbeatIntervalMs != null &&
    isHeartbeatMissed(opts.lastSseActivityAtMs, opts.heartbeatIntervalMs, now)
  ) {
    return true;
  }
  return false;
}
