/**
 * P2-044 RCC binding of P2-042 session close and reopen (main 2933d60).
 * Routes: POST /v1/sessions/{sessionId}/close and POST /v1/sessions/{sessionId}/reopen.
 * school_admin only. Delegated RCC close is not enabled: rcc_operator,
 * exception_operator, and every other role never send.
 *
 * expectedVersion is always the server-provided session version. When the
 * client has no server version it does not send (VERSION_REQUIRED shown locally).
 * Reopen reasons are fixed choices. RG-016 stays open.
 *
 * P2-070: close acknowledgements bind to the contract on main (UnresolvedCaseAcknowledgement:
 * reasonForRemainingOpen and nextFollowUp are `{ type: string, minLength: 1 }`, i.e. free text).
 * They are short operational lines (single-line inputs, no textarea), sent exactly as typed.
 * Cap: maxLength 500 on both fields, per the contract on main (Architect P2-065a 7ef8ff7, merged
 * 921e917). Over 500 is 422 VALIDATION (no named code); exactly 500 is accepted.
 * Counting rule: OpenAPI/JSON Schema maxLength counts Unicode code points, the same rule the
 * server already uses for other 500 caps (util/textLimits.ts), so the RCC counts code points
 * (Array.from), not String.length. Nothing is ever truncated; an over-limit field blocks the
 * send with a plain message.
 */
import { SERVER_CODE_COPY, explainServerCode } from './serverCodes.js';

export const SESSION_CLOSE_ROLE = 'school_admin';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Fixed reopen reasons (P2-044) plus P2-124 "Other".
 * Chandra 2026-11-07 item 11 / P2-120b: existing RCC list + "Other"; "Other" requires
 * `reasonExplanation` (exact contract field name). Client: trimmed length >= 10, input <= 500,
 * not whitespace-only. Server authoritative (trim >= 10 -> 422 REASON_EXPLANATION_REQUIRED).
 * Fixed choices are sent as-is. Never replay commands; completed handoffs unchanged (REOPEN_DOES_NOT).
 */
export const REOPEN_REASONS = [
  'Closed before all dispositions were confirmed',
  'Reconciliation found a late correction',
  'Unresolved case needs an audited follow-up in session',
] as const;

/** Select value for free-text reopen; never sent as the reason body by itself. */
export const REOPEN_REASON_OTHER = 'Other' as const;

/** All selectable reopen choices (fixed list + Other). */
export const REOPEN_REASON_CHOICES = [...REOPEN_REASONS, REOPEN_REASON_OTHER] as const;

/** Meaningful explanation minimum after trim (Unicode code points). P2-120b / OpenAPI. */
export const REOPEN_OTHER_MIN_LENGTH = 10;

export const REOPEN_OTHER_HELP =
  'Other requires reasonExplanation: at least 10 characters after trimming, at most 500, not only spaces.';

/**
 * P2-044 example acknowledgement lines. Since P2-070 the fields are free text (contract shape);
 * these are no longer enforced, kept only as known-good synthetic values for tests.
 */
export const REMAINING_OPEN_REASONS = [
  'Awaiting a workflow that is not available this wave',
  'Awaiting staff follow-up',
  'Awaiting school record review',
] as const;

/** P2-044 example next follow-up lines (not enforced since P2-070). */
export const NEXT_FOLLOW_UPS = [
  'Front office reviews next school day',
  'Exception operator reviews next school day',
  'School admin reviews this week',
] as const;

export const CLOSE_DOES_NOT =
  'Close does not resolve cases, clear holds, mark students collected, replay commands, restore consumed authorizations, or change handoff status. Unresolved cases remain open.';

export const REOPEN_DOES_NOT =
  'Reopen is a new audited action. It does not rewrite the closure report, replay signal commands, restore consumed authorizations, or change handoff status.';

const ROLE_BLOCK =
  'ROLE_DENIED: only school_admin may close or reopen a session. Delegated RCC close is not enabled. No request will be sent.';

/** Server codes from POST /close and /reopen, via the shared readable-reason map. */
export const SESSION_ERROR_COPY: Record<string, string> = SERVER_CODE_COPY;

