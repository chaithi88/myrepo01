'use client';

import type { ConnectionStatus } from '@/lib/types';

export function ConnectionBanner({
  status,
  lastSyncedAt,
}: {
  status: ConnectionStatus;
  lastSyncedAt?: string | null;
}) {
  if (status === 'online') {
    return (
      <div className="banner normal" role="status">
        Connected to cloud-api
        {lastSyncedAt ? (
          <span className="muted"> · last sync {new Date(lastSyncedAt).toLocaleTimeString()}</span>
        ) : null}
      </div>
    );
  }
  if (status === 'offline') {
    return (
      <div className="banner offline" role="alert">
        Offline — release mutations are blocked. Do not queue handoff commands for background
        replay. Recover unknown outcomes with the original Idempotency-Key / request ID.
        {lastSyncedAt ? (
          <div className="muted">Last-known board: {new Date(lastSyncedAt).toLocaleString()}</div>
        ) : null}
      </div>
    );
  }
  return (
    <div className="banner loading" role="status">
      Checking connection…
    </div>
  );
}
