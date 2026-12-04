/**
 * TASK-P2-050 — honest hold / retain detail on TeacherView rows.
 *
 * Server shape (read from services/cloud-api, not edited):
 * - POST /v1/dismissals/:id/hold and /retain responses add disposition, reason,
 *   responsibleStaffId (+ safeDisposition on retain) on top of toDto
 *   (dismissalService.ts holdDismissal L371-376, retainDismissal L452-458).
 * - GET /v1/dismissals, GET /v1/sessions/:id/snapshot and SSE `snapshot` all use
 *   listDismissals → toDto (dismissalService.ts L30-48, L288-307; snapshotService.ts
 *   L90/L107), which carries NONE of those fields. The hold reason and retain
 *   safeDisposition are only written to audit_event.reason, not the dismissal row.
 *
 * So after any refresh / snapshot replace / reconnect the row carries only `state`.
 * We never invent a reason and never keep a client cache of it across refreshes:
 * held/retained status comes from `state` (server truth), and missing detail is
 * shown as "unavailable".
 */
import { recordedDisposition, recordedDispositionLabel, type DispositionKind } from './classroomDisposition';
import { isHeldDismissal, isRetainedDismissal } from './eligibility';
import type { DismissalDto } from './types';

export const HOLD_REASON_UNAVAILABLE = 'Hold reason unavailable (not in server list)';
export const RETAIN_REASON_UNAVAILABLE = 'Retain reason unavailable (not in server list)';
export const SAFE_DISPOSITION_UNAVAILABLE = 'Safe disposition unavailable (not in server list)';

export type DetailValue =
  | { kind: 'known'; text: string }
  | { kind: 'unavailable'; text: string };

export type SupervisionView =
  | { kind: 'none' }
  | {
      kind: 'held';
      /** Short chip label; held is never collected. */
      label: string;
      reason: DetailValue;
    }
  | {
      kind: 'retained';
      label: string;
      reason: DetailValue;
      safeDisposition: DetailValue;
    }
  | {
      /**
       * P2-131t: classroom-recorded absent / bus / walker (server row shows it). Terminal and
       * not a pickup release; handoff stays blocked via isRetainedDismissal (unchanged).
       */
      kind: 'recorded';
      disposition: DispositionKind;
      label: string;
    };

function detail(raw: unknown, unavailable: string): DetailValue {
  if (typeof raw === 'string' && raw.trim()) return { kind: 'known', text: raw.trim() };
  return { kind: 'unavailable', text: unavailable };
}

/**
 * Held / retained presentation from the row the board currently holds.
 * Status comes from `state` (present on every server DTO), so a held or
 * retained row can never render as unheld just because detail fields are missing.
 * Retained is checked first: dismissed_other_method is terminal-not-collected.
 */
export function supervisionView(d: DismissalDto): SupervisionView {
  const recorded = recordedDisposition(d);
  if (recorded) {
    return { kind: 'recorded', disposition: recorded, label: recordedDispositionLabel(recorded) };
  }
  if (isRetainedDismissal(d)) {
    return {
      kind: 'retained',
      label: 'Retained / supervised — not collected',
      reason: detail(d.reason, RETAIN_REASON_UNAVAILABLE),
      safeDisposition: detail(d.safeDisposition, SAFE_DISPOSITION_UNAVAILABLE),
    };
  }
  if (isHeldDismissal(d)) {
    return {
      kind: 'held',
      label: 'Held — not collected',
      reason: detail(d.reason, HOLD_REASON_UNAVAILABLE),
    };
  }
  return { kind: 'none' };
}

/** One-line summary for supervised-leftover lists (classroom / pickup). */
export function supervisionSummary(d: DismissalDto): string {
  const v = supervisionView(d);
  if (v.kind === 'none') return '';
  if (v.kind === 'held') return `held, not collected · ${v.reason.text}`;
  if (v.kind === 'recorded') return `${v.label} · not a pickup release`;
  return `retained, not collected · ${v.safeDisposition.text} · ${v.reason.text}`;
}

/**
 * Replace the board with a server list/snapshot (P2-030b: replace, never union).
 * Only rows in `incoming` survive. For a row present in both, the incoming row
 * wins unless the current row has a strictly higher server version — that only
 * happens when a snapshot computed before a hold/retain commit lands after the
 * action response. Keeping the newer row stops a just-held student flashing back
 * to an unheld state; it is still a server DTO, not client-invented data, and the
 * next snapshot at that version replaces it (dropping action-only fields).
 */
export function reconcileDismissals(
  current: readonly DismissalDto[],
  incoming: readonly DismissalDto[],
): DismissalDto[] {
  if (current.length === 0) return [...incoming];
  const byId = new Map(current.map((d) => [d.dismissalId, d] as const));
  return incoming.map((next) => {
    const prev = byId.get(next.dismissalId);
    if (prev && Number(prev.version) > Number(next.version)) return prev;
    return next;
  });
}

/** Apply a single action response (hold/retain/ack/…) by id; unknown ids are ignored. */
export function applyActionDismissal(
  current: readonly DismissalDto[],
  updated: DismissalDto,
): DismissalDto[] {
  return current.map((d) => (d.dismissalId === updated.dismissalId ? updated : d));
}
