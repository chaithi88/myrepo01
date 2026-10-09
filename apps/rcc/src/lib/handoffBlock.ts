/**
 * TASK-P2-048c: 409 VISIT_DISASSOCIATED on POST /v1/dismissals/{id}/handoff (P2-048a/b).
 * Shown as a visit-observation disassociation, distinct from exception resolution. There is
 * no re-link workflow (P2-048b: no route ends a disassociation), so the RCC offers no re-link
 * action and the visit stays blocked for handoff.
 */
import type { VisitDto } from '../api/types.js';
import { CloudApiError } from '../api/client.js';
import { HANDOFF_VISIT_DISASSOCIATED_COPY, explainHandoffDisassociated } from './serverCodes.js';

export { HANDOFF_VISIT_DISASSOCIATED_COPY, explainHandoffDisassociated };

/** Raised by the RCC handoff path after the server answered 409 VISIT_DISASSOCIATED. */
export class HandoffVisitDisassociatedError extends Error {
  readonly code = 'VISIT_DISASSOCIATED';
  constructor(
    readonly dismissalId: string,
    readonly visitId: string,
    readonly serverMessage: string,
  ) {
    super(explainHandoffDisassociated(serverMessage));
    this.name = 'HandoffVisitDisassociatedError';
  }
}

export function isHandoffDisassociated(err: unknown): err is CloudApiError {
  return err instanceof CloudApiError && err.status === 409 && err.code === 'VISIT_DISASSOCIATED';
}

/**
 * Text to show beside a dismissal whose visit is known blocked: from the server visit read
 * (`disassociated: true`) or from a 409 VISIT_DISASSOCIATED the handoff call just returned.
 */
export function handoffBlockText(
  visit: Pick<VisitDto, 'disassociated'> | undefined,
  refusal: string | undefined,
): string | null {
  if (refusal) return refusal;
  if (visit?.disassociated) {
    return `VISIT_DISASSOCIATED (from the server visit read): ${HANDOFF_VISIT_DISASSOCIATED_COPY}`;
  }
  return null;
}

/**
 * The RCC's only handoff call (POST /v1/dismissals/{id}/handoff), used by
 * useLiveWorkspace.advanceDismissalToHandover. A 409 VISIT_DISASSOCIATED becomes a
 * HandoffVisitDisassociatedError; nothing is retried and no re-link is attempted.
 */
export async function handoffOrBlock(
  client: Pick<import('../api/client.js').CloudApiClient, 'handoff'>,
  dismissal: { dismissalId: string; version: number },
  visitId: string,
  verificationId?: string,
): Promise<import('../api/types.js').DismissalDto> {
  try {
    return await client.handoff(dismissal.dismissalId, {
      expectedVersion: dismissal.version,
      visitId,
      ...(verificationId ? { verificationId } : {}),
    });
  } catch (err) {
    if (isHandoffDisassociated(err)) {
      throw new HandoffVisitDisassociatedError(dismissal.dismissalId, visitId, err.message);
    }
    throw err;
  }
}
