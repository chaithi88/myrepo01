/**
 * P2-059c: request reason / retain safeDisposition max length (OpenAPI maxLength: 500).
 * Count Unicode code points (not UTF-16 code units), so a single emoji counts as one.
 * Over the cap → 422 VALIDATION. Exactly 500 is accepted. P2-065: close-session acknowledgement
 * fields (reasonForRemainingOpen, nextFollowUp) use the same cap (sessionService.parseAcknowledgements).
 */
import { ApiError } from './errors.js';

export const REQUEST_TEXT_MAX_CODE_POINTS = 500;

/** Unicode code-point length (Array.from), not String.length. */
export function codePointLength(value: string): number {
  return Array.from(value).length;
}

export function assertRequestTextMaxLength(
  value: string,
  field: string,
): void {
  if (codePointLength(value) > REQUEST_TEXT_MAX_CODE_POINTS) {
    throw new ApiError(
      422,
      'VALIDATION',
      `${field} must be at most ${REQUEST_TEXT_MAX_CODE_POINTS} characters`,
    );
  }
}
