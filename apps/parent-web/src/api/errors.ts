import type { ApiErrorBody } from './types';

/**
 * SEC-015: never put Bearer tokens, QR secrets, or raw Authorization headers in messages.
 */
export function sanitizeErrorMessage(raw: string): string {
  return raw
    .replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, 'Bearer [redacted]')
    .replace(/Authorization:\s*\S+/gi, 'Authorization: [redacted]')
    .replace(/idempotency-key[=:]\s*\S+/gi, 'idempotency-key=[redacted]');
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
      this.code === 'UNAUTHENTICATED'
    );
  }

  get isOffline(): boolean {
    return this.status === 0 || this.code === 'OFFLINE';
  }

  get isNotModified(): boolean {
    return this.status === 304;
  }
}
