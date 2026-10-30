/**
 * TASK-P2-108d (QA-owned): one redaction rule set for everything the harness writes into evidence.
 * Token-bearing URLs and fields are replaced with "<redacted>":
 *   /v1/claims/<token>[/...]          -> /v1/claims/<redacted>[/...]
 *   delegate pass path /d/<token>     -> /d/<redacted>
 *   "acceptToken"|"claimToken"|"opaqueToken"|"token": "<value>" (JSON or key=value / key: value) -> <redacted>
 *   raw product token shapes claim_*, inv_*, pres_* (>=12 chars after the prefix) -> claim_<redacted> etc.
 *   Bearer <jwt> -> Bearer <redacted>
 * Already-redacted values ("<redacted>", "…(redacted)") are left alone.
 */
import fs from 'node:fs';
import path from 'node:path';

const R = '<redacted>';
export function redactText(s: string): string {
  return s
    .replace(/(\/v1\/claims\/)(?!<redacted>)[^/?#\s"'`<>\\]+/g, `$1${R}`)
    .replace(/(\/d\/)(?!<redacted>)((?:claim_|synth-claim-)[^/?#\s"'`<>\\]*|[A-Za-z0-9_%-]{20,})/g, `$1${R}`)
    .replace(/("?(?:acceptToken|claimToken|opaqueToken|demoClaimToken)"?\s*[:=]\s*"?)(?!<redacted>)([^"\s,}&]{4,})/g, `$1${R}`)
    .replace(/\b(claim|inv|pres)_(?!<redacted>)[A-Za-z0-9_-]{12,}/g, `$1_${R}`)
    .replace(/(Bearer\s+)(?!<redacted>)[A-Za-z0-9._~+/-]{12,}=*/g, `$1${R}`);
}
const KEY = /^(acceptToken|claimToken|opaqueToken|demoClaimToken|token)$/i;
const SOFT = /token|opaque|claimLink|claimUrl|passPath/i;
const NOT_SECRET = /(At|Expires|Count|Type|Kind|State|Status)$/;
/** Redacts token-bearing keys fully and every string value with redactText. */
export function redactValue(v: unknown, key = ''): unknown {
  if (typeof v === 'string') return (KEY.test(key) || (SOFT.test(key) && !NOT_SECRET.test(key) && v.length > 12)) ? R : redactText(v);
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map((x) => redactValue(x));
  const o: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) o[k] = redactValue(x, k);
  return o;
}
const TEXTY = /\.(txt|jsonl|json|md|html|csv)$/i;
/** Rewrites text files in place (a file or a directory tree). Returns the number of files changed. */
export function redactPathInPlace(p: string): number {
  if (!fs.existsSync(p)) return 0;
  const st = fs.statSync(p);
  if (st.isDirectory()) return fs.readdirSync(p).reduce((n, f) => n + redactPathInPlace(path.join(p, f)), 0);
  if (!TEXTY.test(p) || st.size > 64 * 1024 * 1024) return 0;
  const a = fs.readFileSync(p, 'utf8'); const b = redactText(a);
  if (a !== b) { fs.writeFileSync(p, b); return 1; }
  return 0;
}
