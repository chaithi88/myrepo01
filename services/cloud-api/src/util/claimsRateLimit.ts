/**
 * TASK-P2-012 / SEC-014 — In-process rate limiter for public claim routes.
 *
 * Keys (both enforced; either may trip → 429 RATE_LIMITED):
 * - claim:{sha256(claimToken)} — per opaque claim token hash (not plaintext)
 * - ip:{clientIp} — Fastify request.ip (127.0.0.1 under inject; real peer / trustProxy in deploy)
 *
 * Env (all optional):
 * - CLAIMS_RATE_LIMIT_WINDOW_MS (default 60000)
 * - CLAIMS_RATE_LIMIT_MAX_PER_CLAIM (default 30)
 * - CLAIMS_RATE_LIMIT_MAX_PER_IP (default 90)
 * - CLAIMS_RATE_LIMIT_DISABLED=1 — bypass (local debug only; not for networked pilot)
 */
import { sha256 } from './hash.js';

export type ClaimsRateLimitDecision =
  | { ok: true }
  | { ok: false; retryAfterSec: number; limitedBy: 'claim' | 'ip' };

function envInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

export function readClaimsRateLimitConfig() {
  return {
    windowMs: envInt('CLAIMS_RATE_LIMIT_WINDOW_MS', 60_000),
    maxPerClaim: envInt('CLAIMS_RATE_LIMIT_MAX_PER_CLAIM', 30),
    maxPerIp: envInt('CLAIMS_RATE_LIMIT_MAX_PER_IP', 90),
    disabled: process.env.CLAIMS_RATE_LIMIT_DISABLED === '1',
  };
}

export class ClaimsRateLimiter {
  private readonly claimHits = new Map<string, number[]>();
  private readonly ipHits = new Map<string, number[]>();
  private nowFn: () => number = () => Date.now();

  /** Test hook: fake clock (ms since epoch). */
  setNow(fn: () => number): void {
    this.nowFn = fn;
  }

  resetClock(): void {
    this.nowFn = () => Date.now();
  }

  /** Clear all buckets (tests). */
  reset(): void {
    this.claimHits.clear();
    this.ipHits.clear();
  }

  private prune(timestamps: number[], windowStart: number): number[] {
    return timestamps.filter((t) => t > windowStart);
  }

  private hitBucket(
    map: Map<string, number[]>,
    key: string,
    max: number,
    windowMs: number,
    now: number,
  ): { ok: true } | { ok: false; retryAfterSec: number } {
    const windowStart = now - windowMs;
    const pruned = this.prune(map.get(key) ?? [], windowStart);
    if (pruned.length >= max) {
      const oldest = pruned[0]!;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
      map.set(key, pruned);
      return { ok: false, retryAfterSec };
    }
    pruned.push(now);
    map.set(key, pruned);
    return { ok: true };
  }

  /**
   * Record one attempt against claim-hash and IP buckets.
   * Call before handler work so probes still consume budget.
   */
  check(claimToken: string, clientIp: string): ClaimsRateLimitDecision {
    const cfg = readClaimsRateLimitConfig();
    if (cfg.disabled) return { ok: true };

    const now = this.nowFn();
    const claimKey = sha256(claimToken.trim() || '__empty__');
    const ipKey = (clientIp || 'unknown').trim() || 'unknown';

    const claim = this.hitBucket(
      this.claimHits,
      claimKey,
      cfg.maxPerClaim,
      cfg.windowMs,
      now,
    );
    if (!claim.ok) {
      return { ok: false, retryAfterSec: claim.retryAfterSec, limitedBy: 'claim' };
    }

    const ip = this.hitBucket(this.ipHits, ipKey, cfg.maxPerIp, cfg.windowMs, now);
    if (!ip.ok) {
      // Roll back claim hit so a pure IP limit does not also burn claim budget unevenly
      // — actually we already recorded claim; leave it (simpler, slightly stricter).
      return { ok: false, retryAfterSec: ip.retryAfterSec, limitedBy: 'ip' };
    }

    return { ok: true };
  }
}

/** Process-wide limiter shared by public claim routes. */
export const claimsRateLimiter = new ClaimsRateLimiter();
