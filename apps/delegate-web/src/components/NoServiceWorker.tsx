'use client';

import { useEffect, useState } from 'react';
import { ensureNoServiceWorker } from '../lib/noServiceWorker';

/** Mount on token routes — unregisters any SW; never registers. */
export function NoServiceWorker() {
  const [cleared, setCleared] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    void ensureNoServiceWorker().then((r) => {
      if (!cancelled) setCleared(r.registrationsCleared);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <span
      data-testid="no-service-worker"
      data-sw-forbidden="true"
      data-sw-cleared={cleared ?? ''}
      hidden
      aria-hidden
    />
  );
}
