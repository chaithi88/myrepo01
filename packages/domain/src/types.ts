/** Shared domain types — synthetic-friendly identifiers only. */

export type OperatingMode = 'STANDARD' | 'ENHANCED_SECURITY';

export type VehicleVisitState =
  | 'detected'
  | 'needs_resolution'
  | 'queued'
  | 'assigned_to_batch'
  | 'loading'
  | 'pickup_resolved'
  | 'exited'
  | 'cancelled';

export type StudentDismissalState =
  | 'expected'
  | 'staging_requested'
  | 'staging_acknowledged'
  | 'ready_for_pickup'
  | 'release_authorized'
  | 'handed_over'
  | 'absent'
  | 'held'
  | 'dismissed_other_method';

export type BatchState =
  | 'forming'
  | 'locked'
  | 'staging'
  | 'loading'
  | 'release_ready'
  | 'exit_authorized'
  | 'clearing'
  | 'closed'
  | 'held';

export type AuthorizationState =
  | 'proposed'
  | 'pending_guardian_approval'
  | 'pending_school_approval'
  | 'active'
  | 'revoked'
  | 'expired'
  | 'consumed';

export type SignalCommandState =
  | 'proposed'
  | 'dispatched'
  | 'acknowledged'
  | 'observed'
  | 'failed'
  | 'expired';

export interface TransitionContext {
  tenantId: string;
  schoolId: string;
  sessionId: string;
  actorId: string;
  expectedVersion: number;
  currentVersion: number;
  idempotencyKey: string;
  mode: OperatingMode;
  /** Enhanced: driver verification recorded for this visit */
  driverVerified?: boolean;
  /** Enhanced: per-student authorization currently valid */
  authorizationValid?: boolean;
  /** Student associated with active visit */
  associatedWithVisit?: boolean;
  /** Unresolved release hold */
  hasReleaseHold?: boolean;
  /** All visits in batch have resolved dispositions */
  allVisitDispositionsResolved?: boolean;
  /** Physical exit confirmed (not timeout alone) */
  physicalExitConfirmed?: boolean;
  /** P2-131a3 discard: every member visit is cancelled (or the batch has no members) */
  allMemberVisitsCancelled?: boolean;
  /** P2-131a4b revert: other_method on a dismissed_other_method row (bus|walker). */
  otherMethod?: string | null;
  /** Controller epoch fencing */
  controllerEpoch?: number;
  activeControllerEpoch?: number;
  commandExpired?: boolean;
}

export type TransitionResult<S extends string> =
  | { ok: true; from: S; to: S; version: number }
  | {
      ok: false;
      from: S;
      code: string;
      message: string;
    };
