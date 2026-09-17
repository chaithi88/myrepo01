/** Stable-enough idempotency keys for staff mutations; recover unknown outcomes by same key. */
export function newIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${rand}`;
}

const PENDING_KEY = 'rg.teacher.pendingMutations';

export interface PendingMutation {
  requestId: string;
  route: string;
  dismissalId: string;
  startedAt: string;
  status: 'pending' | 'unknown' | 'resolved' | 'failed';
}

export function loadPendingMutations(): PendingMutation[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = sessionStorage.getItem(PENDING_KEY);
    return raw ? (JSON.parse(raw) as PendingMutation[]) : [];
  } catch {
    return [];
  }
}

export function savePendingMutation(m: PendingMutation): void {
  if (typeof window === 'undefined') return;
  const all = loadPendingMutations().filter((x) => x.requestId !== m.requestId);
  all.push(m);
  sessionStorage.setItem(PENDING_KEY, JSON.stringify(all.slice(-40)));
}

export function markPendingResolved(requestId: string, status: 'resolved' | 'failed'): void {
  if (typeof window === 'undefined') return;
  const all = loadPendingMutations().map((x) =>
    x.requestId === requestId ? { ...x, status } : x,
  );
  sessionStorage.setItem(PENDING_KEY, JSON.stringify(all));
}
