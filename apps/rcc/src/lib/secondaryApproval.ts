/**
 * P2-044 RCC binding of POST /v1/exceptions/{exceptionId}/secondary-approvals (P2-042, main 2933d60).
 *
 * - The signed-in caller is the reviewer. There is no reviewer field and a named
 *   reviewer on the case (secondaryReviewerName / secondaryReviewerUserId) is never approval.
 * - Applies only to custody_restriction and staff_disagreement.
 * - Reviewer must hold exception_operator or school_admin, and must not be the proposer.
 * - evidenceIds is always empty and evidenceRevision is 'evidence:none' (no evidence registry).
 * - A 201 approval has authorizesResolution=false and c3Action=unsupported: it does not
 *   resolve the case, clear a hold, or enable a resolution action.
 * - A later approval with a different proposal digest (proposal or evidence revision changed)
 *   invalidates earlier ones on the server. The exception read on this tip does not return
 *   approvals, so the client shows invalidation from the 201 `valid` / `proposalDigest` fields
 *   it has seen this session.
 */
import type { SecondaryApprovalDto } from '../api/types.js';
import { SPEC_RESOLUTIONS, type ExceptionType, type SpecResolution } from './exceptions.js';

export const SECONDARY_APPROVAL_TYPES = ['custody_restriction', 'staff_disagreement'] as const;
export const SECONDARY_REVIEW_ROLES = ['exception_operator', 'school_admin'] as const;
/** Same token as cloud-api EMPTY_EVIDENCE_REVISION. */
export const EMPTY_EVIDENCE_REVISION = 'evidence:none';

export const APPROVAL_DOES_NOT =
  'A secondary approval does not authorize a resolution (authorizesResolution=false), does not make this type executable (c3Action=unsupported), and does not clear a hold.';

export const NAMED_REVIEWER_NOT_APPROVAL =
  'A named reviewer is not approval. Approval is recorded only when a different eligible person signs in and submits it.';

export const APPROVAL_ERROR_COPY: Record<string, string> = {
  SELF_APPROVAL_FORBIDDEN: 'The proposer cannot approve their own proposal. A different eligible person must approve.',
  NO_ELIGIBLE_REVIEWER:
    'No other person at this school currently holds exception_operator or school_admin. Approval is blocked.',
  ROLE_DENIED: 'The reviewer must currently hold exception_operator or school_admin.',
  SECONDARY_REVIEW_NOT_APPLICABLE: 'Secondary approval applies only to custody_restriction and staff_disagreement.',
  STALE_VERSION: 'The case changed since it was loaded. Refresh to get the current version. Not retried automatically.',
  VERSION_REQUIRED: 'No server case version was sent. Refresh before trying again.',
  ALREADY_RESOLVED: 'The case is already resolved.',
  BREAK_GLASS_FORBIDDEN: 'Break-glass is not accepted.',
  EVIDENCE_REGISTRY_UNAVAILABLE: 'Evidence ids are rejected because there is no evidence registry.',
  RESOLUTION_FORBIDDEN: 'That resolution is never allowed.',
  RESTRICTION_DETAIL_FORBIDDEN: 'Custody text is not accepted.',
  SECONDARY_APPROVAL_INVALID:
    'No still-valid approval matches this proposal and evidence revision. A changed proposal or evidence invalidates the prior approval.',
  SECONDARY_APPROVAL_REQUIRED: 'A different eligible person must approve first.',
};

export function explainApprovalError(code: string, message?: string): string {
  const copy = APPROVAL_ERROR_COPY[code] ?? 'The server refused the approval.';
  return `${code}: ${copy}${message ? ` (${message})` : ''}`;
}

export function secondaryApprovalApplies(type: ExceptionType): boolean {
  return (SECONDARY_APPROVAL_TYPES as readonly string[]).includes(type);
}

export type SecondaryApprovalPlan =
  | {
      send: true;
      code: 'OK';
      message: string;
      path: string;
      body: {
        expectedVersion: number;
        proposedResolution: SpecResolution;
        evidenceRevision: string;
        evidenceIds: [];
      };
    }
  | {
      send: false;
      code:
        | 'SECONDARY_REVIEW_NOT_APPLICABLE'
        | 'ROLE_DENIED'
        | 'SELF_APPROVAL_FORBIDDEN'
        | 'ALREADY_RESOLVED'
        | 'VERSION_REQUIRED'
        | 'PROPOSAL_REQUIRED'
        | 'EVIDENCE_REGISTRY_UNAVAILABLE'
        | 'OFFLINE';
      message: string;
    };

