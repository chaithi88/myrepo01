/**
 * TASK-P2-131p — read-only classroom disposition status for LINKED children (ADR-014 / P2-131a).
 *
 * ADDITIVE: this never changes the meaning of `broadStatus`, `dismissalState` or any existing label
 * (t461u item 7). Source: `dismissalState` + `otherMethod` from GET /v1/parent/today.
 *   - `dismissalState: 'absent'`                                  → kind 'absent'
 *   - `dismissalState: 'dismissed_other_method'` + otherMethod bus|walker → kind 'bus' | 'walker'
 *   - retained (`dismissed_other_method`, otherMethod null/absent) → no disposition (unchanged UI)
 *   - field absent (Backend P2-131b not live) / unknown value / otherMethod on any other state → null
 *     (fail closed: nothing is guessed or inferred).
 * Wording never implies the child was collected or released: a disposition is not a vehicle pickup
 * (INV-DISP-1/5). Staff names and reason text are never read, stored or rendered.
 * Parents record nothing: no action, form or mutation is attached to this status.
 */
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
