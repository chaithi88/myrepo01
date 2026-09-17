/**
 * Deep-link validation for rideguard-parent:// scheme (TASK-P2-009).
 * Rejects malformed URLs, foreign hosts/schemes, and unknown routes.
 */

export const PARENT_DEEP_LINK_SCHEME = 'rideguard-parent';

/** Allowed path segments (no host authority required for custom scheme). */
export const ALLOWED_ROUTES = ['today', 'invitation', 'signin'] as const;

export type AllowedRoute = (typeof ALLOWED_ROUTES)[number];

export type DeepLinkParseResult =
  | {
      ok: true;
      scheme: typeof PARENT_DEEP_LINK_SCHEME;
      route: AllowedRoute;
      /** Optional invitation id when route === invitation */
      invitationId?: string;
      rawPath: string;
    }
  | {
      ok: false;
      reason:
        | 'empty'
        | 'unparseable'
        | 'foreign_scheme'
        | 'foreign_host'
        | 'unknown_route'
        | 'malformed_path'
        | 'invalid_invitation_id';
      detail?: string;
    };

const INVITATION_ID_RE = /^[0-9a-fA-F-]{8,64}$/;

function normalizePath(pathname: string): string {
  let p = pathname.trim();
  if (!p || p === '/') return '';
  if (p.startsWith('/')) p = p.slice(1);
  if (p.endsWith('/')) p = p.slice(0, -1);
  return p;
}

function isAllowedRoute(value: string): value is AllowedRoute {
  return (ALLOWED_ROUTES as readonly string[]).includes(value);
}

/**
 * Parse and validate a deep-link URL string.
 * Accepts: rideguard-parent://today, rideguard-parent:///today,
 *          rideguard-parent://invitation/<id>
 * Rejects: http(s), other schemes, non-empty foreign hosts, unknown routes.
 */
export function parseParentDeepLink(input: string | null | undefined): DeepLinkParseResult {
  if (input == null || String(input).trim() === '') {
    return { ok: false, reason: 'empty' };
  }

  const raw = String(input).trim();

  let url: URL;
  try {
    // URL parser treats rideguard-parent://today as host=today; handle both host-as-path and path forms.
    url = new URL(raw);
  } catch {
    return { ok: false, reason: 'unparseable', detail: raw.slice(0, 120) };
  }

  const scheme = url.protocol.replace(/:$/, '').toLowerCase();
  if (scheme !== PARENT_DEEP_LINK_SCHEME) {
    return { ok: false, reason: 'foreign_scheme', detail: scheme };
  }

  // Custom schemes: some parsers put the first segment in hostname.
  const host = (url.hostname || '').toLowerCase();
  const pathFromUrl = normalizePath(url.pathname);

  let segments: string[] = [];
  if (host && isAllowedRoute(host)) {
    // rideguard-parent://today or rideguard-parent://invitation/uuid
    segments = [host, ...pathFromUrl.split('/').filter(Boolean)];
  } else if (host === '' || host === 'localhost') {
    // rideguard-parent:///today  or empty host
    segments = pathFromUrl.split('/').filter(Boolean);
  } else if (host.includes('.')) {
    // e.g. rideguard-parent://evil.example/today
    return { ok: false, reason: 'foreign_host', detail: host };
  } else {
    // Single-token host that is not an allowed route (e.g. pickup-bay)
    return { ok: false, reason: 'unknown_route', detail: host };
  }

  if (segments.length === 0) {
    return { ok: false, reason: 'malformed_path', detail: 'missing route' };
  }

  const route = segments[0]?.toLowerCase();
  if (!isAllowedRoute(route)) {
    return { ok: false, reason: 'unknown_route', detail: route };
  }

  if (route === 'invitation') {
    const invitationId = segments[1];
    if (!invitationId || !INVITATION_ID_RE.test(invitationId)) {
      return { ok: false, reason: 'invalid_invitation_id', detail: invitationId };
    }
    if (segments.length > 2) {
      return { ok: false, reason: 'malformed_path', detail: 'extra segments' };
    }
    return {
      ok: true,
      scheme: PARENT_DEEP_LINK_SCHEME,
      route: 'invitation',
      invitationId,
      rawPath: segments.join('/'),
    };
  }

  if (segments.length > 1) {
    return { ok: false, reason: 'malformed_path', detail: 'extra segments' };
  }

  return {
    ok: true,
    scheme: PARENT_DEEP_LINK_SCHEME,
    route,
    rawPath: segments.join('/'),
  };
}

/** True when URL is a validated rideguard-parent deep link. */
export function isValidParentDeepLink(input: string | null | undefined): boolean {
  return parseParentDeepLink(input).ok;
}
