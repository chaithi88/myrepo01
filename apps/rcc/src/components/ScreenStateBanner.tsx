import type { LiveScreenState } from '../lib/screenState.js';

const COPY: Record<LiveScreenState, { title: string; body: string }> = {
  normal: {
    title: 'Normal',
    body: 'Live workspace connected. Server guards remain authoritative.',
  },
  stale: {
    title: 'View may be out of date',
    body: 'Soft-disabling high-impact commits until you refresh. Do not silently overwrite.',
  },
  error: {
    title: 'Error',
    body: 'A command failed. Retry uses a fresh idempotency key; last known committed data stays visible.',
  },
  denied: {
    title: 'Denied',
    body: 'Authorization or school-scope policy blocked this action. Backend remains authority.',
  },
  offline: {
    title: 'Offline',
    body: 'Connectivity lost. Do not queue release/signal for automatic replay after reconnect.',
  },
  loading: {
    title: 'Loading',
    body: 'Hydrating Live workspace…',
  },
};

export function ScreenStateBanner(props: {
  state: LiveScreenState;
  detail?: string | null;
  onRefresh?: () => void;
}) {
  if (props.state === 'normal' && !props.detail) return null;
  const copy = COPY[props.state];
  return (
    <div
      className={`banner banner--${props.state}`}
      role="status"
      data-screen-state={props.state}
      aria-live="polite"
    >
      <div>
        <strong>{copy.title}</strong>
        <div>{copy.body}</div>
        {props.detail ? <div className="hint">{props.detail}</div> : null}
      </div>
      {(props.state === 'stale' || props.state === 'offline' || props.state === 'error') &&
      props.onRefresh ? (
        <ActionRefresh onRefresh={props.onRefresh} />
      ) : null}
    </div>
  );
}

function ActionRefresh({ onRefresh }: { onRefresh: () => void }) {
  return (
    <button type="button" className="chip chip--primary" onClick={onRefresh}>
      Refresh
    </button>
  );
}
