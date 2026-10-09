import {
  ACKNOWLEDGEMENT_COPY,
  REVIEWER_NOT_APPROVAL,
  classifyExceptionType,
  disassociationText,
  mismatchedVisitGate,
} from '../lib/c3Actions.js';
import {
  EXCEPTION_TYPE_LABEL,
  RESOLUTION_LABEL,
  caseStatusLabel,
  type ExceptionCaseView,
} from '../lib/exceptions.js';
import type { SecondaryReviewDto } from '../api/types.js';
import { SecondaryApprovalPanel } from './SecondaryApprovalPanel.js';
import { OwnerAssignPanel } from './OwnerAssignPanel.js';
import type { OwnerChoice } from '../lib/ownerAssign.js';

export function ExceptionCaseDetail(props: {
  item: ExceptionCaseView;
  roles: readonly string[];
  actorId?: string;
  disabled: boolean;
  phase: string;
  detail?: string;
  onDisassociate: () => void;
  review?: SecondaryReviewDto | null;
  reviewError?: string | null;
  onPropose?: (proposedResolution: string) => void;
  onApprove?: () => void;
  ownerChoices?: readonly OwnerChoice[] | null;
  ownerEligibleError?: string | null;
  ownerResult?: string | null;
  offline?: boolean;
  onAssignOwner?: (ownerUserId: string, reason: string) => void;
}) {
  const item = props.item;
  const ownerPanel = (
    <OwnerAssignPanel
      item={item}
      roles={props.roles}
      choices={props.ownerChoices ?? null}
      eligibleError={props.ownerEligibleError ?? null}
      disabled={props.disabled}
      offline={props.offline}
      result={props.ownerResult ?? null}
      onAssign={props.onAssignOwner ?? (() => undefined)}
    />
  );
  const approvalPanel = (
    <SecondaryApprovalPanel
      item={item}
      roles={props.roles}
      actorId={props.actorId ?? ''}
      disabled={props.disabled}
      review={props.review ?? null}
      reviewError={props.reviewError ?? null}
      onPropose={props.onPropose ?? (() => undefined)}
      onApprove={props.onApprove ?? (() => undefined)}
    />
  );
  const phaseLine =
    props.phase !== 'idle' && props.detail ? (
      <p className="hint" data-testid="resolve-phase">
        {props.phase}: {props.detail}
      </p>
    ) : null;

  if (item.type === 'custody_restriction') {
    const row = classifyExceptionType(item.type);
    return (
      <div data-testid="exception-detail">
        <div data-testid="e1-minimum">
          <p data-testid="e1-blocked-status">Release blocked</p>
          <p data-testid="e1-owner">Responsible owner: {item.ownerName ?? 'Unassigned'}</p>
        </div>
        <p className="hint" data-testid="resolution-unavailable">
          {row.message}
        </p>
        {ownerPanel}
        {approvalPanel}
        {phaseLine}
      </div>
    );
  }

  const row = classifyExceptionType(item.type);
  const reviewer =
    item.secondaryReviewerName || item.secondaryReviewerRequired
      ? `Named reviewer: ${item.secondaryReviewerName ?? 'none'}. ${REVIEWER_NOT_APPROVAL}`
      : null;

  const disassociation = item.visitDisassociation ?? null;
  let blocked: string | null = null;
  let executable = false;
  if (row.kind === 'unsupported' || row.kind === 'blocked') {
    blocked = row.message;
  } else if (!disassociation) {
    const gate = mismatchedVisitGate({
      roles: props.roles,
      type: item.type,
      visitId: item.visitId,
      sessionId: item.sessionId,
      evidenceRefs: [],
    });
    if (!gate.offer) {
      blocked = gate.message;
    } else if (props.disabled) {
      blocked = 'Visit disassociation is not executable while the view is offline, stale, or denied.';
    } else {
      executable = true;
    }
  }

  return (
    <div data-testid="exception-detail">
      <h2>{EXCEPTION_TYPE_LABEL[item.type]}</h2>
      <p className="hint">
        <span data-testid="case-status">{caseStatusLabel(item.status)}</span> · Owner:{' '}
        {item.ownerName ?? 'Unassigned'}
      </p>
      <p className="hint" data-testid="case-session">
        {item.sessionId ? `Session ${item.sessionId}` : 'No session (session-less case)'}
      </p>
      <p>{item.displayReason}</p>
      {reviewer ? <p data-testid="reviewer-note">{reviewer}</p> : null}
      {row.kind === 'unsupported' ? (
        <p data-testid="resolution-unavailable">{row.message}</p>
      ) : null}
      {row.kind === 'blocked' ? (
        <p className="hint" data-testid="resolution-code">
          {row.code} · {row.blockCode}
        </p>
      ) : null}
      {row.kind === 'visit_resolve' ? (
        <p data-testid="approved-action">{RESOLUTION_LABEL[row.resolution]}</p>
      ) : null}
      {disassociation ? (
        <p data-testid="visit-disassociated" role="status">
          {disassociationText({
            visitId: disassociation.visitId,
            actorId: disassociation.actorId,
            disassociatedAt: disassociation.disassociatedAt,
            caseStatus: caseStatusLabel(item.status),
          })}
        </p>
      ) : null}
      {blocked ? (
        <p className="hint" data-testid="resolution-blocked" role="status">
          {blocked}
        </p>
      ) : null}
      {executable && row.kind === 'visit_resolve' ? (
        <>
          <p className="hint" data-testid="disassociate-note">
            {row.message}
          </p>
          <button type="button" data-testid="disassociate-visit" onClick={props.onDisassociate}>
            Disassociate visit observation
          </button>
        </>
      ) : null}
      {ownerPanel}
      {approvalPanel}
      <p className="hint" data-testid="unresolved-ack">
        {ACKNOWLEDGEMENT_COPY}
      </p>
      {phaseLine}
    </div>
  );
}
