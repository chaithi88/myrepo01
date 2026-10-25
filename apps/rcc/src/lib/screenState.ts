import type { ScreenState } from '@rideguard/ui';

export type LiveScreenState = ScreenState;

export function resolveScreenState(opts: {
  loading: boolean;
  offline: boolean;
  denied: boolean;
  error: boolean;
  stale: boolean;
  forced?: LiveScreenState | null;
}): LiveScreenState {
  if (opts.forced) return opts.forced;
  if (opts.loading) return 'loading';
  if (opts.offline) return 'offline';
  if (opts.denied) return 'denied';
  if (opts.error) return 'error';
  if (opts.stale) return 'stale';
  return 'normal';
}

/** Query param demo: ?forceState=stale|error|denied|offline|loading|normal */
export function forcedStateFromSearch(search: string): LiveScreenState | null {
  const params = new URLSearchParams(search);
  const raw = params.get('forceState');
  const allowed: LiveScreenState[] = [
    'normal',
    'stale',
    'error',
    'denied',
    'offline',
    'loading',
  ];
  if (raw && (allowed as string[]).includes(raw)) return raw as LiveScreenState;
  return null;
}

/**
 * P2-096: Live soft-disables every high-impact action on stale data, a lost connection, or a
 * denied screen. Shared by useLiveWorkspace so the rule is tested directly.
 */
export function liveHighImpactDisabled(opts: {
  stale: boolean;
  offline: boolean;
  screenState: LiveScreenState;
}): boolean {
  return opts.stale || opts.offline || opts.screenState === 'denied';
}
