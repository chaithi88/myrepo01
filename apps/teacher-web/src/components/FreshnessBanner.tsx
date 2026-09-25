/**
 * Live-data freshness banner (W1-017 / P2-023).
 * Distinct from VERSION_CONFLICT messaging — this is data age / stream health.
 */
'use client';

import type { LiveTransport } from '@/lib/types';

export function FreshnessBanner({
  dataStale,
  liveTransport,
  generatedAt,
  lastSyncedAt,
  onRefresh,
}: {
  dataStale: boolean;
  liveTransport: LiveTransport;
  generatedAt?: string | null;
  lastSyncedAt?: string | null;
  onRefresh?: () => void;
}) {
  if (!dataStale) {
    const syncLabel = lastSyncedAt ?? generatedAt;
    return (
      <div className="banner normal" role="status" data-freshness="fresh">
        Live board
        {liveTransport !== 'none' ? (
          <span className="muted">
            {' '}
            · {liveTransport === 'sse' ? 'SSE' : 'poll'}
          </span>
        ) : null}
        {syncLabel ? (
          <span className="muted">
            {' '}
            · last synced {new Date(syncLabel).toLocaleTimeString()}
          </span>
        ) : null}
        {onRefresh ? (
          <button type="button" className="btn" style={{ marginLeft: '0.75rem' }} onClick={onRefresh}>
            Refresh
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <div className="banner stale" role="status" data-freshness="stale" aria-live="polite">
      <strong>Live data may be out of date</strong>
      <div>
        Snapshot age exceeded server guidance, or the live stream disconnected / missed a
        heartbeat. This is <em>not</em> a VERSION_CONFLICT — refresh before high-impact actions.
        Transport: {liveTransport === 'none' ? 'idle' : liveTransport}.
      </div>
      {generatedAt ? (
        <div className="muted">Snapshot generatedAt: {new Date(generatedAt).toLocaleTimeString()}</div>
      ) : null}
      {onRefresh ? (
        <button type="button" className="btn" style={{ marginTop: '0.5rem' }} onClick={onRefresh}>
          Refresh board
        </button>
      ) : null}
    </div>
  );
}

/** VERSION_CONFLICT / optimistic-concurrency banner — keep wording distinct from freshness. */
export function VersionConflictBanner({ visible }: { visible: boolean }) {
  if (!visible) return null;
  return (
    <div className="banner stale" role="alert" data-conflict="version">
      Version conflict — a mutation hit VERSION_CONFLICT. Refresh the board and retry with the
      latest expectedVersion (not the same as live-data age).
    </div>
  );
}
