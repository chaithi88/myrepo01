/**
 * Exceptions workspace (TASK-P2-031 first slice).
 * Type catalog and resolutions follow specs/03 and specs/07 and
 * docs/design/screens/rcc-exceptions.md. Do not invent guardian grants.
 * Snapshot rows only become cases when the dismissal state maps to a
 * catalog type (held → custody restriction, retained → missing student).
 * Allowed resolutions are the intersection of the server list and the
 * spec examples. A missing ExceptionCase API does not unlock extra actions.
 */

import type { DismissalDto } from '../api/types.js';
import { exceptionResolveRefusal, type ExceptionResolveRefusalCode } from './c3Actions.js';
import type { ExceptionVisitDisassociationDto } from '../api/types.js';
import { canResolveExceptions, canSeeRestrictionDetail } from './rccRoles.js';

export const EXCEPTION_TYPES = [
  'unknown_tag',
  'unreadable_plate',
  'mismatched_tag_plate',
  'duplicate_active_visit',
  'changed_driver',
  'invalid_qr',
  'missing_student',
  'custody_restriction',
  'late_parent',
  'stalled_vehicle',
  'overtaking',
  'staff_disagreement',
] as const;

export type ExceptionType = (typeof EXCEPTION_TYPES)[number];

export const EXCEPTION_TYPE_LABEL: Record<ExceptionType, string> = {
  unknown_tag: 'Unknown tag',
  unreadable_plate: 'Unreadable plate',
  mismatched_tag_plate: 'Mismatched tag/plate',
  duplicate_active_visit: 'Duplicate active visit',
  changed_driver: 'Changed driver',
  invalid_qr: 'Invalid QR',
  missing_student: 'Missing student',
  custody_restriction: 'Custody restriction',
  late_parent: 'Late parent',
  stalled_vehicle: 'Stalled vehicle',
  overtaking: 'Overtaking',
  staff_disagreement: 'Staff disagreement',
};

export type ExceptionSeverity = 'low' | 'medium' | 'high' | 'critical';

export type ExceptionCaseStatus =
  | 'open'
  | 'in_progress'
  | 'pending_secondary'
  | 'deferred'
  | 'resolved';

export type ExceptionSource = 'dismissal_snapshot' | 'exception_api';

/** Spec 07 examples. Keys are client labels until Architect publishes contracts. */
export const SPEC_RESOLUTIONS = [
  'correct_misread_plate',
  'disassociate_false_observation',
  'retain_missing_student',
  'reschedule_pickup_method',
  'reject_invalid_delegation',
  'reconcile_duplicate_visit',
] as const;

export type SpecResolution = (typeof SPEC_RESOLUTIONS)[number];

export const RESOLUTION_LABEL: Record<SpecResolution, string> = {
  correct_misread_plate: 'Correct a misread plate using approved evidence',
  disassociate_false_observation: 'Disassociate a false observation',
  retain_missing_student: 'Retain a missing student with staff ownership',
  reschedule_pickup_method: 'Reschedule a pickup method',
  reject_invalid_delegation: 'Reject invalid delegation',
  reconcile_duplicate_visit: 'Reconcile a duplicate visit',
};

/** Never offered, even if a server payload includes them. */
export const FORBIDDEN_RESOLUTIONS = [
  'grant_guardian_authority',
  'erase_history',
  'confirm_physical_handoff',
  'authorize_exit',
  'mark_collected',
] as const;

const TYPE_SET = new Set<string>(EXCEPTION_TYPES);
const SPEC_SET = new Set<string>(SPEC_RESOLUTIONS);
const FORBIDDEN_SET = new Set<string>(FORBIDDEN_RESOLUTIONS);

const NON_EXCEPTION_STATES = new Set([
  'expected',
  'staging_requested',
  'staging_acknowledged',
  'ready_for_pickup',
  'release_authorized',
  'handed_over',
  'absent',
]);

