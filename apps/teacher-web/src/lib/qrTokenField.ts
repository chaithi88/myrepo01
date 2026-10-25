/**
 * TASK-P2-093c defect fix (P2-035 flake triage product note): the operator-typed opaque QR
 * token is owned by the /pickup page, not by EnhancedVerifierPanel, so a panel remount
 * (board load, re-snapshot, visitId resolution) can never wipe or replace it.
 *
 * The token is never prefilled from a seed. It is cleared only when the visit it was typed
 * for changes to a different visit, or the school (X-School-Id) changes.
 *  - '' → X (the board resolving the first visit after the operator typed): keep.
 *  - X → '' (a transient empty board / re-snapshot): keep; Validate is disabled meanwhile.
 *  - X → X (reload / re-snapshot / remount): keep.
 *  - X → Y (a different visit): clear.
 *  - school A → school B: clear.
 */
export interface QrTokenFieldState {
  token: string;
  /** Last non-empty visit the token is bound to ('' until the board resolves one). */
  boundVisitId: string;
  schoolId: string | null;
}

export const EMPTY_QR_TOKEN_FIELD: QrTokenFieldState = { token: '', boundVisitId: '', schoolId: null };

export function initialQrTokenField(schoolId: string | null | undefined, visitId = ''): QrTokenFieldState {
  return { token: '', boundVisitId: visitId, schoolId: schoolId ?? null };
}

/** Operator typed into the field. */
export function typeQrToken(state: QrTokenFieldState, token: string): QrTokenFieldState {
  return state.token === token ? state : { ...state, token };
}

/**
 * Reconcile with the current school + selected visit. Returns the SAME object when nothing
 * changes (safe to call from an effect without re-render loops).
 */
export function reconcileQrTokenField(
  state: QrTokenFieldState,
  next: { schoolId: string | null | undefined; visitId: string },
): QrTokenFieldState {
  const schoolId = next.schoolId ?? null;
  const visitId = next.visitId ?? '';
  if (schoolId !== state.schoolId) {
    return { token: '', boundVisitId: visitId, schoolId };
  }
  if (!visitId) return state; // board empty / not yet resolved: keep what was typed
  if (!state.boundVisitId) return { ...state, boundVisitId: visitId }; // first resolution: keep token
  if (visitId !== state.boundVisitId) return { token: '', boundVisitId: visitId, schoolId };
  return state;
}
