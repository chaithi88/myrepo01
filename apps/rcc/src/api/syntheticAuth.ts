/**
 * LOCAL DEMO ONLY — browser/isomorphic HS256 mint aligned with P2-018 / SEC-003.
 *
 * Matches cloud-api `mintSyntheticToken` claims: sub, aud, exp, iat, syn:true.
 * Uses Web Crypto SubtleCrypto (HMAC-SHA256). Not production IdP/OIDC (ADR-006).
 * Never place tokens in query strings; send Authorization: Bearer only.
 *
 * Default secret/aud mirror API insecure local defaults unless Vite env overrides.
 */
export const INSECURE_DEFAULT_SYNTHETIC_HMAC_SECRET =
  'rideguard-local-insecure-synthetic-hmac-do-not-use-networked';

export const DEFAULT_SYNTHETIC_AUD = 'rideguard-local';
export const DEFAULT_SYNTHETIC_TTL_SEC = 86_400;

export type MintSyntheticTokenOpts = {
  aud?: string;
  ttlSec?: number;
  secret?: string;
  nowSec?: number;
};

const JWT_HEADER_B64 = base64urlUtf8(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));

/**
 * Mint a compact HS256 synthetic JWT for local demos (LOCAL DEMO ONLY).
 * Algorithm and claim shape match `@rideguard/cloud-api/auth/syntheticToken`.
 */
export async function mintSyntheticTokenWeb(
  subjectUserId: string,
  opts?: MintSyntheticTokenOpts,
): Promise<string> {
  const sub = String(subjectUserId ?? '').trim();
  if (!sub) throw new Error('mintSyntheticTokenWeb: sub (app_user id) required');

  const nowSec = opts?.nowSec ?? Math.floor(Date.now() / 1000);
  const ttl = opts?.ttlSec ?? DEFAULT_SYNTHETIC_TTL_SEC;
  const aud = (opts?.aud ?? DEFAULT_SYNTHETIC_AUD).trim() || DEFAULT_SYNTHETIC_AUD;
  const secret = opts?.secret ?? INSECURE_DEFAULT_SYNTHETIC_HMAC_SECRET;

  const claims = {
    sub,
    aud,
    iat: nowSec,
    exp: nowSec + ttl,
    syn: true as const,
  };
  const payload = base64urlUtf8(JSON.stringify(claims));
  const signingInput = `${JWT_HEADER_B64}.${payload}`;
  const sig = await hmacSha256Base64url(signingInput, secret);
  return `${signingInput}.${sig}`;
}

/** True when value looks like a compact JWT (three base64url segments). */
export function looksLikeJwt(token: string): boolean {
  const parts = token.trim().split('.');
  return parts.length === 3 && parts.every((p) => p.length > 0);
}

/**
 * Resolve Bearer credential for RCC local demos.
 * Prefer VITE_SYNTHETIC_TOKEN (pre-minted); otherwise mint with Web Crypto.
 */
export async function resolveSyntheticBearerToken(opts: {
  actorId: string;
  preMintedToken?: string | null;
  secret?: string;
  aud?: string;
  ttlSec?: number;
}): Promise<string> {
  const injected = opts.preMintedToken?.trim();
  if (injected) {
    if (!looksLikeJwt(injected)) {
      throw new Error(
        'VITE_SYNTHETIC_TOKEN must be a compact HS256 JWT (3 segments); raw actor id rejected',
      );
    }
    return injected;
  }
  return mintSyntheticTokenWeb(opts.actorId, {
    secret: opts.secret,
    aud: opts.aud,
    ttlSec: opts.ttlSec,
  });
}

function base64urlUtf8(s: string): string {
  const bytes = new TextEncoder().encode(s);
  return base64urlFromBytes(bytes);
}

function base64urlFromBytes(bytes: ArrayBuffer | Uint8Array): string {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = '';
  for (let i = 0; i < u8.length; i++) bin += String.fromCharCode(u8[i]!);
  const b64 = btoa(bin);
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function hmacSha256Base64url(input: string, secret: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('mintSyntheticTokenWeb: Web Crypto SubtleCrypto unavailable');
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
  return base64urlFromBytes(sig);
}
