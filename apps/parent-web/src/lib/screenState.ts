import type { ScreenState } from '@rideguard/ui';

export type ParentScreenState = ScreenState;

export function resolveScreenState(opts: {
  loading: boolean;
  offline: boolean;
  denied: boolean;
  error: boolean;
  stale: boolean;
  forced?: ParentScreenState | null;
}): ParentScreenState {
  if (opts.forced) return opts.forced;
  if (opts.loading) return 'loading';
  if (opts.offline) return 'offline';
  if (opts.denied) return 'denied';
  if (opts.error) return 'error';
  if (opts.stale) return 'stale';
  return 'normal';
}

/** Query param demo: ?forceState=stale|error|denied|offline|loading|normal */
export function forcedStateFromSearch(search: string): ParentScreenState | null {
  const params = new URLSearchParams(search);
  const raw = params.get('forceState');
  const allowed: ParentScreenState[] = [
    'normal',
    'stale',
    'error',
    'denied',
    'offline',
    'loading',
  ];
  if (raw && (allowed as string[]).includes(raw)) return raw as ParentScreenState;
  return null;
}

export const STALE_BANNER = {
  title: "Today's plan may be out of date",
  body: 'Refresh to reconstruct the committed server state. Soft-disabling plan-change submits until refresh.',
} as const;

/** Soft-disable consequential parent actions while stale/offline. */
export function consequentialActionsDisabled(state: ParentScreenState): boolean {
  return state === 'stale' || state === 'offline' || state === 'loading' || state === 'denied';
}
