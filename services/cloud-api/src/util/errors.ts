export class ApiError extends Error {
  constructor(
    public statusCode: number,
    public code: string,
    message: string,
    /** Optional response headers (e.g. Retry-After for RATE_LIMITED). */
    public headers?: Record<string, string>,
    /** Optional structured `details` added to ErrorBody (RG-016 PRD-009.2; additive). */
    public details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function errorBody(
  code: string,
  message: string,
  requestId: string,
  details?: Record<string, unknown>,
) {
  return details === undefined ? { code, message, requestId } : { code, message, requestId, details };
}
