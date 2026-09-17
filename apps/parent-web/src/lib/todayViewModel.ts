import type { TodaySnapshot } from '../api/types.js';
import type { ParentScreenState } from './screenState.js';

export type TodayContentKind =
  | 'children'
  | 'empty-day'
  | 'pending-link'
  | 'denied'
  | 'loading'
  | 'error'
  | 'offline';

/**
 * Maps snapshot + screen state into a single content kind for Today.
 * Never flash empty/denied while loading.
 */
export function resolveTodayContent(opts: {
  screenState: ParentScreenState;
  snapshot: TodaySnapshot | null;
}): TodayContentKind {
  const { screenState, snapshot } = opts;
  if (screenState === 'loading') return 'loading';
  if (screenState === 'denied') return 'denied';
  if (screenState === 'offline' && !snapshot) return 'offline';
  if (screenState === 'error' && !snapshot) return 'error';
  if (!snapshot) return screenState === 'error' ? 'error' : 'loading';
  if (snapshot.pendingLink) return 'pending-link';
  if (snapshot.emptyDay || snapshot.children.every((c) => c.broadStatus === 'no_plan')) {
    return 'empty-day';
  }
  if (snapshot.children.length === 0) return 'pending-link';
  return 'children';
}
