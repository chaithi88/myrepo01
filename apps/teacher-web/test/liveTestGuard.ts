/**
 * TASK-P2-085u — guard for the live integration test. The test-only
 * http://127.0.0.1:4000 fallback is gone: the live test needs an explicit
 * NEXT_PUBLIC_API_BASE_URL, and that URL must not point at the running demo
 * (cloud-api :4000 or teacher-web :3002) on a loopback/any host.
 * Validation parses the URL with WHATWG URL (no substring matching).
 */
export const FORBIDDEN_LIVE_PORTS: readonly number[] = [4000, 3002];
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '0.0.0.0', '::1', '[::1]']);

export class LiveTestGuardError extends Error {
  constructor(message: string) {
    super(`[P2-085u live-test guard] ${message}`);
    this.name = 'LiveTestGuardError';
  }
}

function effectivePort(u: URL): number {
  if (u.port) return Number(u.port);
  return u.protocol === 'https:' ? 443 : 80;
}

/** Returns the normalized base URL or throws LiveTestGuardError. */
export function resolveLiveApiBase(raw: string | undefined | null): string {
  const value = (raw ?? '').trim();
  if (!value) {
    throw new LiveTestGuardError(
      'NEXT_PUBLIC_API_BASE_URL is unset or empty. Start a temp cloud-api on a free port with an isolated DB and set NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:<port>. Refusing to fall back to :4000.',
    );
  }
  let u: URL;
  try {
    u = new URL(value);
  } catch {
    throw new LiveTestGuardError(`NEXT_PUBLIC_API_BASE_URL is not a valid URL: ${JSON.stringify(value)}`);
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw new LiveTestGuardError(`NEXT_PUBLIC_API_BASE_URL must be http(s): ${u.protocol}`);
  }
  const host = u.hostname.toLowerCase();
  const port = effectivePort(u);
  if (LOOPBACK_HOSTS.has(host) && FORBIDDEN_LIVE_PORTS.includes(port)) {
    throw new LiveTestGuardError(
      `NEXT_PUBLIC_API_BASE_URL=${value} targets the running demo port ${port} on ${host}. Use a temp port with an isolated DB.`,
    );
  }
  return value.replace(/\/+$/, '');
}
