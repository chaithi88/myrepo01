import { STALE_BANNER, type ParentScreenState } from '../lib/screenState.js';

const COPY: Record<ParentScreenState, { title: string; body: string }> = {
  normal: {
    title: 'Normal',
    body: 'Connected. Showing authorized children for this guardian only.',
  },
  stale: {
    title: STALE_BANNER.title,
    body: STALE_BANNER.body,
  },
  error: {
    title: 'Error',
    body: 'Could not load Today. Retry keeps the last safe child list when available.',
  },
  denied: {
    title: 'Unavailable',
    body: 'No authorized relationship for this school. Another household’s children are never shown.',
  },
  offline: {
    title: 'Offline',
    body: 'Connectivity lost. Do not queue plan-change or revoke for blind replay. Revalidate on reconnect.',
  },
  loading: {
    title: 'Loading',
    body: 'Hydrating Today…',
  },
};

export function ScreenStateBanner(props: {
  state: ParentScreenState;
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
      data-testid="screen-state-banner"
      aria-live="polite"
    >
      <div>
        <strong>{copy.title}</strong>
        <div>{copy.body}</div>
        {props.detail ? <div className="hint">{props.detail}</div> : null}
      </div>
      {(props.state === 'stale' || props.state === 'offline' || props.state === 'error') &&
      props.onRefresh ? (
        <button type="button" className="chip chip--primary" onClick={props.onRefresh}>
          Refresh
        </button>
      ) : null}
    </div>
  );
}
