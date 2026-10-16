/**
 * Shared API-target guard (P2-085u live test, P2-085v seed script).
 * Pure, no I/O. Not used by the app runtime. Parses with WHATWG URL (no
 * substring matching). Refuses unset/empty/invalid/non-http targets and the
 * running demo ports (:4000 cloud-api, :3002 teacher-web) on loopback/any hosts.
 */
export const FORBIDDEN_DEMO_PORTS: readonly number[] = [4000, 3002];
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '0.0.0.0', '::1', '[::1]']);

export class ApiTargetGuardError extends Error {
  constructor(label: string, message: string) {
    super(`[${label}] ${message}`);
    this.name = 'ApiTargetGuardError';
  }
}

function effectivePort(u: URL): number {
  if (u.port) return Number(u.port);
  return u.protocol === 'https:' ? 443 : 80;
}

/** True when the parsed URL is a demo port on a loopback/any host. */
export function isDemoTarget(u: URL): boolean {
  return LOOPBACK_HOSTS.has(u.hostname.toLowerCase()) && FORBIDDEN_DEMO_PORTS.includes(effectivePort(u));
}

export interface ApiTargetOptions {
  /** Prefix for error messages, e.g. "P2-085u live-test guard". */
  label: string;
  /** Hint appended to the unset/empty error. */
  unsetHint: string;
  /** Allow demo targets (seed script explicit opt-in only). */
  allowDemo?: boolean;
  /** Hint appended to the demo-target error. */
  demoHint?: string;
}

/** Returns the normalized base URL (no trailing slash) or throws ApiTargetGuardError. */
export function resolveApiTarget(raw: string | undefined | null, opts: ApiTargetOptions): string {
  const value = (raw ?? '').trim();
  if (!value) {
    throw new ApiTargetGuardError(opts.label, `API base URL is unset or empty. ${opts.unsetHint}`);
  }
  let u: URL;
  try {
    u = new URL(value);
  } catch {
    throw new ApiTargetGuardError(opts.label, `API base URL is not a valid URL: ${JSON.stringify(value)}`);
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw new ApiTargetGuardError(opts.label, `API base URL must be http(s): ${u.protocol}`);
  }
  if (isDemoTarget(u) && !opts.allowDemo) {
    throw new ApiTargetGuardError(
      opts.label,
      `API base URL ${value} targets the running demo port ${effectivePort(u)} on ${u.hostname.toLowerCase()}. ${opts.demoHint ?? 'Use a temp port with an isolated DB.'}`,
    );
  }
  return value.replace(/\/+$/, '');
}

// ---------------------------------------------------------------------------
// Seed script (P2-085v)

export const ALLOW_DEMO_SEED_ENV = 'RIDEGUARD_ALLOW_DEMO_SEED';
export const ALLOW_DEMO_SEED_FLAG = '--allow-demo-seed';
export const BASE_URL_FLAG = '--base-url';

export interface SeedTarget {
  base: string;
  allowDemo: boolean;
  source: 'flag' | 'env';
}

/**
 * Seed target from `--base-url=<url>` / `--base-url <url>` (wins) or
 * NEXT_PUBLIC_API_BASE_URL. Demo targets need RIDEGUARD_ALLOW_DEMO_SEED=1 or --allow-demo-seed.
 */
export function resolveSeedTarget(
  env: Record<string, string | undefined>,
  argv: readonly string[],
): SeedTarget {
  let flagUrl: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === BASE_URL_FLAG) flagUrl = argv[i + 1] ?? '';
    else if (a.startsWith(`${BASE_URL_FLAG}=`)) flagUrl = a.slice(BASE_URL_FLAG.length + 1);
  }
  const allowDemo = env[ALLOW_DEMO_SEED_ENV] === '1' || argv.includes(ALLOW_DEMO_SEED_FLAG);
  const raw = flagUrl ?? env.NEXT_PUBLIC_API_BASE_URL;
  const base = resolveApiTarget(raw, {
    label: 'P2-085v seed guard',
    unsetHint: `Pass ${BASE_URL_FLAG}=http://127.0.0.1:<port> or set NEXT_PUBLIC_API_BASE_URL. There is no :4000 fallback.`,
    allowDemo,
    demoHint: `Refusing to seed the demo. Set ${ALLOW_DEMO_SEED_ENV}=1 or pass ${ALLOW_DEMO_SEED_FLAG} only if you really intend to seed it.`,
  });
  return { base, allowDemo, source: flagUrl !== undefined ? 'flag' : 'env' };
}

// ---------------------------------------------------------------------------
// Reachability (P2-085v live test)

export class ApiUnreachableError extends Error {
  constructor(message: string) {
    super(`[P2-085v live-test guard] ${message}`);
    this.name = 'ApiUnreachableError';
  }
}

/** GET <base>/health; throws ApiUnreachableError on refused/timeout/non-2xx/ok!=true. */
export async function assertApiReachable(
  base: string,
  opts: { timeoutMs?: number; fetchImpl?: typeof fetch } = {},
): Promise<void> {
  const f = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 3000;
  let res: Response;
  try {
    res = await f(`${base}/health`, { signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    const err = e as { name?: string; cause?: { code?: string }; message?: string };
    const why =
      err.name === 'TimeoutError' || err.name === 'AbortError'
        ? `timed out after ${timeoutMs}ms`
        : err.cause?.code ?? err.message ?? String(e);
    throw new ApiUnreachableError(`${base}/health unreachable (${why}). Start the temp cloud-api first; not skipping.`);
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* non-JSON */
  }
  if (!res.ok || (body as { ok?: unknown } | null)?.ok !== true) {
    throw new ApiUnreachableError(`${base}/health failed (status ${res.status}, body ${JSON.stringify(body)}). Not skipping.`);
  }
}
