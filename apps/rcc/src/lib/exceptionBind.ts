/**
 * Bind RCC Exceptions/Admin to the P2-031b routes (TASK-P2-031c).
 * Paths and roles match OpenAPI on tip 1c0ab35. Do not invent policy.
 * A 404 is an unknown or other-school id, never an empty successful list
 * and never "route not implemented".
 */

export const EXCEPTION_LIST_PATH = '/v1/exceptions';
export const AUDIT_EVENTS_PATH = '/v1/audit-events';
export const MEMBERSHIPS_PATH = '/v1/memberships';

/** GET/POST /v1/exceptions and GET /v1/audit-events. */
export const EXCEPTION_READ_ROLES = ['exception_operator', 'rcc_operator', 'school_admin'] as const;

/** POST /v1/exceptions/{id}/resolve. rcc_operator is not included. */
export const EXCEPTION_RESOLVE_ROLES = ['exception_operator'] as const;

/** POST /v1/memberships. */
export const MEMBERSHIP_WRITE_ROLES = ['school_admin'] as const;

export function exceptionItemPath(exceptionId: string): string {
  return `/v1/exceptions/${encodeURIComponent(exceptionId)}`;
}

export function exceptionResolvePath(exceptionId: string): string {
  return `${exceptionItemPath(exceptionId)}/resolve`;
}

export function exceptionListPath(sessionId: string): string {
  const q = new URLSearchParams({ sessionId });
  return `${EXCEPTION_LIST_PATH}?${q.toString()}`;
}

export function auditEventsPath(sessionId?: string): string {
  if (!sessionId) return AUDIT_EVENTS_PATH;
  return `${AUDIT_EVENTS_PATH}?${new URLSearchParams({ sessionId }).toString()}`;
}

export const NOT_FOUND_MESSAGE =
  'Not found. An unknown or other-school id is HTTP 404, not an empty list and not a successful read.';

export type ScopedRead =
  | { kind: 'ok'; empty: boolean }
  | { kind: 'not_found'; message: string }
  | { kind: 'denied'; message: string }
  | { kind: 'failed'; message: string };

/**
 * Classify a list or item read. HTTP 200 with zero rows is a real empty list.
 * HTTP 404 must not be presented as that empty list.
 */
export function interpretScopedRead(status: number, itemCount: number | null): ScopedRead {
  if (status === 404) {
    return { kind: 'not_found', message: NOT_FOUND_MESSAGE };
  }
  if (status === 401 || status === 403) {
    return {
      kind: 'denied',
      message: 'Role denied. The server did not return an empty list.',
    };
  }
  if (status >= 200 && status < 300) {
    return { kind: 'ok', empty: (itemCount ?? 0) === 0 };
  }
  return { kind: 'failed', message: `Request failed (HTTP ${status}). Result is not an empty success.` };
}

export function mayReadExceptions(roles: readonly string[]): boolean {
  return roles.some((role) => (EXCEPTION_READ_ROLES as readonly string[]).includes(role));
}

export function mayResolveExceptions(roles: readonly string[]): boolean {
  return roles.some((role) => (EXCEPTION_RESOLVE_ROLES as readonly string[]).includes(role));
}

export function mayAssignMembership(roles: readonly string[]): boolean {
  return roles.some((role) => (MEMBERSHIP_WRITE_ROLES as readonly string[]).includes(role));
}
