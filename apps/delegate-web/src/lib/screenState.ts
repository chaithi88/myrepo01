import type { ScreenState } from '@rideguard/ui';
import type { GrantOutcome } from '../api/types';

export type DelegateScreenState = ScreenState;

export function resolveScreenState(opts: {
  loading: boolean;
  offline: boolean;
  error: boolean;
  stale: boolean;
  outcome: GrantOutcome | null;
}): DelegateScreenState {
  if (opts.loading) return 'loading';
  if (opts.offline) return 'offline';
  if (opts.outcome === 'denied' || opts.outcome === 'invalid') return 'denied';
  if (opts.error) return 'error';
  if (opts.stale) return 'stale';
  return 'normal';
}

export const STALE_BANNER = {
  title: 'This pass may be out of date',
  body: 'Refresh to revalidate from the server. The QR is dimmed until refresh.',
} as const;

export const OFFLINE_CONTACT =
  'No smartphone connectivity: contact school staff for the approved manual exception. Do not fabricate a digital verification.';
