import type { ApiErrorBody } from './types';

/**
 * SEC-015: never put Bearer tokens, QR/claim secrets, invite accept tokens,
 * or raw Authorization headers in UI messages or console-facing strings.
 */
export function sanitizeErrorMessage(raw: string): string {
  return raw
    .replace(/Bearer\s+[A-Za-z0-9._\-+=\/]+/gi, 'Bearer [redacted]')
    .replace(/Authorization:\s*\S+/gi, 'Authorization: [redacted]')
    .replace(/idempotency-key[=:]\s*\S+/gi, 'idempotency-key=[redacted]')
    .replace(/\bsynth-claim-[A-Za-z0-9._\-]+/gi, '[claim-redacted]')
    .replace(/\bsynth-qr-opaque-[A-Za-z0-9._\-]+/gi, '[qr-redacted]')
    .replace(/\binv_synth_[A-Za-z0-9._\-]+/gi, '[invite-redacted]')
    .replace(/\bdemo-claim-[A-Za-z0-9._\-]+/gi, '[claim-redacted]')
    .replace(/\b[A-Fa-f0-9]{32,}\b/g, '[hex-redacted]');
}

export class GuardianApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId?: string;
  readonly retryable: boolean;

  constructor(status: number, body: ApiErrorBody, fallback: string) {
    super(sanitizeErrorMessage(body.message ?? fallback));
    this.name = 'GuardianApiError';
    this.status = status;
    this.code = body.code ?? 'UNKNOWN';
    this.requestId = body.requestId;
    this.retryable = status >= 500 || status === 408 || status === 429 || status === 0;
  }

  get isDenied(): boolean {
    return (
      this.status === 401 ||
      this.status === 403 ||
      this.code.includes('DENIED') ||
      this.code === 'UNAUTHENTICATED' ||
      this.code === 'LINK_REVIEW_REQUIRED'
    );
  }

  get isOffline(): boolean {
    return this.status === 0 || this.code === 'OFFLINE';
  }

  get isNotModified(): boolean {
    return this.status === 304;
  }
}
