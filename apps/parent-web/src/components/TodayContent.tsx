import type { TodaySnapshot } from '../api/types';
import type { TodayContentKind } from '../lib/todayViewModel';
import { ChildCard } from './ChildCard';

export function TodayContent(props: {
  kind: TodayContentKind;
  snapshot: TodaySnapshot | null;
  actionsDisabled: boolean;
  errorDetail?: string | null;
  onRetry?: () => void;
  onRequestPlanChange?: (studentId: string) => void;
}) {
  switch (props.kind) {
    case 'loading':
      return (
        <section className="panel" data-testid="today-loading" aria-busy="true">
          <h2>Today</h2>
          <div className="skeleton" aria-hidden />
          <div className="skeleton" aria-hidden />
          <span className="hint">Loading child cards…</span>
        </section>
      );
    case 'denied':
      return (
        <section className="panel panel--denied" data-testid="today-denied">
          <h2>Access unavailable</h2>
          <p>
            This account has no authorized relationship for the selected school. Matching name or
            email alone never unlocks student access.
          </p>
          {props.errorDetail ? <p className="hint">{props.errorDetail}</p> : null}
        </section>
      );
    case 'pending-link':
      return (
        <section className="panel" data-testid="today-pending-link">
          <h2>Awaiting school review</h2>
          <p>
            Your account is signed in, but no approved child links are available yet. This is not an
            error — invitation / linking is pending school approval.
          </p>
        </section>
      );
    case 'empty-day':
      return (
        <section className="panel" data-testid="today-empty-day">
          <h2>No pickup planned for today</h2>
          <p>
            You have linked children, but there is no pickup plan for this school-local date. This is
            not a school outage.
          </p>
          {props.snapshot?.children.map((c) => (
            <ChildCard key={c.studentId} child={c} actionsDisabled={props.actionsDisabled} onRequestPlanChange={props.onRequestPlanChange} />
          ))}
        </section>
      );
    case 'offline':
      return (
        <section className="panel" data-testid="today-offline">
          <h2>Offline</h2>
          <p>No last-known Today snapshot to show. Reconnect and refresh.</p>
          {props.onRetry ? (
            <button type="button" className="chip chip--primary" onClick={props.onRetry}>
              Retry
            </button>
          ) : null}
        </section>
      );
    case 'error':
      return (
        <section className="panel" data-testid="today-error">
          <h2>Something went wrong</h2>
          <p>{props.errorDetail ?? 'Unable to load Today.'}</p>
          {props.onRetry ? (
            <button type="button" className="chip chip--primary" onClick={props.onRetry}>
              Retry
            </button>
          ) : null}
        </section>
      );
    case 'children':
    default:
      return (
        <section className="panel" data-testid="today-children">
          <h2>Today · authorized children</h2>
          <p className="hint">
            Only linked children for this guardian. No schoolwide queue or other families’ vehicles.
          </p>
          {props.snapshot?.children.map((c) => (
            <ChildCard key={c.studentId} child={c} actionsDisabled={props.actionsDisabled} onRequestPlanChange={props.onRequestPlanChange} />
          ))}
        </section>
      );
  }
}
