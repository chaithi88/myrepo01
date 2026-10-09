/**
 * P2-044b RCC binding of the P2-042d B1 routes on db97209 (cloud-api register.ts):
 * - POST /v1/exceptions/:exceptionId/resolution-proposals  (exception_operator only)
 * - POST /v1/exceptions/:exceptionId/secondary-approvals   ({expectedVersion, proposalId})
 * - GET  /v1/exceptions/:exceptionId/secondary-review      (read-only approval state)
 *
 * The signed-in caller is the approver; there is no reviewer field. A named reviewer on the
 * case is never approval. The proposal, proposer, digest, revision, and evidence revision are
 * server-owned and never sent. Approval does not authorize resolution, does not make the type
 * executable, and does not clear a hold. Validity comes from the server read, so it survives reload.
 */
import type { SecondaryReviewDto } from '../api/types.js';
import { SPEC_RESOLUTIONS, type ExceptionType, type SpecResolution } from './exceptions.js';
import { explainServerCode } from './serverCodes.js';

export const SECONDARY_APPROVAL_TYPES = ['custody_restriction', 'staff_disagreement'] as const;
export const SECONDARY_REVIEW_ROLES = ['exception_operator', 'school_admin'] as const;
export const PROPOSE_ROLE = 'exception_operator';

export const APPROVAL_DOES_NOT =
  'A secondary approval does not authorize a resolution (authorizesResolution=false), does not make this type executable (c3Action=unsupported), and does not clear a hold.';

export const NAMED_REVIEWER_NOT_APPROVAL =
  'A named reviewer is not approval. Approval is recorded only when a different eligible person signs in and approves the stored proposal.';

export function explainApprovalError(code: string, message?: string): string {
  return explainServerCode(code, message, 'The server refused the request.');
}

export function secondaryApprovalApplies(type: ExceptionType): boolean {
  return (SECONDARY_APPROVAL_TYPES as readonly string[]).includes(type);
}

function versionOk(v: number | null | undefined): v is number {
  return v != null && Number.isInteger(v) && v >= 1;
}

export type ProposalPlan =
  | {
      send: true;
      code: 'OK';
      message: string;
      path: string;
      body: { expectedVersion: number; proposedResolution: SpecResolution };
    }
  | {
      send: false;
      code:
        | 'SECONDARY_REVIEW_NOT_APPLICABLE'
        | 'ROLE_DENIED'
        | 'ALREADY_RESOLVED'
        | 'VERSION_REQUIRED'
        | 'PROPOSAL_REQUIRED'
        | 'OFFLINE';
      message: string;
    };

/** Propose step. exception_operator only; every other role (including school_admin) never sends. */
export function planResolutionProposal(input: {
  roles: readonly string[];
  type: ExceptionType;
  exceptionId: string;
  status: string;
  serverVersion: number | null | undefined;
  proposedResolution: string;
  offline?: boolean;
}): ProposalPlan {
  if (!secondaryApprovalApplies(input.type)) {
    return { send: false, code: 'SECONDARY_REVIEW_NOT_APPLICABLE', message: explainServerCode('SECONDARY_REVIEW_NOT_APPLICABLE') };
  }
  if (!input.roles.includes(PROPOSE_ROLE)) {
    return {
      send: false,
      code: 'ROLE_DENIED',
      message: 'ROLE_DENIED: only exception_operator may propose a resolution. No request will be sent.',
    };
  }
  if (input.offline) {
    return { send: false, code: 'OFFLINE', message: 'Offline. The proposal is not queued. No request will be sent.' };
  }
  if (input.status === 'resolved') {
    return { send: false, code: 'ALREADY_RESOLVED', message: explainServerCode('ALREADY_RESOLVED') };
  }
  if (!versionOk(input.serverVersion)) {
    return {
      send: false,
      code: 'VERSION_REQUIRED',
      message: `${explainServerCode('VERSION_REQUIRED')} The client does not invent a version. No request will be sent.`,
    };
  }
  if (!(SPEC_RESOLUTIONS as readonly string[]).includes(input.proposedResolution)) {
    return { send: false, code: 'PROPOSAL_REQUIRED', message: 'Choose the resolution to propose. No request will be sent.' };
  }
  return {
    send: true,
    code: 'OK',
    message: `POST /v1/exceptions/{exceptionId}/resolution-proposals. The server assigns the revision and evidence revision. A new proposal supersedes the current one and invalidates its approvals. ${APPROVAL_DOES_NOT}`,
    path: `/v1/exceptions/${encodeURIComponent(input.exceptionId)}/resolution-proposals`,
    body: {
      expectedVersion: input.serverVersion,
      proposedResolution: input.proposedResolution as SpecResolution,
    },
  };
}

