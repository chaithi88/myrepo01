/**
 * P2-131a6 NF-33 / INV-TERMINAL-VISIT-NO-AUTH (design §15, handoff §13.1): a vehicle_visit in
 * cancelled, exited or pickup_resolved refuses every authorization write tied to it (P2-131a8: the
 * handoff routes authorizeHandoff / confirmPhysicalHandoff refuse in every mode; the Enhanced-only
 * reserve/commit/verification/QR routes are Enhanced by construction) with
 * 409 INVALID_TRANSITION ('Visit is ${state}'). The decision uses the visit row's state only, never a
 * stale visit_student / visit_party row or student_dismissal.visit_id. Shared by guardian arrival,
 * reserve/commit (both routes), driver verification, QR validate and the handoff routes.
 */
import type { DbClient } from '../db/client.js';
import { ApiError } from '../util/errors.js';

export const TERMINAL_VISIT_STATES: ReadonlySet<string> = new Set(['exited', 'cancelled', 'pickup_resolved']);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Throws 409 INVALID_TRANSITION when the visit state is terminal. Writes nothing. */
export function assertVisitStateNotTerminal(state: unknown): void {
  const s = String(state ?? '');
  if (TERMINAL_VISIT_STATES.has(s)) {
    throw new ApiError(409, 'INVALID_TRANSITION', `Visit is ${s}`);
  }
}

/**
 * Early terminal-visit guard, placed after the route's own not-found / scope checks and before any
 * student-level check (STUDENT_UNAVAILABLE, VISIT_MISMATCH, party eligibility, ALREADY_CONSUMED, NOT_READY).
 * It only fires when the visit exists in this school (and, when given, belongs to the session and the
 * session is Enhanced); otherwise it returns silently so the route keeps its existing NOT_FOUND /
 * VISIT_SESSION_MISMATCH / MODE_NOT_ENHANCED order. Read-only.
 */
export async function refuseTerminalVisitInScope(
  db: DbClient,
  schoolId: string,
  visitId: unknown,
  opts: { sessionId?: unknown; requireEnhanced?: boolean } = {},
): Promise<void> {
  if (typeof visitId !== 'string' || !UUID_RE.test(visitId)) return;
  const v = await db.get<{ state: string; session_id: string; mode: string | null }>(
    `SELECT v.state, v.session_id, s.mode FROM vehicle_visit v
     LEFT JOIN dismissal_session s ON s.id = v.session_id AND s.school_id = v.school_id
     WHERE v.id = ? AND v.school_id = ?`,
    [visitId.toLowerCase(), schoolId],
  );
  if (!v) return;
  if (opts.sessionId != null) {
    if (typeof opts.sessionId !== 'string' || String(v.session_id).toLowerCase() !== opts.sessionId.toLowerCase()) return;
  }
  if (opts.requireEnhanced && String(v.mode ?? '') !== 'ENHANCED_SECURITY') return;
  assertVisitStateNotTerminal(v.state);
}
