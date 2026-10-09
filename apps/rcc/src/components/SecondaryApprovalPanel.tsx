import { useState } from 'react';
import { SPEC_RESOLUTIONS, type ExceptionCaseView } from '../lib/exceptions.js';
import {
  APPROVAL_DOES_NOT,
  NAMED_REVIEWER_NOT_APPROVAL,
  approvalStatusText,
  planSecondaryApproval,
  secondaryApprovalApplies,
  type ApprovalLedgerRow,
} from '../lib/secondaryApproval.js';

/**
 * POST /v1/exceptions/{exceptionId}/secondary-approvals. The signed-in actor is the
 * reviewer. Fixed proposal choices; no free text, no evidence ids, no reviewer field.
 */
export function SecondaryApprovalPanel(props: {
  item: ExceptionCaseView;
  roles: readonly string[];
  actorId: string;
  disabled: boolean;
  approvals: readonly ApprovalLedgerRow[];
  onApprove: (proposedResolution: string) => void;
}) {
  const [proposal, setProposal] = useState('');
  if (!secondaryApprovalApplies(props.item.type)) return null;
  const plan = planSecondaryApproval({
    roles: props.roles,
    actorId: props.actorId,
    type: props.item.type,
    exceptionId: props.item.exceptionId,
    status: props.item.status,
    serverVersion: props.item.source === 'exception_api' ? props.item.version : null,
    ownerUserId: props.item.ownerUserId ?? null,
    proposedResolution: proposal,
  });
  const rows = props.approvals.filter((row) => row.approval.exceptionId === props.item.exceptionId);
  const canSend = plan.send && !props.disabled;
  return (
    <section data-testid="secondary-approval" aria-label="Secondary approval">
      <h3>Secondary approval</h3>
      <p className="hint" data-testid="approval-explainer">
        {NAMED_REVIEWER_NOT_APPROVAL} {APPROVAL_DOES_NOT}
      </p>
      <label>
        Proposal under review{' '}
        <select
          data-testid="approval-proposal"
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
      {!plan.send ? (
        <p className="hint" data-testid="approval-block" role="status">
          {plan.message}
        </p>
      ) : null}
      <button
        type="button"
        data-testid="approve-secondary"
        disabled={!canSend}
        onClick={() => {
          if (canSend) props.onApprove(proposal);
        }}
      >
        Record secondary approval as me
      </button>
      {rows.length ? (
        <ul data-testid="approval-ledger">
          {rows.map((row) => (
            <li
              key={row.approval.approvalId}
              data-testid="approval-row"
              data-valid={row.valid ? 'true' : 'false'}
            >
              {approvalStatusText(row)}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
