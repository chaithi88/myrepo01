/**
 * P2-044 RCC binding of P2-042 session close and reopen (main 2933d60).
 * Routes: POST /v1/sessions/{sessionId}/close and POST /v1/sessions/{sessionId}/reopen.
 * school_admin only. Delegated RCC close is not enabled: rcc_operator,
 * exception_operator, and every other role never send.
 *
 * expectedVersion is always the server-provided session version. When the
 * client has no server version it does not send (VERSION_REQUIRED shown locally).
 * Reasons are fixed choices, not free text (no narrative field). RG-016 stays open.
 */

export const SESSION_CLOSE_ROLE = 'school_admin';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Fixed reopen reasons. Not free text. */
export const REOPEN_REASONS = [
  'Closed before all dispositions were confirmed',
  'Reconciliation found a late correction',
  'Unresolved case needs an audited follow-up in session',
] as const;

/** Fixed reasons a case remains open at close. Not free text, not custody detail. */
export const REMAINING_OPEN_REASONS = [
  'Awaiting a workflow that is not available this wave',
  'Awaiting staff follow-up',
  'Awaiting school record review',
] as const;

/** Fixed next follow-up choices. */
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

/** Server codes from POST /close and /reopen with operator-facing reasons. */
export const SESSION_ERROR_COPY: Record<string, string> = {
  DISPOSITION_INCOMPLETE: 'A student has no terminal disposition yet.',
  HELD_STAFF_REQUIRED: 'A held student needs named responsible staff (set on the hold).',
  RECONCILIATION_INCOMPLETE: 'A visit or batch is not reconciled on the authoritative rows.',
  ACKNOWLEDGEMENT_INCOMPLETE:
    'Each unresolved case needs a named owner and exactly one acknowledgement.',
  STALE_VERSION: 'The session changed since it was loaded. Refresh to get the current version. Not retried automatically.',
  VERSION_REQUIRED: 'No server session version was sent. Refresh before trying again.',
  ALREADY_CLOSED: 'The session is already closed.',
  NOT_CLOSED: 'Only a closed session can be reopened.',
  IDEMPOTENCY_CONFLICT: 'This idempotency key was already used with a different body.',
  INVALID_STATE: 'The session is not in a state that can be closed.',
  REASON_REQUIRED: 'Reopen needs a reason.',
  ROLE_DENIED: 'Only school_admin may close or reopen.',
  RESTRICTION_DETAIL_FORBIDDEN: 'Custody text is not accepted.',
  CLOSE_EFFECT_FORBIDDEN: 'Close and reopen do not clear holds, resolve cases, or mark collected.',
  SESSION_NOT_FOUND: 'Session not found in this school.',
  VALIDATION: 'The request was rejected as invalid.',
};

export function explainSessionError(code: string, message?: string): string {
  const copy = SESSION_ERROR_COPY[code] ?? 'The server refused the request.';
  return `${code}: ${copy}${message ? ` (${message})` : ''}`;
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
        | 'RECONCILIATION_REPORT_ID_REQUIRED'
        | 'ACKNOWLEDGEMENT_INCOMPLETE'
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
      code: 'RECONCILIATION_REPORT_ID_REQUIRED',
      message:
        'Enter the reconciliation report id (uuid). The server stores it on the closure report; it is not proof of reconciliation and the client does not generate one. No request will be sent.',
    };
  }
  const acks: SessionCloseAck[] = [];
  for (const caseId of input.unresolvedCaseIds) {
    const ack = input.acknowledgements.find((row) => row.caseId === caseId);
    if (
      !ack ||
      !isChoice(ack.reasonForRemainingOpen, REMAINING_OPEN_REASONS) ||
      !isChoice(ack.nextFollowUp, NEXT_FOLLOW_UPS)
    ) {
      return {
        send: false,
        code: 'ACKNOWLEDGEMENT_INCOMPLETE',
        message: `ACKNOWLEDGEMENT_INCOMPLETE: choose a reason and a next follow-up for every unresolved case. No request will be sent.`,
      };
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
      body: { expectedVersion: number; reason: string };
    }
  | {
      send: false;
      code: 'ROLE_DENIED' | 'VERSION_REQUIRED' | 'NOT_CLOSED' | 'REASON_REQUIRED' | 'OFFLINE';
      message: string;
    };

export function planSessionReopen(input: {
  roles: readonly string[];
  sessionId: string | null;
  sessionStatus: string | null;
  serverVersion: number | null | undefined;
  reason: string;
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
  if (!isChoice(input.reason, REOPEN_REASONS)) {
    return {
      send: false,
      code: 'REASON_REQUIRED',
      message: 'REASON_REQUIRED: choose a reopen reason. No request will be sent.',
    };
  }
  return {
    send: true,
    code: 'OK',
    message: `POST /v1/sessions/{sessionId}/reopen as school_admin with server version ${input.serverVersion}. ${REOPEN_DOES_NOT}`,
    path: `/v1/sessions/${encodeURIComponent(input.sessionId)}/reopen`,
    body: { expectedVersion: input.serverVersion, reason: input.reason },
  };
}
