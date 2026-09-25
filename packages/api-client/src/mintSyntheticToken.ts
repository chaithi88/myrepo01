/**
 * Mint signed synthetic Bearer tokens for local demos (TASK-P2-019 / P2-018 / SEC-003).
 *
 * LOCAL DEMO ONLY — not production IdP/OIDC (ADR-006 remains proposed).
 * Algorithm and defaults MUST match @rideguard/cloud-api auth/syntheticToken
 * so browser clients work against AUTH_MODE=signed-synthetic without legacy mode.
 *
 * Prefer CLI when convenient:
 *   npm run mint-token -w @rideguard/cloud-api -- --sub <app_user_id>
 *
 * This helper exists so Next.js client demos can mint per actor without
 * AUTH_MODE=legacy-user-id. Uses the documented insecure local HMAC secret
 * when SYNTHETIC_AUTH_HMAC_SECRET is unset.
 */

/** Documented insecure default — local synthetic demos only. Never use networked/pilot. */
export const INSECURE_DEFAULT_SYNTHETIC_HMAC_SECRET =
  'rideguard-local-insecure-synthetic-hmac-do-not-use-networked';

export const DEFAULT_SYNTHETIC_AUD = 'rideguard-local';
export const DEFAULT_SYNTHETIC_TTL_SEC = 86_400;

export type SyntheticTokenClaims = {
  sub: string;
  aud: string;
  exp: number;
  iat: number;
  syn: true;
};

export type MintSyntheticTokenOpts = {
  aud?: string;
  ttlSec?: number;
  secret?: string;
  nowSec?: number;
};

function readEnv(name: string): string | undefined {
  try {
    // eslint-disable-next-line no-undef
    const env = typeof process !== 'undefined' ? process.env : undefined;
    const v = env?.[name]?.trim();
    return v || undefined;
  } catch {
    return undefined;
  }
}

export function getSyntheticHmacSecret(): string {
  return readEnv('SYNTHETIC_AUTH_HMAC_SECRET') ?? INSECURE_DEFAULT_SYNTHETIC_HMAC_SECRET;
}

export function getSyntheticAudience(): string {
  return readEnv('SYNTHETIC_AUTH_AUD') ?? DEFAULT_SYNTHETIC_AUD;
}

export function getSyntheticTtlSec(): number {
  const n = Number(readEnv('SYNTHETIC_AUTH_TTL_SEC') ?? DEFAULT_SYNTHETIC_TTL_SEC);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_SYNTHETIC_TTL_SEC;
  return Math.floor(n);
}

/**
 * Resolve Bearer for a demo actor.
 * Prefer explicit token (CLI-minted / env), else mint locally with the shared secret.
 */
export function resolveLocalSyntheticBearer(
  actorId: string,
  opts?: MintSyntheticTokenOpts & { bearerToken?: string | null },
): string {
  const explicit =
    opts?.bearerToken?.trim() ||
    readEnv('NEXT_PUBLIC_SYNTHETIC_BEARER') ||
    readEnv('SYNTHETIC_BEARER');
  if (explicit) return explicit;
  return mintSyntheticToken(actorId, opts);
}

/**
 * Compact HS256 JWT — same shape as cloud-api mintSyntheticToken.
 * Sync so client API headers stay sync. Pure JS HMAC so Next client bundles work.
 */
export function mintSyntheticToken(subjectUserId: string, opts?: MintSyntheticTokenOpts): string {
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
  const header = base64urlUtf8(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64urlUtf8(JSON.stringify(claims));
  const signingInput = `${header}.${payload}`;
  const sig = hmacSha256Base64url(signingInput, opts?.secret ?? getSyntheticHmacSecret());
  return `${signingInput}.${sig}`;
}

function base64urlUtf8(s: string): string {
  return base64urlBytes(utf8Encode(s));
}

function base64urlBytes(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
  const b64 =
    typeof btoa === 'function'
      ? btoa(bin)
      : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function utf8Encode(s: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(s);
  return Uint8Array.from(Buffer.from(s, 'utf8'));
}

/** HMAC-SHA256 → base64url (compatible with Node createHmac(...).digest('base64url')). */
function hmacSha256Base64url(input: string, secret: string): string {
  const key = utf8Encode(secret);
  const data = utf8Encode(input);
  const block = 64;
  const keyBlock = new Uint8Array(block);
  if (key.length > block) {
    keyBlock.set(sha256(key));
  } else {
    keyBlock.set(key);
  }
  const oPad = new Uint8Array(block);
  const iPad = new Uint8Array(block);
  for (let i = 0; i < block; i++) {
    oPad[i] = keyBlock[i]! ^ 0x5c;
    iPad[i] = keyBlock[i]! ^ 0x36;
  }
  const inner = new Uint8Array(block + data.length);
  inner.set(iPad);
  inner.set(data, block);
  const innerHash = sha256(inner);
  const outer = new Uint8Array(block + innerHash.length);
  outer.set(oPad);
  outer.set(innerHash, block);
  return base64urlBytes(sha256(outer));
}

/* Minimal SHA-256 (public domain style) — local demo mint only. */
function sha256(message: Uint8Array): Uint8Array {
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const bitLen = message.length * 8;
  const withPad = new Uint8Array(((message.length + 9 + 63) & ~63));
  withPad.set(message);
  withPad[message.length] = 0x80;
  const view = new DataView(withPad.buffer);
  // 64-bit big-endian bit length at end
  view.setUint32(withPad.length - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(withPad.length - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let i = 0; i < withPad.length; i += 64) {
    for (let j = 0; j < 16; j++) w[j] = view.getUint32(i + j * 4, false);
    for (let j = 16; j < 64; j++) {
      const v1 = w[j - 15]!;
      const v2 = w[j - 2]!;
      const s0 = rotr(v1, 7) ^ rotr(v1, 18) ^ (v1 >>> 3);
      const s1 = rotr(v2, 17) ^ rotr(v2, 19) ^ (v2 >>> 10);
      w[j] = (w[j - 16]! + s0 + w[j - 7]! + s1) >>> 0;
    }
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;
    for (let j = 0; j < 64; j++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[j]! + w[j]!) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0, false);
  outView.setUint32(4, h1, false);
  outView.setUint32(8, h2, false);
  outView.setUint32(12, h3, false);
  outView.setUint32(16, h4, false);
  outView.setUint32(20, h5, false);
  outView.setUint32(24, h6, false);
  outView.setUint32(28, h7, false);
  return out;
}