export function explainSessionError(code: string, message?: string): string {
  return explainServerCode(code, message);
}

/**
 * The close request still requires reconciliationReportId (uuid) on db97209. The server stores it
 * on the closure report. It is not proof and reconciles nothing: the server itself checks every
 * visit and batch at close (409 RECONCILIATION_INCOMPLETE).
 */
export const RECONCILIATION_REFERENCE_COPY =
  'Reconciliation is computed by the server from visits and batches at close. The reference id below is only stored on the closure report; it is not proof and does not reconcile anything.';

/** P2-070 client cap per acknowledgement field. */
export const ACK_TEXT_MAX_LENGTH = 500;

export const ACK_TEXT_HELP = 'Operational note only, no custody details. Up to 500 characters.';

/** Counting rule: Unicode code points (JSON Schema maxLength), so one emoji counts as one. */
export function ackTextLength(value: string): number {
  return Array.from(value).length;
}

export function ackTextOverLimit(value: string): boolean {
  return ackTextLength(value) > ACK_TEXT_MAX_LENGTH;
}

const ACK_FIELD_LABEL = {
  reasonForRemainingOpen: 'Reason it remains open',
  nextFollowUp: 'Next follow-up',
} as const;

/** Plain-language over-limit message with the count and the limit. Never cuts the text. */
export function ackTooLongMessage(field: keyof typeof ACK_FIELD_LABEL, value: string): string {
  return `${ACK_FIELD_LABEL[field]} is ${ackTextLength(value)} characters; the limit is ${ACK_TEXT_MAX_LENGTH}. Shorten it to close. Nothing was cut.`;
}

export interface SessionCloseAck {
  caseId: string;
  reasonForRemainingOpen: string;
  nextFollowUp: string;
}

export type SessionClosePlan =
  | {
      send: true;
      code: 'OK';
      message: string;
      path: string;
      body: {
        expectedVersion: number;
        reconciliationReportId: string;
        unresolvedCaseAcknowledgements: SessionCloseAck[];
      };
    }
  | {
      send: false;
      code:
        | 'ROLE_DENIED'
        | 'VERSION_REQUIRED'
        | 'ALREADY_CLOSED'
        | 'RECONCILIATION_REFERENCE_REQUIRED'
        | 'DISPOSITION_INCOMPLETE'
        | 'HELD_STAFF_REQUIRED'
        | 'RECONCILIATION_INCOMPLETE'
        | 'ACKNOWLEDGEMENT_INCOMPLETE'
        | 'ACKNOWLEDGEMENT_TOO_LONG'
        | 'OFFLINE';
      message: string;
    };

function isChoice(value: string, choices: readonly string[]): boolean {
  return choices.includes(value);
}

