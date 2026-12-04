/**
 * TASK-P2-131p — read-only classroom disposition status for LINKED children (ADR-014 / P2-131a).
 *
 * ADDITIVE: this never changes the meaning of `broadStatus`, `dismissalState` or any existing label
 * (t461u item 7). Source: `dismissalState` + `otherMethod` from GET /v1/parent/today.
 *   - `dismissalState: 'absent'`                                  → kind 'absent'
 *   - `dismissalState: 'dismissed_other_method'` + otherMethod bus|walker → kind 'bus' | 'walker'
 *   - retained (`dismissed_other_method`, otherMethod null/absent) → no disposition (unchanged UI)
 *   - Q2 revert → `dismissalState: expected`, `otherMethod` null: ordinary expected, no badge
 *     (TASK-P2-131a-architect.md §10.4 / §11.4). Leftover otherMethod on expected is ignored.
 *   - field absent (Backend P2-131b not on main) / unknown value / otherMethod on any other state → null
 *     (fail closed: nothing is guessed or inferred). Official fixtures on main:
 *     parent-today-child.{absent,bus,walker,reverted-expected}.response.json (walker from P2-131a2 3fb49100).
 * Wording never implies the child was collected or released: a disposition is not a vehicle pickup
 * (INV-DISP-1/5). Staff names, reason text and revert-actor details are never read, stored or rendered.
 * Parents record nothing: no action, form or mutation (no record, no revert).
 */
/**
 * Only these ParentTodayChild fields may feed the badge. Staff names, reason text,
 * reasonCode / staffReasonCode, actorRole, and any revert-actor / "reverted-from" mark
 * (Q2 / Q-C10: none is visible) are not read, stored or rendered.
 */
export const DISPOSITION_SOURCE_KEYS = ['relationshipStatus', 'dismissalState', 'otherMethod'] as const;

export function pickDispositionSource(
  raw: { relationshipStatus?: string | null; dismissalState?: string | null; otherMethod?: unknown } | null | undefined,
): { relationshipStatus?: string | null; dismissalState?: string | null; otherMethod?: unknown } {
  return {
    relationshipStatus: raw?.relationshipStatus,
    dismissalState: raw?.dismissalState,
    otherMethod: raw?.otherMethod,
  };
}

/**
 * P2-131a4 §10.4 / §11.4 (Q2 school_admin revert): a successful revert is an ordinary
 * `expected` row (`dismissalState: expected`, `otherMethod` null). The Absent/Bus/Walker
 * badge must be gone and Self-report / plan-change return, indistinguishable from a child
 * who was never dispositioned. There is no visible "reverted-from" mark (Q-C10 pending).
 */
export function isOrdinaryExpectedChild(input: {
  relationshipStatus?: string | null;
  dismissalState?: string | null;
  otherMethod?: unknown;
}): boolean {
  if (input.relationshipStatus !== 'active') return false;
  const method = input.otherMethod;
  const methodClear = method == null || method === '';
  return input.dismissalState === 'expected' && methodClear;
}

export type DispositionKind = 'absent' | 'bus' | 'walker';

export interface ChildDisposition {
  kind: DispositionKind;
  label: string;
}

const LABELS: Record<DispositionKind, string> = {
  absent: 'Absent (recorded by school)',
  bus: 'Bus (recorded by school; not a vehicle pickup)',
  walker: 'Walker (recorded by school; not a vehicle pickup)',
};

export function childDisposition(input: {
  relationshipStatus?: string | null;
  dismissalState?: string | null;
  otherMethod?: unknown;
}): ChildDisposition | null {
  // Linked (active) children only; pending-school-approval links see nothing.
  if (input.relationshipStatus !== 'active') return null;
  // Reverted (and any other ordinary expected) child: never a disposition badge.
  if (isOrdinaryExpectedChild(input)) return null;
  const state = input.dismissalState ?? null;
  if (state === 'absent') {
    // Contract: absent rows carry otherMethod null. Anything else is inconsistent → ignore.
    if (input.otherMethod != null) return null;
    return { kind: 'absent', label: LABELS.absent };
  }
  if (state === 'dismissed_other_method') {
    if (input.otherMethod === 'bus') return { kind: 'bus', label: LABELS.bus };
    if (input.otherMethod === 'walker') return { kind: 'walker', label: LABELS.walker };
  }
  return null;
}
