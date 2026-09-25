/**
 * SEC-016 — local-demo session only.
 * Stores synthetic actor id + school in sessionStorage (tab-scoped). Not OIDC. Not production.
 * Bearer tokens are minted per request config (signed synthetic JWT) — not persisted here.
 * Do not register a service worker that caches auth. Clear on sign-out.
 */

const ACTOR_KEY = 'rg.parent.localDemo.actor';
const SCHOOL_KEY = 'rg.parent.localDemo.schoolId';
const LABEL = 'local-demo-signed-synthetic';

export type LocalDemoSession = {
  actorId: string;
  schoolId: string;
  /** Explicit label for auditors / UI */
  storageKind: typeof LABEL;
};

export function loadLocalDemoSession(): LocalDemoSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const actorId = sessionStorage.getItem(ACTOR_KEY);
    const schoolId = sessionStorage.getItem(SCHOOL_KEY);
    if (!actorId || !schoolId) return null;
    return { actorId, schoolId, storageKind: LABEL };
  } catch {
    return null;
  }
}

export function saveLocalDemoSession(session: { actorId: string; schoolId: string } | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!session) {
      sessionStorage.removeItem(ACTOR_KEY);
      sessionStorage.removeItem(SCHOOL_KEY);
      return;
    }
    sessionStorage.setItem(ACTOR_KEY, session.actorId);
    sessionStorage.setItem(SCHOOL_KEY, session.schoolId);
  } catch {
    /* ignore quota */
  }
}

export function clearLocalDemoSession(): void {
  saveLocalDemoSession(null);
}
