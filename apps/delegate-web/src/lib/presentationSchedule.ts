/** Renew slightly before TTL to avoid presenting an expired QR. */
export function renewDelayMs(expiresAt: string, now = Date.now()): number {
  const exp = new Date(expiresAt).getTime();
  if (!Number.isFinite(exp)) return 5_000;
  const skew = 5_000;
  const delay = exp - now - skew;
  return Math.max(2_000, delay);
}
