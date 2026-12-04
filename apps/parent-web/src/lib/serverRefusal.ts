/**
 * TASK-P2-131p follow-up — render a SERVER refusal clearly (code + server message). Parent-web invents no rule:
 * the text comes from the server response; STUDENT_UNAVAILABLE (Backend decision 15: a child with a recorded
 * absent / bus / walker disposition is not available for car pickup that school date) gets one explanatory line.
 * Messages are already sanitized by GuardianApiError (SEC-015). Never includes staff names or reason text.
 */
import { GuardianApiError } from '../api/errors';

export const STUDENT_UNAVAILABLE_NOTE =
  'This child has a school-recorded disposition today (absent, bus or walker) and is not available for car pickup.';

export function refusalNotice(err: unknown, fallback: string): string {
  if (!(err instanceof GuardianApiError)) return fallback;
  const code = err.code;
  const message = err.message || fallback;
  if (code === 'STUDENT_UNAVAILABLE') return `${STUDENT_UNAVAILABLE_NOTE} (${code}) Server: ${message}`;
  if (!code || code === 'UNKNOWN' || code === 'OFFLINE' || message.includes(code)) return message;
  return `${message} (${code})`;
}
