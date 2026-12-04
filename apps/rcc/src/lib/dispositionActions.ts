/**
 * P2-131r Q1 / Q2 (contract P2-131a4 / P2-131a4b at main d3c97391; Q1–Q3 approved by Chandra
 * 2026-12-03 7:47 PM CT, as reported by RG Coordinator).
 *
 * Q1 record from RCC — school_admin only (RCC surface; the contract also lets classroom_staff record
 * from Teacher). Routes and bodies exactly as contracted:
 *   POST /v1/dismissals/{dismissalId}/mark-absent           { expectedVersion, reasonCode }
 *   POST /v1/dismissals/{dismissalId}/dismiss-other-method  { expectedVersion, method, reasonCode }
 *   reasonCode: DispositionReasonCode (closed; required for school_admin). Idempotency-Key required.
 * Q2 revert — school_admin only:
 *   POST /v1/dismissals/{dismissalId}/revert                { expectedVersion, reasonCode }
 *   reasonCode: DispositionRevertReasonCode (closed; required). Idempotency-Key required.
 *
 * Recording or reverting never releases a student, never clears a hold, and never grants pickup
 * authority (INV-DISP-1, INV-REVERT-1). These plans only explain a hidden/disabled control and stop
 * obviously refused sends; the server re-checks everything (plans, release history on the school
 * date, live visit bindings) and decides.
 */
import type {
  DismissalDto,
  DismissalRevertBody,
  DismissOtherMethodBody,
  DispositionReasonCode,
  DispositionRevertReasonCode,
  MarkAbsentBody,
  VisitDto,
} from '../api/types.js';
import { canRecordDispositionInRcc, canRevertDispositionInRcc, isOtherMethod } from './dispositions.js';
import { RECON_SESSION_STATUSES, VISIT_DONE_STATES } from './reconciliation.js';

export const DISPOSITION_REASON_CODES: readonly DispositionReasonCode[] = [
  'parent_contacted_school',
  'school_record',
  'classroom_report',
  'other_documented',
];
export const DISPOSITION_REASON_WORDS: Record<DispositionReasonCode, string> = {
  parent_contacted_school: 'Parent contacted the school',
  school_record: 'School record',
  classroom_report: 'Classroom report',
  other_documented: 'Other (documented)',
};

export const REVERT_REASON_CODES: readonly DispositionRevertReasonCode[] = ['recorded_in_error', 'plan_changed'];
export const REVERT_REASON_WORDS: Record<DispositionRevertReasonCode, string> = {
  recorded_in_error: 'Recorded in error',
  plan_changed: 'Plan changed',
};

/** Source states for record (DISPOSITION_SOURCE_STATES; anything else is 409 INVALID_TRANSITION). */
export const RECORD_SOURCE_STATES: readonly string[] = ['expected', 'staging_requested'];

export type RecordKind = 'absent' | 'bus' | 'walker';

export const RECORD_EFFECT_NOTE =
  'Recording absent, bus or walker is a disposition. It is not a vehicle pickup release, it does not clear a hold, and it gives nobody pickup authority. Bus and walker must match the student’s live pickup plan for today; the server checks (METHOD_MISMATCH otherwise).';
export const REVERT_EFFECT_NOTE =
  'Revert puts the student back to expected and unbound from any visit. It keeps the history, does not clear a hold, does not hand the student to anyone, and gives nobody pickup authority. The server refuses it if any release exists for the student today.';

type Blocked = { send: false; code: string; message: string };
const block = (code: string, words: string): Blocked => ({ send: false, code, message: `${code}: ${words} No request will be sent.` });

function sessionBlock(status: string | null | undefined): Blocked | null {
  if (!status) return block('SESSION_NOT_FOUND', 'No session is loaded.');
  if (status === 'closed') return block('SESSION_CLOSED', 'The session is closed.');
  if (!RECON_SESSION_STATUSES.includes(status)) return block('SESSION_NOT_ACTIVE', `The session is ${status}, not active or reopened.`);
  return null;
}

const versionOk = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1;

export function isDispositionReasonCode(v: unknown): v is DispositionReasonCode {
  return typeof v === 'string' && (DISPOSITION_REASON_CODES as readonly string[]).includes(v);
}
export function isRevertReasonCode(v: unknown): v is DispositionRevertReasonCode {
  return typeof v === 'string' && (REVERT_REASON_CODES as readonly string[]).includes(v);
}

export type RecordPlan =
  | { send: true; code: 'OK'; route: 'mark-absent'; message: string; body: MarkAbsentBody & { reasonCode: DispositionReasonCode } }
  | { send: true; code: 'OK'; route: 'dismiss-other-method'; message: string; body: DismissOtherMethodBody & { reasonCode: DispositionReasonCode } }
  | Blocked;

/** Whether the row is one the RCC may offer a record control for (state only; the server decides the rest). */
export function isRecordSource(row: Pick<DismissalDto, 'state'>): boolean {
  return RECORD_SOURCE_STATES.includes(row.state);
}

