/**
 * Signed synthetic auth tokens (TASK-P2-018 / SEC-003 local hardening).
 *
 * LOCAL DEMO ONLY — not production IdP/OIDC (ADR-006 remains proposed).
 * Compact HS256 JWT via Node crypto only (no extra deps).
 *
 * Env:
 *   AUTH_MODE=signed-synthetic (default) | legacy-user-id (explicit opt-in emergency)
 *   SYNTHETIC_AUTH_HMAC_SECRET — demo secret (insecure default labeled below)
 *   SYNTHETIC_AUTH_AUD — expected audience (default: rideguard-local)
 *   SYNTHETIC_AUTH_TTL_SEC — mint TTL (default: 86400)
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { ApiError } from '../util/errors.js';

/** Documented insecure default — local synthetic demos only. Never use in networked/pilot. */
export const INSECURE_DEFAULT_SYNTHETIC_HMAC_SECRET =
  'rideguard-local-insecure-synthetic-hmac-do-not-use-networked';

export const DEFAULT_SYNTHETIC_AUD = 'rideguard-local';
export const DEFAULT_SYNTHETIC_TTL_SEC = 86_400;

export type AuthMode = 'signed-synthetic' | 'legacy-user-id';

export interface SyntheticTokenClaims {
  sub: string;
  aud: string;
  exp: number;
  iat: number;
  /** Marks token as local synthetic (not real IdP). */
  syn: true;
}

const JWT_HEADER = base64urlJson({ alg: 'HS256', typ: 'JWT' });

export function getAuthMode(): AuthMode {
  const raw = (process.env.AUTH_MODE ?? 'signed-synthetic').trim().toLowerCase();
  if (raw === 'legacy-user-id' || raw === 'legacy') return 'legacy-user-id';
  return 'signed-synthetic';
}

export function getSyntheticHmacSecret(): string {
  const fromEnv = process.env.SYNTHETIC_AUTH_HMAC_SECRET?.trim();
  if (fromEnv) return fromEnv;
  return INSECURE_DEFAULT_SYNTHETIC_HMAC_SECRET;
}

export function getSyntheticAudience(): string {
  return (process.env.SYNTHETIC_AUTH_AUD ?? DEFAULT_SYNTHETIC_AUD).trim() || DEFAULT_SYNTHETIC_AUD;
}

export function getSyntheticTtlSec(): number {
  const n = Number(process.env.SYNTHETIC_AUTH_TTL_SEC ?? DEFAULT_SYNTHETIC_TTL_SEC);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_SYNTHETIC_TTL_SEC;
  return Math.floor(n);
}

export function mintSyntheticToken(
  subjectUserId: string,
  opts?: { aud?: string; ttlSec?: number; secret?: string; nowSec?: number },
): string {
  const sub = String(subjectUserId ?? '').trim();
  if (!sub) throw new Error('mintSyntheticToken: sub (app_user id) required');
  const nowSec = opts?.nowSec ?? Math.floor(Date.now() / 1000);
  const ttl = opts?.ttlSec ?? getSyntheticTtlSec();
  const claims: SyntheticTokenClaims = {
    sub,
    aud: opts?.aud ?? getSyntheticAudience(),
    iat: nowSec,
    exp: nowSec + ttl,
    syn: true,
  };
  const payload = base64urlJson(claims);
  const signingInput = `${JWT_HEADER}.${payload}`;
  const sig = hmacSha256Base64url(signingInput, opts?.secret ?? getSyntheticHmacSecret());
  return `${signingInput}.${sig}`;
}

/**
 * Verify compact HS256 synthetic JWT. Throws ApiError on failure.
 * Returns subject (app_user id).
 */
export function verifySyntheticToken(
  token: string,
  opts?: { aud?: string; secret?: string; nowSec?: number },
): string {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new ApiError(401, 'UNSIGNED_TOKEN_REJECTED', 'Raw or malformed bearer rejected; signed synthetic token required');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) {
    throw new ApiError(401, 'INVALID_TOKEN', 'Malformed synthetic token');
  }

  let header: { alg?: string; typ?: string };
  try {
    header = JSON.parse(Buffer.from(base64urlToBuf(headerB64)).toString('utf8')) as {
      alg?: string;
      typ?: string;
    };
  } catch {
    throw new ApiError(401, 'INVALID_TOKEN', 'Malformed synthetic token header');
  }
  if (header.alg !== 'HS256') {
    throw new ApiError(401, 'INVALID_TOKEN', 'Unsupported token algorithm');
  }

  const signingInput = `${headerB64}.${payloadB64}`;
  const expected = hmacSha256Base64url(signingInput, opts?.secret ?? getSyntheticHmacSecret());
  if (!safeEqualB64url(sigB64, expected)) {
    throw new ApiError(401, 'INVALID_TOKEN', 'Invalid synthetic token signature');
  }

  let claims: Partial<SyntheticTokenClaims>;
  try {
    claims = JSON.parse(Buffer.from(base64urlToBuf(payloadB64)).toString('utf8')) as Partial<SyntheticTokenClaims>;
  } catch {
    throw new ApiError(401, 'INVALID_TOKEN', 'Malformed synthetic token payload');
  }

  const expectedAud = opts?.aud ?? getSyntheticAudience();
  if (claims.aud !== expectedAud) {
    throw new ApiError(401, 'INVALID_TOKEN', `Token audience mismatch (expected ${expectedAud})`);
  }

  const nowSec = opts?.nowSec ?? Math.floor(Date.now() / 1000);
  const exp = Number(claims.exp);
  if (!Number.isFinite(exp) || exp <= nowSec) {
    throw new ApiError(401, 'INVALID_TOKEN', 'Synthetic token expired');
  }

  const sub = String(claims.sub ?? '').trim();
  if (!sub) {
    throw new ApiError(401, 'INVALID_TOKEN', 'Synthetic token missing sub');
  }
  return sub;
}

/**
 * Resolve Bearer credential under current AUTH_MODE.
 * signed-synthetic (default): HMAC JWT only; raw user-id → UNSIGNED_TOKEN_REJECTED.
 * legacy-user-id: raw app_user.id accepted (explicit opt-in emergency local debug).
 */
export function resolveBearerSubject(bearerToken: string): string {
  const token = bearerToken.trim();
  if (!token) {
    throw new ApiError(401, 'UNAUTHENTICATED', 'Empty bearer token');
  }
  const mode = getAuthMode();
  if (mode === 'legacy-user-id') {
    // Looks like a JWT — still verify if three segments; otherwise treat as raw id.
    if (token.split('.').length === 3) {
      return verifySyntheticToken(token);
    }
    return token;
  }
  // Default: signed-synthetic — reject raw user ids (no dots / not 3 segments).
  if (token.split('.').length !== 3) {
    throw new ApiError(
      401,
      'UNSIGNED_TOKEN_REJECTED',
      'Raw user-id Bearer rejected; mint a signed synthetic token (AUTH_MODE=signed-synthetic)',
    );
  }
  return verifySyntheticToken(token);
}

function base64urlJson(value: unknown): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

function base64urlToBuf(s: string): Buffer {
  return Buffer.from(s, 'base64url');
}

function hmacSha256Base64url(input: string, secret: string): string {
  return createHmac('sha256', secret).update(input, 'utf8').digest('base64url');
}

function safeEqualB64url(a: string, b: string): boolean {
  try {
    const ba = Buffer.from(a, 'base64url');
    const bb = Buffer.from(b, 'base64url');
    if (ba.length !== bb.length) return false;
    return timingSafeEqual(ba, bb);
  } catch {
    return false;
  }
}