export function planSessionClose(input: {
  roles: readonly string[];
  sessionId: string | null;
  sessionStatus: string | null;
  /** Server-provided session version only. Null when the client has none. */
  serverVersion: number | null | undefined;
  reconciliationReportId: string;
  unresolvedCaseIds: readonly string[];
  acknowledgements: readonly SessionCloseAck[];
  offline?: boolean;
  /**
   * Earliest close step the loaded snapshot says would fail (P2-131a7 order: DISPOSITION_INCOMPLETE,
   * HELD_STAFF_REQUIRED, RECONCILIATION_INCOMPLETE, then ACKNOWLEDGEMENT_INCOMPLETE). When the
   * acknowledgement form is also incomplete, the earlier step is named first and acknowledgement is
   * never reported ahead of it.
   */
  earlierBlocker?: { code: 'DISPOSITION_INCOMPLETE' | 'HELD_STAFF_REQUIRED' | 'RECONCILIATION_INCOMPLETE'; words: string } | null;
}): SessionClosePlan {
  if (!input.roles.includes(SESSION_CLOSE_ROLE)) {
    return { send: false, code: 'ROLE_DENIED', message: ROLE_BLOCK };
  }
  if (input.offline) {
    return { send: false, code: 'OFFLINE', message: 'Offline. Close is not queued. No request will be sent.' };
  }
  if (
    !input.sessionId ||
    input.serverVersion == null ||
    !Number.isInteger(input.serverVersion) ||
    input.serverVersion < 1
  ) {
    return {
      send: false,
      code: 'VERSION_REQUIRED',
      message: `VERSION_REQUIRED: ${SESSION_ERROR_COPY.VERSION_REQUIRED} The client does not invent a version. No request will be sent.`,
    };
  }
  if (input.sessionStatus === 'closed') {
    return {
      send: false,
      code: 'ALREADY_CLOSED',
      message: `ALREADY_CLOSED: ${SESSION_ERROR_COPY.ALREADY_CLOSED} No request will be sent.`,
    };
  }
  const recon = input.reconciliationReportId.trim();
  if (!UUID_RE.test(recon)) {
    return {
      send: false,
      code: 'RECONCILIATION_REFERENCE_REQUIRED',
      message:
        'The close request requires a reference id (uuid) that the server stores on the closure report. It is not proof and does not reconcile anything; the client does not generate one. No request will be sent.',
    };
  }
  const acks: SessionCloseAck[] = [];
  for (const caseId of input.unresolvedCaseIds) {
    const ack = input.acknowledgements.find((row) => row.caseId === caseId);
    if (!ack || !ack.reasonForRemainingOpen.trim() || !ack.nextFollowUp.trim()) {
      if (input.earlierBlocker) {
        return {
          send: false,
          code: input.earlierBlocker.code,
          message: `${input.earlierBlocker.code}: ${input.earlierBlocker.words}. This comes before ACKNOWLEDGEMENT_INCOMPLETE, which is checked last. No request will be sent.`,
        };
      }
      return {
        send: false,
        code: 'ACKNOWLEDGEMENT_INCOMPLETE',
        message: `ACKNOWLEDGEMENT_INCOMPLETE: enter a reason and a next follow-up for every unresolved case. No request will be sent.`,
      };
    }
    for (const field of ['reasonForRemainingOpen', 'nextFollowUp'] as const) {
      if (ackTextOverLimit(ack[field])) {
        return {
          send: false,
          code: 'ACKNOWLEDGEMENT_TOO_LONG',
          message: `ACKNOWLEDGEMENT_TOO_LONG: case ${caseId}: ${ackTooLongMessage(field, ack[field])} No request will be sent.`,
        };
      }
    }
    acks.push({
      caseId,
      reasonForRemainingOpen: ack.reasonForRemainingOpen,
      nextFollowUp: ack.nextFollowUp,
    });
  }
  return {
    send: true,
    code: 'OK',
    message: `POST /v1/sessions/{sessionId}/close as school_admin with server version ${input.serverVersion}. ${CLOSE_DOES_NOT}`,
    path: `/v1/sessions/${encodeURIComponent(input.sessionId)}/close`,
    body: {
      expectedVersion: input.serverVersion,
      reconciliationReportId: recon,
      unresolvedCaseAcknowledgements: acks,
    },
  };
}

export type SessionReopenPlan =
  | {
      send: true;
      code: 'OK';
      message: string;
      path: string;
      body: ReopenSessionBody;
    }
  | {
      send: false;
      code:
        | 'ROLE_DENIED'
        | 'VERSION_REQUIRED'
        | 'NOT_CLOSED'
        | 'REASON_REQUIRED'
        | 'REASON_EXPLANATION_REQUIRED'
        | 'OFFLINE';
      message: string;
    };

/** Resolve the audit reason string from a fixed choice or Other + explanation. */
export type ReopenSessionBody =
  | { expectedVersion: number; reason: (typeof REOPEN_REASONS)[number] }
  | { expectedVersion: number; reason: typeof REOPEN_REASON_OTHER; reasonExplanation: string };