export interface ExceptionCaseView {
  exceptionId: string;
  schoolId: string;
  /** null for a session-less case (P2-041c); never ''. */
  sessionId: string | null;
  studentId: string | null;
  dismissalId: string | null;
  visitId: string | null;
  laneId: string | null;
  familyLabel: string | null;
  type: ExceptionType;
  severity: ExceptionSeverity;
  status: ExceptionCaseStatus;
  fullReason: string;
  displayReason: string;
  restrictionDetail: string | null;
  ownerName: string | null;
  evidenceSummary: string;
  policySummary: string;
  priorActions: string[];
  /** Server list filtered to spec resolutions. Empty when the API did not provide one. */
  allowedResolutions: SpecResolution[];
  secondaryReviewerRequired: boolean;
  secondaryReviewerName: string | null;
  /** Server ExceptionCase.ownerUserId (proposer for secondary approval). Absent for derived rows. */
  ownerUserId?: string | null;
  /** Server ExceptionCase.visitDisassociation (P2-042). Not resolution. */
  visitDisassociation?: ExceptionVisitDisassociationDto | null;
  openedAt: string | null;
  source: ExceptionSource;
  version: number;
}

export interface ExceptionResolveBody {
  expectedVersion: number;
  resolution: SpecResolution;
  reason: string;
}

export type ResolvePlan =
  | {
      send: true;
      code: 'OK';
      message: string;
      exceptionId: string;
      path: string;
      body: ExceptionResolveBody;
    }
  | {
      send: false;
      code:
        | 'ROLE_DENIED'
        | 'RESOLUTION_FORBIDDEN'
        | 'REASON_REQUIRED'
        | 'ALREADY_RESOLVED'
        | 'NO_SERVER_RESOLUTION'
        | ExceptionResolveRefusalCode
        | 'SECONDARY_REVIEW'
        | 'STALE'
        | 'OFFLINE';
      message: string;
      exceptionId: string;
    };

export function isExceptionType(value: string): value is ExceptionType {
  return TYPE_SET.has(value);
}

export function severityRank(severity: ExceptionSeverity): number {
  switch (severity) {
    case 'critical':
      return 0;
    case 'high':
      return 1;
    case 'medium':
      return 2;
    case 'low':
      return 3;
    default:
      return 9;
  }
}

export function caseStatusLabel(status: ExceptionCaseStatus): string {
  switch (status) {
    case 'open':
      return 'Open';
    case 'in_progress':
      return 'In progress';
    case 'pending_secondary':
      return 'Secondary review required';
    case 'deferred':
      return 'Deferred · Owned';
    case 'resolved':
      return 'Resolved · Committed';
    default:
      return status;
  }
}

export function severityLabel(severity: ExceptionSeverity): string {
  return severity;
}

function baseCase(
  d: DismissalDto,
  type: ExceptionType,
  severity: ExceptionSeverity,
  fullReason: string,
  status: ExceptionCaseStatus,
): ExceptionCaseView {
  return {
    exceptionId: `dismissal:${d.dismissalId}`,
    schoolId: d.schoolId,
    sessionId: d.sessionId,
    studentId: d.studentId,
    dismissalId: d.dismissalId,
    visitId: d.visitId,
    laneId: null,
    familyLabel: null,
    type,
    severity,
    status,
    fullReason,
    displayReason: fullReason,
    restrictionDetail: null,
    ownerName: null,
    evidenceSummary: 'Dismissal state from session snapshot (server). No ExceptionCase evidence payload.',
    policySummary: 'Server guards remain authoritative. This workspace does not write signal or handoff state.',
    priorActions: [],
    allowedResolutions: [],
    secondaryReviewerRequired: type === 'custody_restriction' || type === 'staff_disagreement',
    secondaryReviewerName: null,
    openedAt: null,
    source: 'dismissal_snapshot',
    version: d.version,
  };
}

/**
 * Map dismissal snapshot rows onto the spec catalog.
 * Live outcome states (ready / release authorized / handed over) are not cases.
 */
export function deriveExceptionsFromDismissals(
  dismissals: readonly DismissalDto[],
  opts?: { sessionId?: string },
): ExceptionCaseView[] {
  const out: ExceptionCaseView[] = [];
  for (const d of dismissals) {
    if (opts?.sessionId && d.sessionId !== opts.sessionId) continue;
    if (NON_EXCEPTION_STATES.has(d.state)) continue;
    if (d.state === 'held') {
      const item = baseCase(
        d,
        'custody_restriction',
        'critical',
        'Release blocked',
        'open',
      );
      item.restrictionDetail =
        'Hold narrative is not on the dismissal read model. Do not invent a custody story.';
      item.evidenceSummary = 'Student dismissal state is held on the session snapshot.';
      item.policySummary =
        'Custody restriction stays masked. No client resolution grants guardian authority or clears the hold.';
      out.push(item);
    } else if (d.state === 'dismissed_other_method') {
      const item = baseCase(
        d,
        'missing_student',
        'high',
        'Retained / other method (not collected). Not Handed over and not Release authorized.',
        'deferred',
      );
      item.evidenceSummary = 'Dismissal state is dismissed_other_method (retain). Not a physical handoff.';
      item.policySummary = 'Do not mark collected to clear the case.';
      item.priorActions = ['retain recorded on dismissal state (owner not on snapshot)'];
      out.push(item);
    }
  }
  return out;
}

