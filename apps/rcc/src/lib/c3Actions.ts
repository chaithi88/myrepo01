/**
 * RCC binding of the P2-042 C3 map on main 2933d60
 * (docs/architecture/RG016_SESSION_CLOSE_AND_RESOLUTIONS.md, services/cloud-api C3_MAP).
 * RG-016 is not closed. No evidence registry. No custody narrative.
 * No role switcher. userOakRcc is not elevated.
 *
 * The only C3 action this client sends is mismatched_tag_plate visit disassociation
 * via POST /v1/visits/{visitId}/resolve (unknown:true). That disassociates the visit
 * observation; it does not resolve the exception, which stays open.
 * Guardian-only routes (POST /v1/delegations/{id}/revoke,
 * POST /v1/pickup-plans/{studentId}/change-requests) are never called.
 * Session close/reopen live in sessionClose.ts; secondary approval in secondaryApproval.ts.
 */

import type { ExceptionType, SpecResolution } from './exceptions.js';

export const UNSUPPORTED_EXCEPTION_TYPES = [
  'unknown_tag',
  'changed_driver',
  'custody_restriction',
  'stalled_vehicle',
  'overtaking',
  'staff_disagreement',
] as const;

export type UnsupportedExceptionType = (typeof UNSUPPORTED_EXCEPTION_TYPES)[number];

export const ACKNOWLEDGEMENT_COPY =
  'An acknowledgement records that unresolved cases were seen. It is not a hold release, not a case outcome, and not a student handoff.';

export const REVIEWER_NOT_APPROVAL =
  'Naming a reviewer is not approval. Secondary approval is recorded only when a different eligible person signs in and submits POST /v1/exceptions/{exceptionId}/secondary-approvals. A typed name does not make a resolution executable.';

const PLATE_BLOCK =
  'Blocked: EVIDENCE_REQUIRED. correct_misread_plate requires approved evidence. Blocked: EVIDENCE_REGISTRY_UNAVAILABLE. Non-empty evidence refs are rejected because there is no evidence registry. No request will be sent.';

const DUPLICATE_BLOCK =
  'Blocked: RESOLUTION_ACTION_BLOCKED (WORKFLOW_MISSING). No contracted reconcile-duplicate route. Visit resolve does not reconcile two active visits. No request will be sent.';

const RETAIN_BLOCK =
  'Blocked: RESOLUTION_ACTION_BLOCKED (WORKFLOW_MISSING). POST /v1/dismissals/{dismissalId}/retain is not in OpenAPI. No request will be sent.';

const NO_ACTION =
  'RESOLUTION_NOT_ALLOWED: no resolution action is offered for this exception type. The case may stay assigned and under review. No request will be sent.';

const REVOKE_BLOCK =
  'Blocked: RESOLUTION_ACTION_BLOCKED (WORKFLOW_MISSING). POST /v1/delegations/{delegationId}/revoke is guardian-only. No staff-permitted delegation rejection workflow exists. This RCC session will not send it. No request will be sent.';

const PICKUP_BLOCK =
  'Blocked: RESOLUTION_ACTION_BLOCKED (WORKFLOW_MISSING). POST /v1/pickup-plans/{studentId}/change-requests is guardian-only and not available to RCC. No staff-permitted reschedule workflow exists. No late-parent endpoint was added. No request will be sent.';

export const DISASSOCIATION_NOT_RESOLUTION =
  'Disassociating the visit observation is not exception resolution. The exception stays open until a separate permitted resolve.';

export type C3BlockCode = 'EVIDENCE_REGISTRY_UNAVAILABLE' | 'WORKFLOW_MISSING';

export type C3Kind =
  | { kind: 'unsupported'; code: 'RESOLUTION_NOT_ALLOWED'; message: string }
  | {
      kind: 'blocked';
      code: 'EVIDENCE_REQUIRED' | 'RESOLUTION_ACTION_BLOCKED';
      resolution: SpecResolution;
      blockCode: C3BlockCode;
      message: string;
    }
  | { kind: 'visit_resolve'; resolution: 'disassociate_false_observation'; message: string };

