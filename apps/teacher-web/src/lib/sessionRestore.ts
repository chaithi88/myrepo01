import type { WorkspaceRole } from './types';

/**
 * Auth / workspace redirect after StaffProvider session restore.
 * While `loading` is true, actor is still null even if sessionStorage has a
 * session — redirecting then bounces /classroom and /pickup to login.
 */
export type SessionRouteDecision =
  | { kind: 'wait' }
  | { kind: 'redirect'; to: '/' | '/classroom' | '/pickup' }
  | { kind: 'ready' };

export function decideWorkspaceRoute(opts: {
  loading: boolean;
  hasActor: boolean;
  workspace: WorkspaceRole | null;
  page: 'classroom' | 'pickup';
}): SessionRouteDecision {
  if (opts.loading) return { kind: 'wait' };
  if (!opts.hasActor) return { kind: 'redirect', to: '/' };
  if (opts.page === 'classroom' && opts.workspace === 'pickup') {
    return { kind: 'redirect', to: '/pickup' };
  }
  if (opts.page === 'pickup' && opts.workspace === 'classroom') {
    return { kind: 'redirect', to: '/classroom' };
  }
  return { kind: 'ready' };
}
