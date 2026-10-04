/**
 * RCC binding of the frozen P2-041 map on main 03a396f
 * (docs/architecture/RG016_SESSION_CLOSE_AND_RESOLUTIONS.md).
 * RG-016 is not closed. No evidence registry. No custody narrative.
 * No role switcher. userOakRcc is not elevated.
 *
 * Executable C3 that this client may send is only mismatched_tag_plate
 * via the existing POST /v1/visits/{visitId}/resolve route.
 * invalid_qr revoke and late_parent pickup-plan create exist on this tip
 * but are not available to an RCC staff session. Close, reopen, and
 * secondary approval are contracted and not the running cloud-api.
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
  'Naming a reviewer is not approval. Secondary approval is the authenticated caller on POST /v1/exceptions/{exceptionId}/secondary-approvals, and that route is not implemented in cloud-api on this tip. A typed name does not make a resolution executable.';

const PLATE_BLOCK =
  'Blocked: EVIDENCE_REGISTRY_UNAVAILABLE. Non-empty evidence refs are rejected because there is no evidence registry. Blocked: EVIDENCE_REQUIRED. Empty or omitted evidence is rejected because correct_misread_plate requires approved evidence. No request will be sent.';

const DUPLICATE_BLOCK =
  'Blocked: WORKFLOW_MISSING. No contracted reconcile-duplicate route. Visit resolve does not reconcile two active visits. No request will be sent.';

const RETAIN_BLOCK =
  'Blocked: WORKFLOW_MISSING. POST /v1/dismissals/{dismissalId}/retain is not in OpenAPI. No request will be sent.';

const NO_ACTION =
  'No resolution action is offered for this exception type. The case may stay assigned and under review. No request will be sent.';

const REVOKE_BLOCK =
  'Blocked: POST /v1/delegations/{delegationId}/revoke is on this tip but only a guardian may call it. This RCC session will not send it. No delegation-revoke endpoint was added for staff.';

const PICKUP_BLOCK =
  'Blocked: POST /v1/pickup-plans/{studentId}/change-requests is not available to RCC (guardian only). School-admin decide needs an existing change request, which this case does not carry. No late-parent endpoint was added. No request will be sent.';

const CLOSE_CONTRACT_BLOCK =
  'Close and reopen stay blocked. P2-041 POST /v1/sessions/{sessionId}/close and POST /v1/sessions/{sessionId}/reopen are contract-only on this tip. The running close handler still allows rcc_operator and is not that contract. Reopen is not registered. No request will be sent.';

const ROLE_CLOSE_BLOCK =
  'Only school_admin may close or reopen. Delegated RCC close is not enabled. No request will be sent.';

export type C3Kind =
  | { kind: 'unsupported'; message: string }
  | {
      kind: 'blocked';
      resolution: SpecResolution;
      blockCode: 'EVIDENCE_REGISTRY_UNAVAILABLE' | 'WORKFLOW_MISSING';
      message: string;
    }
  | { kind: 'visit_resolve'; resolution: 'disassociate_false_observation'; message: string }
  | { kind: 'not_rcc'; resolution: SpecResolution; message: string };

export function classifyExceptionType(type: ExceptionType): C3Kind {
  switch (type) {
    case 'unreadable_plate':
      return {
        kind: 'blocked',
        resolution: 'correct_misread_plate',
        blockCode: 'EVIDENCE_REGISTRY_UNAVAILABLE',
        message: PLATE_BLOCK,
      };
    case 'duplicate_active_visit':
      return {
        kind: 'blocked',
        resolution: 'reconcile_duplicate_visit',
        blockCode: 'WORKFLOW_MISSING',
        message: DUPLICATE_BLOCK,
      };
    case 'missing_student':
      return {
        kind: 'blocked',
        resolution: 'retain_missing_student',
        blockCode: 'WORKFLOW_MISSING',
        message: RETAIN_BLOCK,
      };
    case 'mismatched_tag_plate':
      return {
        kind: 'visit_resolve',
        resolution: 'disassociate_false_observation',
        message:
          'Disassociate a false observation uses POST /v1/visits/{visitId}/resolve with unknown outcome and no evidence refs.',
      };
    case 'invalid_qr':
      return {
        kind: 'not_rcc',
        resolution: 'reject_invalid_delegation',
        message: REVOKE_BLOCK,
      };
    case 'late_parent':
      return {
        kind: 'not_rcc',
        resolution: 'reschedule_pickup_method',
        message: PICKUP_BLOCK,
      };
    default:
      return { kind: 'unsupported', message: NO_ACTION };
  }
}

export function isUnsupportedExceptionType(type: string): type is UnsupportedExceptionType {
  return (UNSUPPORTED_EXCEPTION_TYPES as readonly string[]).includes(type);
}

/** POST /v1/exceptions/{id}/resolve is not the C3 workflow for any type this wave. */
export function exceptionResolveRefusal(type: ExceptionType): { code: string; message: string } {
  const row = classifyExceptionType(type);
  if (row.kind === 'blocked') {
    return {
      code: row.blockCode === 'EVIDENCE_REGISTRY_UNAVAILABLE' ? 'EVIDENCE_REQUIRED' : 'WORKFLOW_MISSING',
      message: row.message,
    };
  }
  if (row.kind === 'unsupported') return { code: 'NO_RESOLUTION_ACTION', message: row.message };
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

export function planMismatchedVisitResolve(input: {
  roles: readonly string[];
  type: ExceptionType;
  visitId: string | null;
  visitVersion: number | null;
  evidenceRefs?: readonly string[];
}): VisitResolvePlan {
  if (input.type !== 'mismatched_tag_plate') {
    return {
      send: false,
      code: 'WRONG_TYPE',
      message: 'Visit resolve is offered only for mismatched tag/plate. No request will be sent.',
    };
  }
  const refs = (input.evidenceRefs ?? []).map((ref) => ref.trim()).filter(Boolean);
  if (refs.length > 0) {
    return {
      send: false,
      code: 'EVIDENCE_REGISTRY_UNAVAILABLE',
      message:
        'Blocked: EVIDENCE_REGISTRY_UNAVAILABLE. Non-empty evidence refs are rejected. Visit resolve for a false observation omits evidence refs. No request will be sent.',
    };
  }
  if (!input.roles.some((role) => (VISIT_RESOLVE_ROLES as readonly string[]).includes(role))) {
    return {
      send: false,
      code: 'ROLE_DENIED',
      message:
        'POST /v1/visits/{visitId}/resolve allows rcc_operator or exception_operator. This signed role will not send it.',
    };
  }
  if (!input.visitId || input.visitVersion == null) {
    return {
      send: false,
      code: 'WORKFLOW_TARGET_MISSING',
      message:
        'Blocked: WORKFLOW_TARGET_MISSING. mismatched_tag_plate needs the case visitId and that visit version. No request will be sent.',
    };
  }
  return {
    send: true,
    code: 'OK',
    message:
      'POST /v1/visits/{visitId}/resolve with unknown outcome. Evidence refs are omitted. This does not mark the exception resolved, clear a hold, or mark a student collected.',
    path: `/v1/visits/${encodeURIComponent(input.visitId)}/resolve`,
    visitId: input.visitId,
    body: { expectedVersion: input.visitVersion, unknown: true },
  };
}

export type SessionClosurePlan = {
  send: false;
  code: 'ROLE_DENIED' | 'ENDPOINT_ABSENT';
  message: string;
};

/** school_admin is the only actor. Neither role sends, because the P2-041 routes are not the running API. */
export function decideSessionClosure(input: {
  roles: readonly string[];
  action: 'close' | 'reopen';
}): SessionClosurePlan {
  if (!input.roles.includes('school_admin')) {
    return { send: false, code: 'ROLE_DENIED', message: ROLE_CLOSE_BLOCK };
  }
  return { send: false, code: 'ENDPOINT_ABSENT', message: CLOSE_CONTRACT_BLOCK };
}