export function maskException(item: ExceptionCaseView, roles: readonly string[]): ExceptionCaseView {
  if (item.type === 'custody_restriction') {
    return { ...item, displayReason: 'Release blocked', restrictionDetail: null };
  }
  if (!item.restrictionDetail) return { ...item, displayReason: item.fullReason };
  if (canSeeRestrictionDetail(roles)) {
    return {
      ...item,
      displayReason: `${item.fullReason}. Detail withheld from this surface even for reviewers — use the audited school record, not this client.`,
    };
  }
  return { ...item, displayReason: 'Release blocked' };
}

export function maskExceptions(
  items: readonly ExceptionCaseView[],
  roles: readonly string[],
): ExceptionCaseView[] {
  return items.map((item) => maskException(item, roles));
}

export function mergeExceptionSources(
  derived: readonly ExceptionCaseView[],
  apiItems: readonly ExceptionCaseView[] | null,
): ExceptionCaseView[] {
  if (!apiItems) return [...derived];
  const covered = new Set(
    apiItems.map((item) => item.dismissalId).filter((id): id is string => Boolean(id)),
  );
  const extras = derived.filter((item) => !item.dismissalId || !covered.has(item.dismissalId));
  return [...apiItems, ...extras];
}

export function sortExceptions(items: readonly ExceptionCaseView[]): ExceptionCaseView[] {
  return [...items].sort((a, b) => {
    const bySeverity = severityRank(a.severity) - severityRank(b.severity);
    if (bySeverity !== 0) return bySeverity;
    const aTime = a.openedAt ?? '';
    const bTime = b.openedAt ?? '';
    if (aTime !== bTime) return aTime < bTime ? -1 : 1;
    return a.exceptionId < b.exceptionId ? -1 : a.exceptionId > b.exceptionId ? 1 : 0;
  });
}

