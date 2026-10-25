/**
 * TASK-P2-096 (RG-016 PRD-009.2): "RCC must identify who remains."
 *
 * Renders the 409 DISPOSITION_INCOMPLETE `details` from POST /v1/sessions/{id}/close, per the
 * contract schema DispositionIncompleteError frozen by Architect at 3e45faa (P2-097 part 4):
 *   details: { remainingCount, remainingStudents: [{ studentId, displayName, dismissalId, state }] }
 * - details is closed (only those two keys); the list is complete and never truncated;
 *   remainingCount == remainingStudents.length.
 * - The server sorts by displayName (case-insensitive) then studentId. The RCC keeps that order.
 * - state is a non-terminal dismissal state; unknown values are shown raw.
 * - When details is absent or not in that shape, the RCC shows the existing generic message.
 * - The error `message` string is never parsed.
 * The close route is school_admin only and school-scoped, so only a school_admin ever receives it.
 * On main 1fe6030 the server does not send details yet (Backend P2-094 pending).
 */

export type RemainingStudent = {
  studentId: string;
  displayName: string;
  dismissalId: string;
  state: string;
};

export type RemainingStudents = {
  remainingCount: number;
  remainingStudents: RemainingStudent[];
};

export const REMAINING_STATE_WORDS: Record<string, string> = {
  expected: 'Expected today; staging not requested yet',
  staging_requested: 'Staging requested; classroom has not acknowledged',
  staging_acknowledged: 'Staging acknowledged; not yet ready for pickup',
  ready_for_pickup: 'Ready for pickup; not handed over',
  release_authorized: 'Release authorized; physical handoff not confirmed',
};

/** Plain words for a remaining student's state. Unknown values are shown raw, never dropped. */
export function remainingStateWords(state: string): string {
  return REMAINING_STATE_WORDS[state] ?? `Unrecognized state (${state})`;
}

const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

/**
 * The structured list from a close error, or null to fall back to the generic message.
 * Only for code DISPOSITION_INCOMPLETE. Malformed entries make the whole list null rather than
 * showing a partial list as if it were complete.
 */
export function remainingStudentsFromError(code: string, details: unknown): RemainingStudents | null {
  if (code !== 'DISPOSITION_INCOMPLETE') return null;
  if (!details || typeof details !== 'object' || Array.isArray(details)) return null;
  const d = details as { remainingCount?: unknown; remainingStudents?: unknown };
  if (!Array.isArray(d.remainingStudents) || d.remainingStudents.length === 0) return null;
  const rows: RemainingStudent[] = [];
  for (const raw of d.remainingStudents) {
    if (!raw || typeof raw !== 'object') return null;
    const r = raw as Record<string, unknown>;
    if (!isText(r.studentId) || !isText(r.displayName) || !isText(r.dismissalId) || !isText(r.state)) return null;
    rows.push({ studentId: r.studentId, displayName: r.displayName, dismissalId: r.dismissalId, state: r.state });
  }
  const remainingCount =
    typeof d.remainingCount === 'number' && Number.isInteger(d.remainingCount) ? d.remainingCount : rows.length;
  return { remainingCount, remainingStudents: rows };
}

export function remainingSummaryText(r: RemainingStudents): string {
  const n = r.remainingStudents.length;
  const base = `${n} student${n === 1 ? '' : 's'} still need${n === 1 ? 's' : ''} a final disposition before close.`;
  return r.remainingCount === n
    ? base
    : `${base} The server reported remainingCount ${r.remainingCount}, which does not match the ${n} listed.`;
}
