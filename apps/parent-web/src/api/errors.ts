import type { ApiErrorBody } from './types.js';

export class GuardianApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId?: string;
  readonly retryable: boolean;

  constructor(status: number, body: ApiErrorBody, fallback: string) {
    super(body.message ?? fallback);
    this.name = 'GuardianApiError';
    this.status = status;
    this.code = body.code ?? 'UNKNOWN';
    this.requestId = body.requestId;
    this.retryable = status >= 500 || status === 408 || status === 429 || status === 0;
  }

  get isDenied(): boolean {
    return this.status === 401 || this.status === 403 || this.code.includes('DENIED');
  }

  get isOffline(): boolean {
    return this.status === 0 || this.code === 'OFFLINE';
  }

  get isNotModified(): boolean {
    return this.status === 304;
  }
}
