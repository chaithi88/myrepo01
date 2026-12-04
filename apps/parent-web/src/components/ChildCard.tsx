import type { TodayChildCard } from '../api/types';

function methodLabel(m: TodayChildCard['pickupMethod']): string {
  switch (m) {
    case 'car_pickup':
    case 'car':
      return 'Car pickup';
    case 'walker':
      return 'Walker';
    case 'bus':
      return 'Bus';
    case 'other':
      return 'Other';
    case 'none':
      return 'No method';
    default:
      return String(m);
  }
}

function statusLabel(s: TodayChildCard['broadStatus']): string {
  switch (s) {
    case 'expected':
      return 'Expected';
    case 'in_progress':
    case 'in-progress':
      return 'Pickup in progress';
    case 'completed':
      return 'Completed';
    case 'held':
      return 'Held';
    case 'other_method':
    case 'other':
      return 'Other method';
    case 'no_plan':
      return 'No plan today';
    default:
      return String(s);
  }
}

export function ChildCard(props: {
  child: TodayChildCard;
  actionsDisabled: boolean;
  /** Opens the Pickup plan tab focused on this child (P2-026). */
  onRequestPlanChange?: (studentId: string) => void;
}) {
  const { child } = props;
  return (
    <article className="card child-card" data-testid="child-card" data-student-id={child.studentId}>
      <div className="card__title">{child.displayName}</div>
      <div className="card__row">
        <span>Method: {methodLabel(child.pickupMethod)}</span>
        <span className="badge badge--ok">{statusLabel(child.broadStatus)}</span>
        {child.dismissalLabel ? (
          <span className="badge badge--synth" data-testid="dismissal-label">
            {child.dismissalLabel}
          </span>
        ) : null}
        {child.disposition ? (
          <span
            className="badge badge--synth"
            data-testid="disposition-status"
            data-disposition={child.disposition.kind}
          >
            {child.disposition.label}
          </span>
        ) : null}
        {child.relationshipStatus === 'pending-school-approval' ? (
          <span className="badge badge--synth">Pending school approval</span>
        ) : null}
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
          <span className="badge badge--synth">Link: {child.delegationChip}</span>
        ) : null}
        {child.carpoolChip ? (
          <span className="badge badge--synth">Carpool: {child.carpoolChip}</span>
        ) : null}
        {child.selfReportPending && !child.disposition ? (
          <span className="hint">Self-report arrival: request only (not school-observed)</span>
        ) : null}
      </div>
      <div className="actions">
        <button
          type="button"
          className="chip"
          data-testid="request-plan-change"
          disabled={props.actionsDisabled || !props.onRequestPlanChange}
          title={
            props.actionsDisabled
              ? 'Refresh required before consequential actions'
              : 'Open Pickup plan to request a method change'
          }
          onClick={() => props.onRequestPlanChange?.(child.studentId)}
        >
          Request plan change
        </button>
        {child.disposition ? null : (
          // P2-131p follow-up: no self-report once the school recorded a final disposition
          // (absent / bus / walker); the server blocks car pickup for that child (STUDENT_UNAVAILABLE).
          <button
            type="button"
            className="chip"
            data-testid="self-report-arrival"
            disabled={props.actionsDisabled}
            title="Self-report is a request/supporting signal only"
          >
            Self-report arrival
          </button>
        )}
      </div>
    </article>
  );
}
