import { useState } from 'react';
import type { SecondaryReviewDto } from '../api/types.js';
import { SPEC_RESOLUTIONS, type ExceptionCaseView } from '../lib/exceptions.js';
import {
  APPROVAL_DOES_NOT,
  NAMED_REVIEWER_NOT_APPROVAL,
  approvalStatusText,
  currentProposalText,
  planResolutionProposal,
  planSecondaryApproval,
  secondaryApprovalApplies,
} from '../lib/secondaryApproval.js';

/**
 * B1 on db97209: propose (exception_operator), approve the stored proposal by id (a different
 * eligible person), and show the server's review state, which survives reload. Fixed proposal
 * choices; no free text, no evidence ids, no reviewer field.
 */
export function SecondaryApprovalPanel(props: {
  item: ExceptionCaseView;
  roles: readonly string[];
  actorId: string;
  disabled: boolean;
  review: SecondaryReviewDto | null;
  reviewError?: string | null;
  onPropose: (proposedResolution: string) => void;
  onApprove: () => void;
}) {
  const [proposal, setProposal] = useState('');
  if (!secondaryApprovalApplies(props.item.type)) return null;
  const review = props.review;
  const caseVersion = review?.caseVersion ?? (props.item.source === 'exception_api' ? props.item.version : null);
  const proposePlan = planResolutionProposal({
    roles: props.roles,
    type: props.item.type,
    exceptionId: props.item.exceptionId,
    status: props.item.status,
    serverVersion: caseVersion,
    proposedResolution: proposal,
  });
  const approvePlan = planSecondaryApproval({
    roles: props.roles,
    actorId: props.actorId,
    type: props.item.type,
    exceptionId: props.item.exceptionId,
    status: props.item.status,
    ownerUserId: props.item.ownerUserId ?? null,
    review,
  });
  const canPropose = proposePlan.send && !props.disabled;
  const canApprove = approvePlan.send && !props.disabled;
  const isProposer = props.roles.includes('exception_operator');
  return (
    <section data-testid="secondary-approval" aria-label="Secondary approval">
      <h3>Secondary review</h3>
      <p className="hint" data-testid="approval-explainer">
        {NAMED_REVIEWER_NOT_APPROVAL} {APPROVAL_DOES_NOT}
      </p>
      {props.reviewError ? (
        <p className="hint" data-testid="review-error" role="status">
          {props.reviewError}
        </p>
      ) : null}
      {review ? (
        <p data-testid="current-proposal">{currentProposalText(review)}</p>
      ) : !props.reviewError ? (
        <p className="hint" data-testid="current-proposal">Secondary review not loaded from the server.</p>
      ) : null}
      {isProposer ? (
        <div data-testid="propose-form">
          <label>
            Propose resolution{' '}
            <select
              data-testid="proposal-choice"
              value={proposal}
              onChange={(event) => setProposal(event.target.value)}
            >
              <option value="">Choose…</option>
              {SPEC_RESOLUTIONS.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </label>
          {!proposePlan.send ? (
            <p className="hint" data-testid="propose-block" role="status">
              {proposePlan.message}
            </p>
          ) : null}
          <button
            type="button"
            data-testid="propose-resolution"
            disabled={!canPropose}
            onClick={() => {
              if (canPropose) props.onPropose(proposal);
            }}
          >
            Store proposal
          </button>
        </div>
      ) : (
        <p className="hint" data-testid="propose-block">
          Only exception_operator may propose a resolution. No request will be sent.
        </p>
      )}
      {!approvePlan.send ? (
        <p className="hint" data-testid="approval-block" role="status">
          {approvePlan.message}
        </p>
      ) : null}
      <button
        type="button"
        data-testid="approve-secondary"
        disabled={!canApprove}
        onClick={() => {
          if (canApprove) props.onApprove();
        }}
      >
        Approve current proposal as me
      </button>
      {review && review.approvals.length ? (
        <ul data-testid="approval-ledger">
          {review.approvals.map((row) => (
            <li key={row.approvalId} data-testid="approval-row" data-valid={row.valid ? 'true' : 'false'}>
              {approvalStatusText(row)}
            </li>
          ))}
        </ul>
      ) : null}
      {review ? (
        <p className="hint" data-testid="review-summary">
          {review.approvedForCurrentRevision
            ? 'An independent valid approval exists for the current revision. It still does not authorize a resolution.'
            : 'No independent valid approval for the current revision.'}
        </p>
      ) : null}
    </section>
  );
}
