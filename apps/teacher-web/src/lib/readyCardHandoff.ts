/**
 * TASK-P2-093b: ready-card handoff on /pickup.
 *
 * - Standard mode: the long-standing single confirm (authorize, then physical in the same
 *   action). This is moved here verbatim from pickup/page.tsx `commitHandoff`; behaviour is
 *   unchanged by user decision and pinned by test/ready-card-split.test.ts.
 * - Enhanced Security mode: two separate user actions on one guided screen
 *   (specs/05 :24, ADR-008):
 *     1. "Authorize release"         → POST /v1/dismissals/{id}/handoff only
 *     2. "Confirm physical handoff"  → POST /v1/dismissals/{id}/confirm-physical-handoff only
 *   Step 2 is enabled only from server state (release_authorized + releaseCommitId), never
 *   from local state, so it also recovers after a reload. Neither step ever calls the other.
 */
import { formatGuardianPickupRefusal, NOTHING_RECORDED, VISIT_NOT_ACTIVE_COPY } from './guardianPickup';
import { handoffBlockedByActiveHold } from './pickupHoldVisibility';
import type { DismissalDto, OperatingMode } from './types';

export interface PendingRecord {
  requestId: string;
  route: string;
  dismissalId: string;
  startedAt: string;
  status: 'pending';
}

/**
 * P2-131a6 / NF-33: error text for a failed STANDARD single-confirm (authorize / physical).
 * A terminal visit (409 INVALID_TRANSITION) gets the fixed "not verified / nothing recorded"
 * copy; every other refusal keeps the earlier `CODE: message` text. Never a success state.
 */
export function standardHandoffErrorMessage(e: unknown): string {
  const err = e as { status?: unknown; code?: unknown; message?: unknown } | null;
  if (err && typeof err.code === 'string') {
    if (err.status === 409 && err.code === 'INVALID_TRANSITION') {
      return `${VISIT_NOT_ACTIVE_COPY} ${NOTHING_RECORDED}`;
    }
    return `${err.code}: ${String(err.message ?? '')}`;
  }
  return e instanceof Error ? e.message : 'Handoff failed';
}

/** Injected so the page uses the real API and tests use fakes. */
export interface HandoffDeps {
  authorize: (
    dismissalId: string,
    body: { expectedVersion: number; visitId: string },
    key: string,
  ) => Promise<DismissalDto>;
  confirmPhysical: (
    dismissalId: string,
    body: { expectedVersion: number; releaseCommitId: string },
    key: string,
  ) => Promise<DismissalDto>;
  newKey: (prefix: string) => string;
  savePending: (m: PendingRecord) => void;
  markResolved: (key: string, status: 'resolved' | 'failed') => void;
  isNetworkError: (e: unknown) => boolean;
  now?: () => string;
}

export type ReadyCardFlow = 'standard-single-confirm' | 'enhanced-two-step';

export function readyCardFlow(mode: OperatingMode | null | undefined): ReadyCardFlow {
  return mode === 'ENHANCED_SECURITY' ? 'enhanced-two-step' : 'standard-single-confirm';
}

const nowIso = (deps: HandoffDeps) => (deps.now ? deps.now() : new Date().toISOString());

/**
 * STANDARD (unchanged): one confirm runs authorize (if ready_for_pickup) and then physical
 * (if release_authorized with a releaseCommitId). Throws exactly as the page did before.
 */
export async function runStandardReadyCardHandoff(
  deps: HandoffDeps,
  dismissal: DismissalDto,
  visitId: string,
): Promise<DismissalDto> {
  let current = dismissal;

  if (current.state === 'ready_for_pickup') {
    const keyAuth = deps.newKey('handoff-auth');
    deps.savePending({
      requestId: keyAuth,
      route: 'handoff',
      dismissalId: current.dismissalId,
      startedAt: nowIso(deps),
      status: 'pending',
    });
    try {
      current = await deps.authorize(
        current.dismissalId,
        { expectedVersion: current.version, visitId },
        keyAuth,
      );
      deps.markResolved(keyAuth, 'resolved');
    } catch (e) {
      deps.markResolved(keyAuth, 'failed');
      if (deps.isNetworkError(e)) {
        throw new Error(`Unknown outcome — recover with Idempotency-Key ${keyAuth}`);
      }
      throw e;
    }
  }

  if (current.state === 'release_authorized' && current.releaseCommitId) {
    const keyPhys = deps.newKey('handoff-phys');
    deps.savePending({
      requestId: keyPhys,
      route: 'confirm-physical-handoff',
      dismissalId: current.dismissalId,
      startedAt: nowIso(deps),
      status: 'pending',
    });
    try {
      current = await deps.confirmPhysical(
        current.dismissalId,
        {
          expectedVersion: current.version,
          releaseCommitId: current.releaseCommitId,
        },
        keyPhys,
      );
      deps.markResolved(keyPhys, 'resolved');
    } catch (e) {
      deps.markResolved(keyPhys, 'failed');
      if (deps.isNetworkError(e)) {
        throw new Error(`Unknown outcome — recover with Idempotency-Key ${keyPhys}`);
      }
      throw e;
    }
  }
  return current;
}

// ---------------------------------------------------------------- Enhanced two-step

export type EnhancedReadyCardStep = 'authorize' | 'physical' | 'done' | 'unavailable';