function blocked(
  resolution: SpecResolution,
  blockCode: C3BlockCode,
  message: string,
): C3Kind {
  return {
    kind: 'blocked',
    code: blockCode === 'EVIDENCE_REGISTRY_UNAVAILABLE' ? 'EVIDENCE_REQUIRED' : 'RESOLUTION_ACTION_BLOCKED',
    resolution,
    blockCode,
    message,
  };
}

export function classifyExceptionType(type: ExceptionType): C3Kind {
  switch (type) {
    case 'unreadable_plate':
      return blocked('correct_misread_plate', 'EVIDENCE_REGISTRY_UNAVAILABLE', PLATE_BLOCK);
    case 'duplicate_active_visit':
      return blocked('reconcile_duplicate_visit', 'WORKFLOW_MISSING', DUPLICATE_BLOCK);
    case 'missing_student':
      return blocked('retain_missing_student', 'WORKFLOW_MISSING', RETAIN_BLOCK);
    case 'invalid_qr':
      return blocked('reject_invalid_delegation', 'WORKFLOW_MISSING', REVOKE_BLOCK);
    case 'late_parent':
      return blocked('reschedule_pickup_method', 'WORKFLOW_MISSING', PICKUP_BLOCK);
    case 'mismatched_tag_plate':
      return {
        kind: 'visit_resolve',
        resolution: 'disassociate_false_observation',
        message: `Disassociate the visit observation uses POST /v1/visits/{visitId}/resolve with unknown outcome and no evidence refs. ${DISASSOCIATION_NOT_RESOLUTION}`,
      };
    default:
      return { kind: 'unsupported', code: 'RESOLUTION_NOT_ALLOWED', message: NO_ACTION };
  }
}

export function isUnsupportedExceptionType(type: string): type is UnsupportedExceptionType {
  return (UNSUPPORTED_EXCEPTION_TYPES as readonly string[]).includes(type);
}

export type ExceptionResolveRefusalCode =
  | 'RESOLUTION_NOT_ALLOWED'
  | 'RESOLUTION_ACTION_BLOCKED'
  | 'EVIDENCE_REQUIRED'
  | 'WORKFLOW_ROUTE';

/**
 * This client does not send POST /v1/exceptions/{id}/resolve for any type this wave.
 * Codes match the server C3 map; WORKFLOW_ROUTE is local (mismatched uses visit resolve).
 */
export function exceptionResolveRefusal(type: ExceptionType): {
  code: ExceptionResolveRefusalCode;
  message: string;
} {
  const row = classifyExceptionType(type);
  if (row.kind === 'blocked') return { code: row.code, message: row.message };
  if (row.kind === 'unsupported') return { code: row.code, message: row.message };
  return {
    code: 'WORKFLOW_ROUTE',
    message: `${row.message} POST /v1/exceptions/{id}/resolve will not be sent for this type.`,
  };
}

const VISIT_RESOLVE_ROLES = ['rcc_operator', 'exception_operator'] as const;

export type VisitResolvePlan =
  | {
      send: true;
      code: 'OK';
      message: string;
      path: string;
      visitId: string;
      body: { expectedVersion: number; unknown: true };
    }
  | {
      send: false;
      code: 'ROLE_DENIED' | 'WORKFLOW_TARGET_MISSING' | 'EVIDENCE_REGISTRY_UNAVAILABLE' | 'WRONG_TYPE';
      message: string;
    };

export type VisitResolveGate =
  | { offer: true }
  | { offer: false; code: 'ROLE_DENIED' | 'WORKFLOW_TARGET_MISSING' | 'EVIDENCE_REGISTRY_UNAVAILABLE' | 'WRONG_TYPE' | 'ALREADY_DISASSOCIATED'; message: string };