export function planSecondaryApproval(input: {
  roles: readonly string[];
  actorId: string;
  type: ExceptionType;
  exceptionId: string;
  status: string;
  /** Server case version only. */
  serverVersion: number | null | undefined;
  /** ExceptionCase.ownerUserId from the server (the proposer when set). */
  ownerUserId: string | null;
  proposedResolution: string;
  evidenceIds?: readonly string[];
  offline?: boolean;
}): SecondaryApprovalPlan {
  if (!secondaryApprovalApplies(input.type)) {
    return {
      send: false,
      code: 'SECONDARY_REVIEW_NOT_APPLICABLE',
      message: explainApprovalError('SECONDARY_REVIEW_NOT_APPLICABLE'),
    };
  }
  if (!input.roles.some((role) => (SECONDARY_REVIEW_ROLES as readonly string[]).includes(role))) {
    return {
      send: false,
      code: 'ROLE_DENIED',
      message: `${explainApprovalError('ROLE_DENIED')} No request will be sent.`,
    };
  }
  if (input.offline) {
    return { send: false, code: 'OFFLINE', message: 'Offline. Approval is not queued. No request will be sent.' };
  }
  if (input.status === 'resolved') {
    return { send: false, code: 'ALREADY_RESOLVED', message: explainApprovalError('ALREADY_RESOLVED') };
  }
  if (input.ownerUserId && input.ownerUserId === input.actorId) {
    return {
      send: false,
      code: 'SELF_APPROVAL_FORBIDDEN',
      message: `${explainApprovalError('SELF_APPROVAL_FORBIDDEN')} No request will be sent.`,
    };
  }
  if ((input.evidenceIds ?? []).some((id) => id.trim())) {
    return {
      send: false,
      code: 'EVIDENCE_REGISTRY_UNAVAILABLE',
      message: `${explainApprovalError('EVIDENCE_REGISTRY_UNAVAILABLE')} No request will be sent.`,
    };
  }
  if (
    input.serverVersion == null ||
    !Number.isInteger(input.serverVersion) ||
    input.serverVersion < 1
  ) {
    return {
      send: false,
      code: 'VERSION_REQUIRED',
      message: `${explainApprovalError('VERSION_REQUIRED')} The client does not invent a version. No request will be sent.`,
    };
  }
  if (!(SPEC_RESOLUTIONS as readonly string[]).includes(input.proposedResolution)) {
    return {
      send: false,
      code: 'PROPOSAL_REQUIRED',
      message: 'Choose the proposed resolution being reviewed. No request will be sent.',
    };
  }
  return {
    send: true,
    code: 'OK',
    message: `POST /v1/exceptions/{exceptionId}/secondary-approvals as the signed-in reviewer. ${APPROVAL_DOES_NOT}`,
    path: `/v1/exceptions/${encodeURIComponent(input.exceptionId)}/secondary-approvals`,
    body: {
      expectedVersion: input.serverVersion,
      proposedResolution: input.proposedResolution as SpecResolution,
      evidenceRevision: EMPTY_EVIDENCE_REVISION,
      evidenceIds: [],
    },
  };
}

export interface ApprovalLedgerRow {
  approval: SecondaryApprovalDto;
  /** Server `valid` from the 201, then false once a later approval has a different proposalDigest. */
  valid: boolean;
  invalidatedBy: string | null;
}

/**
 * Fold 201 approvals seen this session. Mirrors the server rule: a new approval with a
 * different proposalDigest invalidates earlier ones; same digest leaves them valid.
 */
export function foldApprovals(
  prior: readonly ApprovalLedgerRow[],
  next: SecondaryApprovalDto,
): ApprovalLedgerRow[] {
  const updated = prior.map((row) =>
    row.approval.exceptionId === next.exceptionId &&
    row.valid &&
    row.approval.proposalDigest !== next.proposalDigest
      ? { ...row, valid: false, invalidatedBy: next.approvalId }
      : row,
  );
  return [...updated, { approval: next, valid: next.valid === true, invalidatedBy: null }];
}

export function approvalStatusText(row: ApprovalLedgerRow): string {
  const who = `${row.approval.reviewerRole} ${row.approval.reviewerUserId}`;
  if (!row.valid) {
    return `Invalidated: approval by ${who} for ${row.approval.proposedResolution} (${row.approval.evidenceRevision}) no longer counts because the proposal or evidence revision changed.`;
  }
  return `Secondary approval recorded by ${who} for ${row.approval.proposedResolution} (${row.approval.evidenceRevision}). Proposer ${row.approval.proposerUserId}. ${APPROVAL_DOES_NOT}`;
}
