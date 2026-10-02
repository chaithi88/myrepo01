/** Hash routes for RCC workspaces. Refresh reconstructs the screen; it does not repeat a mutation. */

export type WorkspaceId = 'live' | 'exceptions' | 'admin';

export function workspaceFromHash(hash: string): WorkspaceId {
  const normalized = hash.replace(/^#/, '').replace(/\/$/, '');
  if (normalized === '/exceptions' || normalized === 'exceptions') return 'exceptions';
  if (normalized === '/admin' || normalized === 'admin') return 'admin';
  return 'live';
}

export function hashForWorkspace(id: WorkspaceId): string {
  if (id === 'exceptions') return '#/exceptions';
  if (id === 'admin') return '#/admin';
  return '#/live';
}