export function planRecordDisposition(input: {
  roles: readonly string[];
  sessionStatus: string | null | undefined;
  row: DismissalDto;
  kind: RecordKind;
  reasonCode: string | null | undefined;
  offline?: boolean;
}): RecordPlan {
  if (!canRecordDispositionInRcc(input.roles)) {
    return block('ROLE_DENIED', 'Recording absent, bus or walker from the RCC is school_admin only (rcc_operator may not record).');
  }
  if (input.offline) return block('OFFLINE', 'Offline. Recording is not queued.');
  const s = sessionBlock(input.sessionStatus);
  if (s) return s;
  const r = input.row;
  if (r.state === 'held') {
    return block('INVALID_TRANSITION', 'The student is held. The hold stays effective; retain is the only way out of held.');
  }
  if (!isRecordSource(r)) {
    return block('INVALID_TRANSITION', `Only an expected or staging-requested student can be recorded; this row is ${r.state}.`);
  }
  if (input.kind !== 'absent' && r.visitId != null) {
    return block('METHOD_MISMATCH', 'The student is on a car visit; bus or walker cannot be recorded. Use the plan-change workflow.');
  }
  if (!isDispositionReasonCode(input.reasonCode)) {
    return block('VALIDATION', 'Pick a reason from the list (required for school_admin).');
  }
  if (!versionOk(r.version)) return block('VERSION_REQUIRED', 'The row has no server version. Refresh.');
  if (input.kind === 'absent') {
    return {
      send: true,
      code: 'OK',
      route: 'mark-absent',
      message: `POST /v1/dismissals/{dismissalId}/mark-absent with expectedVersion ${r.version}, reasonCode ${input.reasonCode} + Idempotency-Key. ${RECORD_EFFECT_NOTE}`,
      body: { expectedVersion: r.version, reasonCode: input.reasonCode },
    };
  }
  return {
    send: true,
    code: 'OK',
    route: 'dismiss-other-method',
    message: `POST /v1/dismissals/{dismissalId}/dismiss-other-method with expectedVersion ${r.version}, method ${input.kind}, reasonCode ${input.reasonCode} + Idempotency-Key. ${RECORD_EFFECT_NOTE}`,
    body: { expectedVersion: r.version, method: input.kind, reasonCode: input.reasonCode },
  };
}

/** Revert sources (Q-A14): absent, or dismissed_other_method with otherMethod bus|walker. Not held, retained, handed_over. */
export function isRevertSource(row: Pick<DismissalDto, 'state' | 'otherMethod'>): boolean {
  if (row.state === 'absent') return true;
  return row.state === 'dismissed_other_method' && isOtherMethod(row.otherMethod);
}

export type RevertPlan =
  | { send: true; code: 'OK'; message: string; body: DismissalRevertBody }
  | Blocked;

/** Client-visible part of Q-A13: the row's visit (from the snapshot) is missing or not cancelled/exited. */
export function liveVisitBinding(row: Pick<DismissalDto, 'visitId'>, visits: readonly VisitDto[]): boolean {
  if (row.visitId == null) return false;
  const v = visits.find((x) => x.visitId === row.visitId);
  return !v || !VISIT_DONE_STATES.includes(v.state);
}

export function planRevertDisposition(input: {
  roles: readonly string[];
  sessionStatus: string | null | undefined;
  row: DismissalDto;
  visits: readonly VisitDto[];
  reasonCode: string | null | undefined;
  offline?: boolean;
}): RevertPlan {
  if (!canRevertDispositionInRcc(input.roles)) return block('ROLE_DENIED', 'Revert is school_admin only.');
  if (input.offline) return block('OFFLINE', 'Offline. Revert is not queued.');
  const s = sessionBlock(input.sessionStatus);
  if (s) return s;
  const r = input.row;
  if (!isRevertSource(r)) {
    const what =
      r.state === 'held'
        ? 'held (the hold stays; retain is the only way out of held)'
        : r.state === 'dismissed_other_method'
          ? 'retained (not a bus or walker disposition)'
          : r.state;
    return block('INVALID_TRANSITION', `Only absent, bus or walker can be reverted; this row is ${what}.`);
  }
  if (liveVisitBinding(r, input.visits)) {
    return block('INVALID_STATE', 'visit_binding_live: the student is still bound to a live visit. Cancel that visit first (or it must have exited).');
  }
  if (r.releaseCommitId != null) {
    return block('INVALID_STATE', 'release_committed: a release commit exists for this student.');
  }
  if (!isRevertReasonCode(input.reasonCode)) return block('VALIDATION', 'Pick a revert reason from the list (required).');
  if (!versionOk(r.version)) return block('VERSION_REQUIRED', 'The row has no server version. Refresh.');
  return {
    send: true,
    code: 'OK',
    message: `POST /v1/dismissals/{dismissalId}/revert with expectedVersion ${r.version}, reasonCode ${input.reasonCode} + Idempotency-Key. ${REVERT_EFFECT_NOTE}`,
    body: { expectedVersion: r.version, reasonCode: input.reasonCode },
  };
}

/**
 * Show the revert control only when every client-visible contract precondition holds (role, session
 * active/reopened, revert source, no live visit binding, no commit on the row). Release history on the
 * school date is not visible to the RCC; the server refuses with details.blockers.
 */
export function revertControlVisible(input: {
  roles: readonly string[];
  sessionStatus: string | null | undefined;
  row: DismissalDto;
  visits: readonly VisitDto[];
}): boolean {
  const p = planRevertDisposition({ ...input, reasonCode: 'recorded_in_error' });
  return p.send;
}
