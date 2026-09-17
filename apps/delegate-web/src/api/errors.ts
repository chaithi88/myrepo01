/** SEC-015: never echo Bearer / opaque tokens in UI error text. */

const SECRETISH =
  /\b(Bearer\s+[A-Za-z0-9._\-+=\/]+|synth-qr-opaque-[^\s]+|demo-claim-[^\s]+|synth-claim-[^\s]+|[A-Fa-f0-9]{32,})\b/gi;

export function sanitizeErrorMessage(raw: string): string {
  return raw.replace(SECRETISH, '[redacted]').slice(0, 280);
}

export class DelegateApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(sanitizeErrorMessage(message));
    this.name = 'DelegateApiError';
    this.status = status;
    this.code = code;
  }
}