/** Whether to show the disassociate control. Needs no version; the send plan needs the server visit version. */
export function mismatchedVisitGate(input: {
  roles: readonly string[];
  type: ExceptionType;
  visitId: string | null;
  /** Case sessionId; null for a session-less case (no visit in a session to disassociate). */
  sessionId?: string | null;
  evidenceRefs?: readonly string[];
  alreadyDisassociated?: boolean;
}): VisitResolveGate {
  if (input.type !== 'mismatched_tag_plate') {
    return {
      offer: false,
      code: 'WRONG_TYPE',
      message: 'Visit disassociation is offered only for mismatched tag/plate. No request will be sent.',
    };
  }
  const refs = (input.evidenceRefs ?? []).map((ref) => ref.trim()).filter(Boolean);
  if (refs.length > 0) {
    return {
      offer: false,
      code: 'EVIDENCE_REGISTRY_UNAVAILABLE',
      message:
        'Blocked: EVIDENCE_REGISTRY_UNAVAILABLE. Non-empty evidence refs are rejected. Visit disassociation omits evidence refs. No request will be sent.',
    };
  }
  if (!input.roles.some((role) => (VISIT_RESOLVE_ROLES as readonly string[]).includes(role))) {
    return {
      offer: false,
      code: 'ROLE_DENIED',
      message:
        'POST /v1/visits/{visitId}/resolve allows rcc_operator or exception_operator. This signed role will not send it.',
    };
  }
  if (!input.visitId || input.sessionId === null) {
    return {
      offer: false,
      code: 'WORKFLOW_TARGET_MISSING',
      message: `WORKFLOW_TARGET_MISSING: ${TARGET_MISSING_COPY} No request will be sent.`,
    };
  }
  if (input.alreadyDisassociated) {
    return {
      offer: false,
      code: 'ALREADY_DISASSOCIATED',
      message: `The visit observation is already disassociated. ${DISASSOCIATION_NOT_RESOLUTION}`,
    };
  }
  return { offer: true };
}

const TARGET_MISSING_COPY =
  'mismatched_tag_plate needs the case visit in this session, still detected or needing resolution, with its server version.';

/** Visible reason for a server or local WORKFLOW_TARGET_MISSING. */
export function explainTargetMissing(serverMessage?: string): string {
  return `WORKFLOW_TARGET_MISSING: ${TARGET_MISSING_COPY}${serverMessage ? ` (${serverMessage})` : ''} The exception stays open.`;
}

export function planMismatchedVisitResolve(input: {
  roles: readonly string[];
  type: ExceptionType;
  visitId: string | null;
  /** Server-provided visit version from GET /v1/visits. Never invented. */
  visitVersion: number | null;
  sessionId?: string | null;
  evidenceRefs?: readonly string[];
  alreadyDisassociated?: boolean;
}): VisitResolvePlan {
  const gate = mismatchedVisitGate(input);
  if (!gate.offer) {
    if (gate.code === 'ALREADY_DISASSOCIATED') {
      return { send: false, code: 'WORKFLOW_TARGET_MISSING', message: gate.message };
    }
    return { send: false, code: gate.code, message: gate.message };
  }
  if (!input.visitId || input.visitVersion == null) {
    return {
      send: false,
      code: 'WORKFLOW_TARGET_MISSING',
      message: `${explainTargetMissing()} No request will be sent.`,
    };
  }
  return {
    send: true,
    code: 'OK',
    message: `POST /v1/visits/{visitId}/resolve with unknown outcome. Evidence refs are omitted. ${DISASSOCIATION_NOT_RESOLUTION} This does not clear a hold or mark a student collected.`,
    path: `/v1/visits/${encodeURIComponent(input.visitId)}/resolve`,
    visitId: input.visitId,
    body: { expectedVersion: input.visitVersion, unknown: true },
  };
}

/** Wording after a disassociation, from ExceptionCase.visitDisassociation or visit.disassociation. */
export function disassociationText(input: {
  visitId: string;
  actorId: string;
  disassociatedAt: string | null;
  caseStatus: string;
}): string {
  const when = input.disassociatedAt ? ` at ${input.disassociatedAt}` : '';
  return `Visit observation disassociated (visit ${input.visitId}, by ${input.actorId}${when}). The exception is not resolved; it remains ${input.caseStatus}.`;
}
