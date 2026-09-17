export class ApiError extends Error {
  constructor(
    public statusCode: number,
    public code: string,
    message: string,
    /** Optional response headers (e.g. Retry-After for RATE_LIMITED). */
    public headers?: Record<string, string>,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function errorBody(code: string, message: string, requestId: string) {
  return { code, message, requestId };
}
