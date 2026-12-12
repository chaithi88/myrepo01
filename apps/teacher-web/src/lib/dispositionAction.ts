/**
 * TASK-P2-131t — one classroom disposition attempt, framework-free so it is unit-testable.
 *
 * - Success only from the server row (`dispositionOutcomeFromResponse`); never optimistic.
 * - Every refusal maps the server code to copy (`dispositionErrorMessage`), never shows the
 *   server's free-text message, and asks the caller to refresh.
 * - Pending always clears (finally), and a request that does not answer within `timeoutMs`
 *   is aborted and reported as "outcome unknown" — the UI never hangs.
 */
import { ApiClientError, dismissOtherMethod, markDismissalAbsent, type ActorAuth } from './api';
import {
  dispositionErrorMessage,
  dispositionOutcomeFromResponse,
  type DispositionKind,
  type DispositionReasonCode,
  type DispositionOutcome,
} from './classroomDisposition';
import type { DismissalDto } from './types';

export const DISPOSITION_TIMEOUT_MS = 15000;

export type DispositionAttemptResult =
  | { kind: 'recorded'; outcome: Extract<DispositionOutcome, { kind: 'recorded' }> }
  | { kind: 'refused'; message: string; code: string; status: number; stale: boolean }
  | { kind: 'unconfirmed'; message: string };

export async function attemptDisposition(args: {
  auth: ActorAuth;
  dismissal: DismissalDto;
  kind: DispositionKind;
  idempotencyKey: string;
  setPending: (pending: boolean) => void;
  timeoutMs?: number;
  /** Optional closed reason (P2-131a4b Q-A12); omitted from the request when not chosen. */
  reasonCode?: DispositionReasonCode | null;
}): Promise<DispositionAttemptResult> {
  const { auth, dismissal, kind, idempotencyKey } = args;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), args.timeoutMs ?? DISPOSITION_TIMEOUT_MS);
  args.setPending(true);
  try {
    const row =
      kind === 'absent'
        ? await markDismissalAbsent(auth, dismissal, idempotencyKey, controller.signal, args.reasonCode)
        : await dismissOtherMethod(auth, dismissal, kind, idempotencyKey, controller.signal, args.reasonCode);
    const outcome = dispositionOutcomeFromResponse(kind, dismissal.dismissalId, row);
    if (outcome.kind === 'recorded') return { kind: 'recorded', outcome };
    return { kind: 'unconfirmed', message: outcome.message };
  } catch (e) {
    const err =
      e instanceof ApiClientError
        ? e
        : new ApiClientError(0, { code: 'NETWORK_ERROR', message: 'Request failed' });
    return {
      kind: 'refused',
      message: dispositionErrorMessage(err),
      code: err.code,
      status: err.status,
      stale: err.code === 'VERSION_CONFLICT' || err.code === 'STALE_VERSION',
    };
  } finally {
    clearTimeout(timer);
    args.setPending(false);
  }
}
