/**
 * P2-124 / Chandra decision 10: Retain must collect reason + responsible staff + safe disposition.
 * Neither Hold nor Retain reads as collected. No permission changes (roles stay pickup_staff /
 * rcc_operator as contracted). Body matches RetainDismissalRequest on main (P2-048i):
 * expectedVersion, reason, responsibleStaffId, safeDisposition — all required, maxLength 500.
 * No custody narrative. No bay fields. Server validates staff is active at the school.
 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const RETAIN_TEXT_MAX_LENGTH = 500;

/** Operational safe-disposition examples for the synthetic RCC (free string on the server). */
export const SAFE_DISPOSITION_EXAMPLES = [
  'office_supervised',
  'classroom_supervised',
  'front_desk_waiting',
] as const;

export interface RetainDismissalBody {
  expectedVersion: number;
  reason: string;
  responsibleStaffId: string;
  safeDisposition: string;
}

export type RetainBodyPlan =
  | { ok: true; body: RetainDismissalBody }
  | {
      ok: false;
      code:
        | 'REASON_REQUIRED'
        | 'RESPONSIBLE_STAFF_REQUIRED'
        | 'RESPONSIBLE_STAFF_INVALID'
        | 'SAFE_DISPOSITION_REQUIRED'
        | 'VALIDATION';
      message: string;
    };

function textLen(value: string): number {
  return Array.from(value).length;
}

export function buildRetainDismissalBody(input: {
  expectedVersion: number;
  reason: string;
  responsibleStaffId: string;
  safeDisposition: string;
}): RetainBodyPlan {
  const reason = input.reason?.trim() ?? '';
  const staff = input.responsibleStaffId?.trim() ?? '';
  const safe = input.safeDisposition?.trim() ?? '';

  if (!reason) {
    return {
      ok: false,
      code: 'REASON_REQUIRED',
      message: 'REASON_REQUIRED: enter a retain reason. Retain is not collected. No request will be sent.',
    };
  }
  if (textLen(reason) > RETAIN_TEXT_MAX_LENGTH) {
    return {
      ok: false,
      code: 'VALIDATION',
      message: `VALIDATION: reason is ${textLen(reason)} characters; the limit is ${RETAIN_TEXT_MAX_LENGTH}. No request will be sent.`,
    };
  }
  if (!staff) {
    return {
      ok: false,
      code: 'RESPONSIBLE_STAFF_REQUIRED',
      message:
        'RESPONSIBLE_STAFF_REQUIRED: name the responsible staff member (active staff at this school). No request will be sent.',
    };
  }
  if (!UUID_RE.test(staff)) {
    return {
      ok: false,
      code: 'RESPONSIBLE_STAFF_INVALID',
      message: 'RESPONSIBLE_STAFF_INVALID: responsible staff must be a staff user id. No request will be sent.',
    };
  }
  if (!safe) {
    return {
      ok: false,
      code: 'SAFE_DISPOSITION_REQUIRED',
      message:
        'SAFE_DISPOSITION_REQUIRED: enter a safe disposition (where the student will be supervised). Retain is not collected. No request will be sent.',
    };
  }
  if (textLen(safe) > RETAIN_TEXT_MAX_LENGTH) {
    return {
      ok: false,
      code: 'VALIDATION',
      message: `VALIDATION: safeDisposition is ${textLen(safe)} characters; the limit is ${RETAIN_TEXT_MAX_LENGTH}. No request will be sent.`,
    };
  }
  if (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) {
    return {
      ok: false,
      code: 'VALIDATION',
      message: 'VALIDATION: expectedVersion must be a server version ≥ 1. No request will be sent.',
    };
  }
  return {
    ok: true,
    body: {
      expectedVersion: input.expectedVersion,
      reason,
      responsibleStaffId: staff,
      safeDisposition: safe,
    },
  };
}
