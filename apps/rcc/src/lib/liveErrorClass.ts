/**
 * TASK-P2-096: how RCC Live classifies a failed request. Pure and shared with useLiveWorkspace's
 * applyError so the mapping is tested directly against real cloud-api errors.
 *
 * Order matters:
 * - OFFLINE (network failure, status 0): Live shows offline and disables high-impact actions.
 * - Business refusal (409 not-a-conflict, or 403 Enhanced handoff refusal such as
 *   AUTHORIZATION_INVALID / DRIVER_VERIFICATION_REQUIRED): that one request was refused; the
 *   screen stays usable and is not switched to "denied".
 * - Denied (401/403 role or school denial): the screen switches to "denied".
 * - Conflict (409 version conflict): Live marks the view stale and asks for a refresh; nothing is
 *   retried on stale data.
 */
import { CloudApiError } from '../api/client.js';
import { HandoffVisitDisassociatedError } from './handoffBlock.js';
import { isBusinessRefusal } from './serverCodes.js';

export type LiveErrorClass =
  | 'handoff_disassociated'
  | 'offline'
  | 'refusal'
  | 'denied'
  | 'conflict'
  | 'other'
  | 'unknown';

export function classifyLiveError(err: unknown): LiveErrorClass {
  if (err instanceof HandoffVisitDisassociatedError) return 'handoff_disassociated';
  if (err instanceof CloudApiError) {
    if (err.code === 'OFFLINE' || err.status === 0) return 'offline';
    if (isBusinessRefusal(err.status, err.code)) return 'refusal';
    if (err.isDenied) return 'denied';
    if (err.isConflict) return 'conflict';
    return 'other';
  }
  return 'unknown';
}