export function ageLabel(openedAt: string | null, nowMs: number): string {
  if (!openedAt) return 'Age unknown';
  const then = Date.parse(openedAt);
  if (Number.isNaN(then)) return 'Age unknown';
  const minutes = Math.max(0, Math.floor((nowMs - then) / 60000));
  if (minutes < 1) return 'Age < 1 min';
  if (minutes < 60) return `Age ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return `Age ${hours} h`;
}

export interface ExceptionFilter {
  severity?: ExceptionSeverity | 'all';
  laneId?: string | 'all';
  owner?: 'all' | 'unassigned' | 'assigned';
  type?: ExceptionType | 'all';
  /** Minimum age in minutes. Unknown age is excluded when set. */
  minAgeMinutes?: number | null;
  nowMs?: number;
}

export function filterExceptions(
  items: readonly ExceptionCaseView[],
  filter: ExceptionFilter,
): ExceptionCaseView[] {
  return items.filter((item) => {
    if (filter.severity && filter.severity !== 'all' && item.severity !== filter.severity) {
      return false;
    }
    if (filter.type && filter.type !== 'all' && item.type !== filter.type) return false;
    if (filter.laneId && filter.laneId !== 'all' && item.laneId !== filter.laneId) return false;
    if (filter.owner === 'unassigned' && item.ownerName) return false;
    if (filter.owner === 'assigned' && !item.ownerName) return false;
    if (filter.minAgeMinutes != null && filter.minAgeMinutes > 0) {
      if (!item.openedAt || filter.nowMs == null) return false;
      const then = Date.parse(item.openedAt);
      if (Number.isNaN(then)) return false;
      const minutes = (filter.nowMs - then) / 60000;
      if (minutes < filter.minAgeMinutes) return false;
    }
    return true;
  });
}

export function sanitizeAllowedResolutions(raw: readonly string[] | null | undefined): SpecResolution[] {
  if (!raw) return [];
  const out: SpecResolution[] = [];
  for (const value of raw) {
    if (FORBIDDEN_SET.has(value)) continue;
    if (!SPEC_SET.has(value)) continue;
    if (!out.includes(value as SpecResolution)) out.push(value as SpecResolution);
  }
  return out;
}

export function decideExceptionResolve(input: {
  roles: readonly string[];
  item: ExceptionCaseView;
  resolution: string;
  reason: string;
  stale?: boolean;
  offline?: boolean;
}): ResolvePlan {
  const exceptionId = input.item.exceptionId;
  if (input.offline) {
    return {
      send: false,
      code: 'OFFLINE',
      exceptionId,
      message: 'Offline. Resolutions are not queued for replay.',
    };
  }
  if (input.stale) {
    return {
      send: false,
      code: 'STALE',
      exceptionId,
      message: 'View may be out of date. Refresh before resolve. Stale release is not replayed.',
    };
  }
  if (input.item.status === 'resolved') {
    return {
      send: false,
      code: 'ALREADY_RESOLVED',
      exceptionId,
      message: 'Case is already resolved. History is not erased or rewritten.',
    };
  }
  if (!canResolveExceptions(input.roles)) {
    return {
      send: false,
      code: 'ROLE_DENIED',
      exceptionId,
      message:
        'Resolve requires exception_operator. The signed actor cannot mutate. No request will be sent.',
    };
  }
  if (FORBIDDEN_SET.has(input.resolution) || !SPEC_SET.has(input.resolution)) {
    return {
      send: false,
      code: 'RESOLUTION_FORBIDDEN',
      exceptionId,
      message:
        'This resolution cannot grant guardian authority, erase history, confirm handoff, or actuate a signal.',
    };
  }
  // P2-041 frozen map: a typed reviewer name is not approval, and this client
  // does not POST /v1/exceptions/{id}/resolve for any catalog type.
  const refusal = exceptionResolveRefusal(input.item.type);
  return {
    send: false,
    code: refusal.code,
    exceptionId,
    message: refusal.message,
  };
}

export function apiExceptionToView(raw: {
  exceptionId: string;
  schoolId: string;
  sessionId: string | null;
  studentId?: string | null;
  dismissalId?: string | null;
  visitId?: string | null;
  laneId?: string | null;
  familyLabel?: string | null;
  type: string;
  severity?: ExceptionSeverity;
  status?: ExceptionCaseStatus;
  reason: string;
  restrictionDetail?: string | null;
  ownerName?: string | null;
  evidenceSummary?: string | null;
  policySummary?: string | null;
  priorActions?: string[] | null;
  allowedResolutions?: string[] | null;
  secondaryReviewerRequired?: boolean;
  secondaryReviewerName?: string | null;
  ownerUserId?: string | null;
  visitDisassociation?: ExceptionVisitDisassociationDto | null;
  openedAt?: string | null;
  version: number;
}): ExceptionCaseView | null {
  if (!isExceptionType(raw.type)) return null;
  const severity = raw.severity ?? 'medium';
  return {
    exceptionId: raw.exceptionId,
    schoolId: raw.schoolId,
    sessionId: raw.sessionId || null,
    studentId: raw.studentId ?? null,
    dismissalId: raw.dismissalId ?? null,
    visitId: raw.visitId ?? null,
    laneId: raw.laneId ?? null,
    familyLabel: raw.familyLabel ?? null,
    type: raw.type,
    severity,
    status: raw.status ?? 'open',
    fullReason: raw.reason,
    displayReason: raw.reason,
    restrictionDetail: raw.restrictionDetail ?? null,
    ownerName: raw.ownerName ?? null,
    evidenceSummary: raw.evidenceSummary ?? 'Evidence not provided.',
    policySummary: raw.policySummary ?? 'Policy text not provided by the server.',
    priorActions: raw.priorActions ?? [],
    allowedResolutions: sanitizeAllowedResolutions(raw.allowedResolutions),
    secondaryReviewerRequired: Boolean(raw.secondaryReviewerRequired),
    secondaryReviewerName: raw.secondaryReviewerName ?? null,
    ownerUserId: raw.ownerUserId ?? null,
    visitDisassociation: raw.visitDisassociation ?? null,
    openedAt: raw.openedAt ?? null,
    source: 'exception_api',
    version: raw.version,
  };
}

export function unresolvedCount(items: readonly ExceptionCaseView[]): number {
  return items.filter((item) => item.status !== 'resolved').length;
}
