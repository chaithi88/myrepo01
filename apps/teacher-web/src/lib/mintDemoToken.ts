/**
 * LOCAL DEMO ONLY — mint HS256 synthetic JWTs for teacher-web ↔ cloud-api.
 *
 * Mirrors `services/cloud-api/src/auth/syntheticToken.ts` algorithm + defaults.
 * Must match env on cloud-api:
 *   SYNTHETIC_AUTH_HMAC_SECRET (default below)
 *   SYNTHETIC_AUTH_AUD (default rideguard-local)
 *   SYNTHETIC_AUTH_TTL_SEC (default 86400)
 *
 * NOT production IdP/OIDC. Does NOT close SEC-003. Never ship with networked exposure.
 * Prefer CLI: `npm run mint-token -w @rideguard/cloud-api -- --sub <app_user_id>`
 * Prefer Node import after cloud-api build: `@rideguard/cloud-api/auth/syntheticToken`
 */
export const INSECURE_DEFAULT_SYNTHETIC_HMAC_SECRET =
  'rideguard-local-insecure-synthetic-hmac-do-not-use-networked';

export const DEFAULT_SYNTHETIC_AUD = 'rideguard-local';
export const DEFAULT_SYNTHETIC_TTL_SEC = 86_400;

export interface MintDemoTokenOpts {
  aud?: string;
  ttlSec?: number;
  /** Override secret — must match cloud-api SYNTHETIC_AUTH_HMAC_SECRET. */
  secret?: string;
  nowSec?: number;
}

function getDemoSecret(): string {
  if (typeof process !== 'undefined' && process.env?.SYNTHETIC_AUTH_HMAC_SECRET?.trim()) {
    return process.env.SYNTHETIC_AUTH_HMAC_SECRET.trim();
  }
  return INSECURE_DEFAULT_SYNTHETIC_HMAC_SECRET;
}

function getDemoAud(): string {
  if (typeof process !== 'undefined' && process.env?.SYNTHETIC_AUTH_AUD?.trim()) {
    return process.env.SYNTHETIC_AUTH_AUD.trim();
  }
  return DEFAULT_SYNTHETIC_AUD;
}

function getDemoTtlSec(): number {
  if (typeof process !== 'undefined' && process.env?.SYNTHETIC_AUTH_TTL_SEC) {
    const n = Number(process.env.SYNTHETIC_AUTH_TTL_SEC);
    if (Number.isFinite(n) && n > 0) return Math.floor(n);
  }
  return DEFAULT_SYNTHETIC_TTL_SEC;
}

function base64urlFromBytes(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
  const b64 =
    typeof btoa === 'function'
      ? btoa(bin)
      : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64urlJson(value: unknown): string {
  const json = JSON.stringify(value);
  if (typeof TextEncoder !== 'undefined') {
    return base64urlFromBytes(new TextEncoder().encode(json));
  }
  return Buffer.from(json, 'utf8').toString('base64url');
}

async function hmacSha256Base64url(input: string, secret: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    // Node fallback when subtle unavailable (older runtimes)
    const { createHmac } = await import('node:crypto');
    return createHmac('sha256', secret).update(input, 'utf8').digest('base64url');
  }
  const enc = new TextEncoder();
  const key = await subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await subtle.sign('HMAC', key, enc.encode(input));
  return base64urlFromBytes(new Uint8Array(sig));
}

/**
 * Mint a compact HS256 synthetic JWT (`sub` = app_user id).
 * LOCAL DEMO ONLY — secret defaults to the documented insecure local value.
 */
export async function mintDemoToken(
  subjectUserId: string,
  opts?: MintDemoTokenOpts,
): Promise<string> {
  const sub = String(subjectUserId ?? '').trim();
  if (!sub) throw new Error('mintDemoToken: sub (app_user id) required');
  const nowSec = opts?.nowSec ?? Math.floor(Date.now() / 1000);
  const ttl = opts?.ttlSec ?? getDemoTtlSec();
  const claims = {
    sub,
    aud: opts?.aud ?? getDemoAud(),
    iat: nowSec,
    exp: nowSec + ttl,
    syn: true as const,
  };
  const header = base64urlJson({ alg: 'HS256', typ: 'JWT' });
  const payload = base64urlJson(claims);
  const signingInput = `${header}.${payload}`;
  const sig = await hmacSha256Base64url(signingInput, opts?.secret ?? getDemoSecret());
  return `${signingInput}.${sig}`;
}
