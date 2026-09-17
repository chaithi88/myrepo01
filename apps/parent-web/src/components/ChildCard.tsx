import type { TodayChildCard } from '../api/types.js';

function methodLabel(m: TodayChildCard['pickupMethod']): string {
  switch (m) {
    case 'car_pickup':
      return 'Car pickup';
    case 'walker':
      return 'Walker';
    case 'bus':
      return 'Bus';
    case 'other':
      return 'Other';
    case 'none':
      return 'No method';
  }
}

function statusLabel(s: TodayChildCard['broadStatus']): string {
  switch (s) {
    case 'expected':
      return 'Expected';
    case 'in_progress':
      return 'Pickup in progress';
    case 'completed':
      return 'Completed';
    case 'held':
      return 'Held';
    case 'other_method':
      return 'Other method';
    case 'no_plan':
      return 'No plan today';
  }
}

export function ChildCard(props: {
  child: TodayChildCard;
  actionsDisabled: boolean;
}) {
  const { child } = props;
  return (
    <article className="card child-card" data-testid="child-card" data-student-id={child.studentId}>
      <div className="card__title">{child.displayName}</div>
      <div className="card__row">
        <span>Method: {methodLabel(child.pickupMethod)}</span>
        <span className="badge badge--ok">{statusLabel(child.broadStatus)}</span>
      </div>
      <div className="card__row">
        {child.cutoffLocalTime ? (
          <span>Cutoff {child.cutoffLocalTime} (school TZ)</span>
        ) : null}
        {child.planChangeStatus === 'cutoff-passed-school-review' ? (
          <span className="badge badge--stale-chip">In school review</span>
        ) : child.planChangeStatus === 'within-cutoff' ? (
          <span className="hint">Within cutoff</span>
        ) : null}
      </div>
      <div className="card__row">
        {child.delegationChip ? (
          <span className="badge badge--synth">Delegation: {child.delegationChip}</span>
        ) : null}
        {child.carpoolChip ? (
          <span className="badge badge--synth">Carpool: {child.carpoolChip}</span>
        ) : null}
        {child.selfReportPending ? (
          <span className="hint">Self-report arrival: request only (not school-observed)</span>
        ) : null}
      </div>
      <div className="actions">
        <button
          type="button"
          className="chip"
          disabled={props.actionsDisabled}
          title={
            props.actionsDisabled
              ? 'Refresh required before consequential actions'
              : 'Demo only — plan change not wired to cloud-api yet'
          }
        >
          Request plan change
        </button>
        <button
          type="button"
          className="chip"
          disabled={props.actionsDisabled}
          title="Self-report is a request/supporting signal only"
        >
          Self-report arrival
        </button>
      </div>
    </article>
  );
}