export function resolveReopenReason(choice: string, otherExplanation: string = ''): {
  ok: true;
  reason: string;
  reasonExplanation?: string;
} | {
  ok: false;
  code: 'REASON_REQUIRED' | 'REASON_EXPLANATION_REQUIRED';
  message: string;
} {
  if (isChoice(choice, REOPEN_REASONS)) {
    return { ok: true, reason: choice };
  }
  if (choice === REOPEN_REASON_OTHER) {
    const raw = otherExplanation ?? '';
    const rawLen = Array.from(raw).length;
    if (rawLen > ACK_TEXT_MAX_LENGTH) {
      return {
        ok: false,
        code: 'REASON_EXPLANATION_REQUIRED',
        message: `REASON_EXPLANATION_REQUIRED: reasonExplanation is ${rawLen} characters; the limit is ${ACK_TEXT_MAX_LENGTH}. No request will be sent.`,
      };
    }
    const expl = raw.trim();
    if (!expl) {
      return {
        ok: false,
        code: 'REASON_EXPLANATION_REQUIRED',
        message:
          'REASON_EXPLANATION_REQUIRED: Other requires a meaningful explanation in reasonExplanation (empty or only spaces is not accepted). No request will be sent.',
      };
    }
    const trimmedLen = Array.from(expl).length;
    if (trimmedLen < REOPEN_OTHER_MIN_LENGTH) {
      return {
        ok: false,
        code: 'REASON_EXPLANATION_REQUIRED',
        message: `REASON_EXPLANATION_REQUIRED: reasonExplanation is ${trimmedLen} characters after trimming; need at least ${REOPEN_OTHER_MIN_LENGTH}. No request will be sent.`,
      };
    }
    return { ok: true, reason: REOPEN_REASON_OTHER, reasonExplanation: expl };
  }
  return {
    ok: false,
    code: 'REASON_REQUIRED',
    message: 'REASON_REQUIRED: choose a reopen reason (or Other with an explanation). No request will be sent.',
  };
}

export function planSessionReopen(input: {
  roles: readonly string[];
  sessionId: string | null;
  sessionStatus: string | null;
  serverVersion: number | null | undefined;
  /** Fixed reopen reason, or REOPEN_REASON_OTHER. */
  reason: string;
  /** Required when reason is Other; ignored for fixed choices. */
  otherExplanation?: string;
  offline?: boolean;
}): SessionReopenPlan {
  if (!input.roles.includes(SESSION_CLOSE_ROLE)) {
    return { send: false, code: 'ROLE_DENIED', message: ROLE_BLOCK };
  }
  if (input.offline) {
    return { send: false, code: 'OFFLINE', message: 'Offline. Reopen is not queued. No request will be sent.' };
  }
  if (
    !input.sessionId ||
    input.serverVersion == null ||
    !Number.isInteger(input.serverVersion) ||
    input.serverVersion < 1
  ) {
    return {
      send: false,
      code: 'VERSION_REQUIRED',
      message: `VERSION_REQUIRED: ${SESSION_ERROR_COPY.VERSION_REQUIRED} The client does not invent a version. No request will be sent.`,
    };
  }
  if (input.sessionStatus !== 'closed') {
    return {
      send: false,
      code: 'NOT_CLOSED',
      message: `NOT_CLOSED: ${SESSION_ERROR_COPY.NOT_CLOSED} No request will be sent.`,
    };
  }
  const resolved = resolveReopenReason(input.reason, input.otherExplanation ?? '');
  if (!resolved.ok) {
    return { send: false, code: resolved.code, message: resolved.message };
  }
  const body: ReopenSessionBody =
    resolved.reason === REOPEN_REASON_OTHER && resolved.reasonExplanation
      ? {
          expectedVersion: input.serverVersion,
          reason: REOPEN_REASON_OTHER,
          reasonExplanation: resolved.reasonExplanation,
        }
      : {
          expectedVersion: input.serverVersion,
          reason: resolved.reason as (typeof REOPEN_REASONS)[number],
        };
  return {
    send: true,
    code: 'OK',
    message: `POST /v1/sessions/{sessionId}/reopen as school_admin with server version ${input.serverVersion}. ${REOPEN_DOES_NOT}`,
    path: `/v1/sessions/${encodeURIComponent(input.sessionId)}/reopen`,
    body,
  };
}