/** Next step derived from SERVER dismissal state only (survives reload). */
export function enhancedReadyCardStep(d: DismissalDto | null | undefined): EnhancedReadyCardStep {
  if (!d) return 'unavailable';
  if (d.state === 'handed_over') return 'done';
  if (d.state === 'release_authorized' && d.releaseCommitId) return 'physical';
  if (d.state === 'ready_for_pickup') return 'authorize';
  return 'unavailable';
}

export const ENHANCED_STEP_HELD = 'Held — an active hold blocks release. Nothing can be recorded.';
export const ENHANCED_STEP_STALE =
  'Live board is stale or disconnected — refresh before authorizing or confirming. Nothing was sent.';

export function enhancedStepBlock(opts: {
  dismissal: DismissalDto | null | undefined;
  online: boolean;
  dataStale: boolean;
}): string | null {
  if (opts.dismissal && handoffBlockedByActiveHold(opts.dismissal)) return ENHANCED_STEP_HELD;
  if (!opts.online || opts.dataStale) return ENHANCED_STEP_STALE;
  return null;
}

export interface EnhancedButtons {
  authorizeEnabled: boolean;
  physicalEnabled: boolean;
  step: EnhancedReadyCardStep;
  blocked: string | null;
}

export function enhancedReadyCardButtons(opts: {
  dismissal: DismissalDto | null | undefined;
  online: boolean;
  dataStale: boolean;
  busy: boolean;
}): EnhancedButtons {
  const step = enhancedReadyCardStep(opts.dismissal);
  const blocked = enhancedStepBlock(opts);
  const can = !blocked && !opts.busy && Boolean(opts.dismissal?.visitId);
  return {
    step,
    blocked,
    authorizeEnabled: can && step === 'authorize',
    physicalEnabled: can && step === 'physical',
  };
}

export type StepOutcome =
  | { ok: true; dismissal: DismissalDto; message: string }
  | { ok: false; message: string; key: string | null; unknownOutcome: boolean };

function refusal(deps: HandoffDeps, e: unknown, key: string): StepOutcome {
  const err = e as { status?: unknown; code?: unknown };
  const network = deps.isNetworkError(e);
  const status = network ? 0 : typeof err?.status === 'number' ? err.status : 0;
  const code = network ? 'NETWORK_ERROR' : typeof err?.code === 'string' ? err.code : 'UNKNOWN';
  return {
    ok: false,
    message: formatGuardianPickupRefusal(status, code),
    key: status === 0 || status >= 500 ? key : null,
    unknownOutcome: status === 0 || status >= 500,
  };
}

export const ENHANCED_AUTHORIZED_NOTICE =
  'Release authorized (electronic). The student is NOT collected: confirm physical handoff as a separate step.';
export const ENHANCED_PHYSICAL_NOTICE = 'Physical handoff confirmed.';

/** Enhanced step 1: authorize ONLY. Never calls confirmPhysical. */
export async function runEnhancedAuthorize(
  deps: HandoffDeps,
  dismissal: DismissalDto,
  reuseKey?: string | null,
): Promise<StepOutcome> {
  if (enhancedReadyCardStep(dismissal) !== 'authorize' || !dismissal.visitId) {
    return { ok: false, message: 'Not ready to authorize — refresh. Nothing was sent.', key: null, unknownOutcome: false };
  }
  const key = reuseKey ?? deps.newKey('handoff-auth');
  deps.savePending({ requestId: key, route: 'handoff', dismissalId: dismissal.dismissalId, startedAt: nowIso(deps), status: 'pending' });
  try {
    const res = await deps.authorize(
      dismissal.dismissalId,
      { expectedVersion: dismissal.version, visitId: dismissal.visitId },
      key,
    );
    deps.markResolved(key, 'resolved');
    return { ok: true, dismissal: res, message: ENHANCED_AUTHORIZED_NOTICE };
  } catch (e) {
    deps.markResolved(key, 'failed');
    return refusal(deps, e, key);
  }
}

/** Enhanced step 2: physical ONLY, from server-confirmed release_authorized. Never authorizes. */
export async function runEnhancedPhysical(
  deps: HandoffDeps,
  dismissal: DismissalDto,
  reuseKey?: string | null,
): Promise<StepOutcome> {
  if (enhancedReadyCardStep(dismissal) !== 'physical' || !dismissal.releaseCommitId) {
    return {
      ok: false,
      message: 'Physical handoff needs a server-confirmed authorized release — authorize first. Nothing was sent.',
      key: null,
      unknownOutcome: false,
    };
  }
  const key = reuseKey ?? deps.newKey('handoff-phys');
  deps.savePending({ requestId: key, route: 'confirm-physical-handoff', dismissalId: dismissal.dismissalId, startedAt: nowIso(deps), status: 'pending' });
  try {
    const res = await deps.confirmPhysical(
      dismissal.dismissalId,
      { expectedVersion: dismissal.version, releaseCommitId: dismissal.releaseCommitId },
      key,
    );
    deps.markResolved(key, 'resolved');
    return { ok: true, dismissal: res, message: ENHANCED_PHYSICAL_NOTICE };
  } catch (e) {
    deps.markResolved(key, 'failed');
    return refusal(deps, e, key);
  }
}
