/**
 * SEC-014 / specs/05+09: forbid service worker cache of active QR / token pages.
 * Explicitly unregister any existing SW and never register one for delegate-web.
 */

export const SERVICE_WORKER_FORBIDDEN = true as const;

export type ServiceWorkerGuardResult = {
  supported: boolean;
  registrationsCleared: number;
  registeredNew: false;
};

/**
 * Unregister all service workers. Never registers one.
 * Safe to call from client effects on /d/* routes.
 */
export async function ensureNoServiceWorker(): Promise<ServiceWorkerGuardResult> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return { supported: false, registrationsCleared: 0, registeredNew: false };
  }
  const regs = await navigator.serviceWorker.getRegistrations();
  let cleared = 0;
  for (const reg of regs) {
    const ok = await reg.unregister();
    if (ok) cleared += 1;
  }
  return { supported: true, registrationsCleared: cleared, registeredNew: false };
}

/** Pure assertion helper for unit tests. */
export function assertServiceWorkerRegistrationForbidden(): void {
  if (!SERVICE_WORKER_FORBIDDEN) {
    throw new Error('Service worker registration must remain forbidden on delegate-web');
  }
}
