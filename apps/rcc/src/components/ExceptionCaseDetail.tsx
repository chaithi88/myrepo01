import {
  ACKNOWLEDGEMENT_COPY,
  REVIEWER_NOT_APPROVAL,
  classifyExceptionType,
  planMismatchedVisitResolve,
} from '../lib/c3Actions.js';
import {
  EXCEPTION_TYPE_LABEL,
  RESOLUTION_LABEL,
  caseStatusLabel,
  type ExceptionCaseView,
} from '../lib/exceptions.js';

export function ExceptionCaseDetail(props: {
  item: ExceptionCaseView;
  roles: readonly string[];
  disabled: boolean;
  phase: string;
  detail?: string;
  onDisassociate: () => void;
}) {
  const item = props.item;
  if (item.type === 'custody_restriction') {
    return (
      <div data-testid="exception-detail">
        <div data-testid="e1-minimum">
          <p data-testid="e1-blocked-status">Release blocked</p>
          <p data-testid="e1-owner">Responsible owner: {item.ownerName ?? 'Unassigned'}</p>
        </div>
      </div>
    );
  }

  const row = classifyExceptionType(item.type);
  const reviewer =
    item.secondaryReviewerName || item.secondaryReviewerRequired
      ? `Named reviewer: ${item.secondaryReviewerName ?? 'none'}. ${REVIEWER_NOT_APPROVAL}`
      : null;

  let blocked: string | null = null;
  let executable = false;
  if (row.kind === 'unsupported' || row.kind === 'blocked' || row.kind === 'not_rcc') {
    blocked = row.message;
  } else {
    const plan = planMismatchedVisitResolve({
      roles: props.roles,
      type: item.type,
      visitId: item.visitId,
      visitVersion: item.visitId ? 1 : null,
      evidenceRefs: [],
    });
    if (!plan.send || props.disabled) {
      blocked = props.disabled
        ? 'Visit resolve is not executable while the view is offline, stale, or denied.'
        : plan.message;
    } else {
      executable = true;
    }
  }

  return (
    <div data-testid="exception-detail">
      <h2>{EXCEPTION_TYPE_LABEL[item.type]}</h2>
      <p className="hint">
        {caseStatusLabel(item.status)} · Owner: {item.ownerName ?? 'Unassigned'}
      </p>
      <p>{item.displayReason}</p>
      {reviewer ? (
        <p data-testid="reviewer-note">{reviewer}</p>
      ) : null}
      {row.kind === 'unsupported' ? (
        <p data-testid="resolution-unavailable">{row.message}</p>
      ) : null}
      {row.kind === 'visit_resolve' ? (
        <p data-testid="approved-action">{RESOLUTION_LABEL[row.resolution]}</p>
      ) : null}
      {blocked ? (
        <p className="hint" data-testid="resolution-blocked" role="status">
          {blocked}
        </p>
      ) : null}
      {executable ? (
        <button type="button" data-testid="disassociate-visit" onClick={props.onDisassociate}>
          Disassociate false observation
        </button>
      ) : null}
      <p className="hint" data-testid="unresolved-ack">
        {ACKNOWLEDGEMENT_COPY}
      </p>
      {props.phase !== 'idle' && props.detail ? (
        <p className="hint" data-testid="resolve-phase">
          {props.phase}: {props.detail}
        </p>
      ) : null}
    </div>
  );
}
