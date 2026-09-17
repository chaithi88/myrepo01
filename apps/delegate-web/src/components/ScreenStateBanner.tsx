'use client';

import { OFFLINE_CONTACT, STALE_BANNER, type DelegateScreenState } from '../lib/screenState';

const COPY: Record<DelegateScreenState, { title: string; body: string }> = {
  normal: { title: 'Normal', body: 'Pass eligible.' },
  stale: { title: STALE_BANNER.title, body: STALE_BANNER.body },
  error: {
    title: 'Error',
    body: 'Could not update this pass. Retry uses safe revalidation — tokens are never shown in errors.',
  },
  denied: {
    title: 'Unavailable',
    body: 'This link is not authorized for display.',
  },
  offline: {
    title: 'Offline',
    body: OFFLINE_CONTACT,
  },
  loading: { title: 'Loading', body: 'Updating pass…' },
};

export function ScreenStateBanner(props: {
  state: DelegateScreenState;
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
        <button type="button" className="btn btn--primary" onClick={props.onRefresh}>
          Refresh
        </button>
      ) : null}
    </div>
  );
}