export type SecondaryApprovalPlan =
  | {
      send: true;
      code: 'OK';
      message: string;
      path: string;
      body: { expectedVersion: number; proposalId: string };
    }
  | {
      send: false;
      code:
        | 'SECONDARY_REVIEW_NOT_APPLICABLE'
        | 'ROLE_DENIED'
        | 'SELF_APPROVAL_FORBIDDEN'
        | 'ALREADY_RESOLVED'
        | 'VERSION_REQUIRED'
        | 'PROPOSAL_NOT_FOUND'
        | 'REVIEW_NOT_LOADED'
        | 'OFFLINE';
      message: string;
    };

/**
 * Approval step. Sends only {expectedVersion, proposalId}. The proposal id and case version
 * come from GET secondary-review. Self-approval is pre-blocked when the actor is the stored
 * proposer or the case owner; the server also refuses the case creator.
 */
export function planSecondaryApproval(input: {
  roles: readonly string[];
  actorId: string;
  type: ExceptionType;
  exceptionId: string;
  status: string;
  ownerUserId: string | null;
  review: SecondaryReviewDto | null;
  offline?: boolean;
}): SecondaryApprovalPlan {
  if (!secondaryApprovalApplies(input.type)) {
    return { send: false, code: 'SECONDARY_REVIEW_NOT_APPLICABLE', message: explainServerCode('SECONDARY_REVIEW_NOT_APPLICABLE') };
  }
  if (!input.roles.some((role) => (SECONDARY_REVIEW_ROLES as readonly string[]).includes(role))) {
    return {
      send: false,
      code: 'ROLE_DENIED',
      message: 'ROLE_DENIED: the reviewer must hold exception_operator or school_admin. No request will be sent.',
    };
  }
  if (input.offline) {
    return { send: false, code: 'OFFLINE', message: 'Offline. Approval is not queued. No request will be sent.' };
  }
  if (input.status === 'resolved') {
    return { send: false, code: 'ALREADY_RESOLVED', message: explainServerCode('ALREADY_RESOLVED') };
  }
  if (!input.review) {
    return {
      send: false,
      code: 'REVIEW_NOT_LOADED',
      message: 'The secondary review has not been read from the server. No request will be sent.',
    };
  }
  const proposal = input.review.currentProposal;
  if (!proposal) {
    return {
      send: false,
      code: 'PROPOSAL_NOT_FOUND',
      message: 'PROPOSAL_NOT_FOUND: there is no current stored proposal. An exception_operator must propose first. No request will be sent.',
    };
  }
  if (
    input.actorId &&
    (input.actorId === proposal.proposerUserId || (input.ownerUserId && input.actorId === input.ownerUserId))
  ) {
    return {
      send: false,
      code: 'SELF_APPROVAL_FORBIDDEN',
      message: `${explainServerCode('SELF_APPROVAL_FORBIDDEN')} No request will be sent.`,
    };
  }
  if (!versionOk(input.review.caseVersion)) {
    return {
      send: false,
      code: 'VERSION_REQUIRED',
      message: `${explainServerCode('VERSION_REQUIRED')} No request will be sent.`,
    };
  }
  return {
    send: true,
    code: 'OK',
    message: `POST /v1/exceptions/{exceptionId}/secondary-approvals for proposal revision ${proposal.revision} as the signed-in reviewer. ${APPROVAL_DOES_NOT}`,
    path: `/v1/exceptions/${encodeURIComponent(input.exceptionId)}/secondary-approvals`,
    body: { expectedVersion: input.review.caseVersion, proposalId: proposal.proposalId },
  };
}

export type ReviewApproval = SecondaryReviewDto['approvals'][number];

/** Text for one approval row, from server fields only. */
export function approvalStatusText(row: ReviewApproval): string {
  const who = `${row.reviewerRole} ${row.reviewerUserId}`;
  const rev = row.proposalRevision == null ? 'an unrecorded revision' : `revision ${row.proposalRevision}`;
  if (!row.valid) {
    const when = row.invalidatedAt ? ` at ${row.invalidatedAt}` : '';
    const why = row.boundToCurrentRevision
      ? 'it is no longer valid'
      : 'the proposal or evidence revision changed';
    return `Invalidated${when}: approval by ${who} for ${rev} (${row.evidenceRevision}) no longer counts because ${why}.`;
  }
  if (!row.reviewerStillEligible) {
    return `Not counted: approval by ${who} for ${rev} (${row.evidenceRevision}) is bound to the current revision, but the reviewer is no longer eligible or independent.`;
  }
  return `Valid: approval by ${who} for ${rev} (${row.evidenceRevision}). ${APPROVAL_DOES_NOT}`;
}

export function currentProposalText(review: SecondaryReviewDto): string {
  const p = review.currentProposal;
  if (!p) return 'No current proposal. An exception_operator must propose before anyone can approve.';
  return `Current proposal: ${p.proposedResolution}, server revision ${p.revision} (${p.evidenceRevision}), proposed by ${p.proposerUserId}.`;
}
