# Domain state and end to end workflows

## Independent state machines

VehicleVisit: detected, needs_resolution, queued, assigned_to_batch, loading, pickup_resolved, exited; terminal cancelled. A visit is one arrival, not a permanent vehicle record. Returning on the same day creates a new visit.

StudentDismissal: expected, staging_requested, staging_acknowledged, ready_for_pickup, release_authorized, handed_over; alternatives absent, held, or dismissed_other_method. A held student is not a completed pickup. Returning a student to the classroom is an explicit correction with history.

Batch: forming, locked, staging, loading, release_ready, exit_authorized, clearing, closed; any active state may enter held. Clearing depends on confirmed physical exit, not a timeout alone.

Authorization: proposed, pending_guardian_approval, pending_school_approval, active, revoked, expired, consumed. Delegation and carpool authorization are separately modeled. Device health: healthy, degraded, stale, disconnected, quarantined. Signal command: proposed, dispatched, acknowledged, observed, failed, expired. A software acknowledgement and a physically observed output are distinct.

## Transition requirements

Every state-changing command checks tenant, school, session, actor permission, expected aggregate version, idempotency key, and transition guard. Disallowed transitions return a machine-readable code and an operator explanation. Never allow a UI component to bypass a guard by writing database rows directly.

A student handoff requires the student to be ready, associated with the active visit, free from unresolved release holds, eligible under the approved school policy, and confirmed by pickup staff. Enhanced additionally requires valid driver verification and valid per-student authorization, including delegation when applicable. Standard omits mandatory driver verification but still enforces student holds and association rules.

## Morning and pre-dismissal setup

1. Import or reconcile roster updates into a preview, resolve duplicates, and record the source version.
2. School admin resolves pickup methods, custody/release restrictions through authorized staff, scheduled carpools, and temporary requests.
3. Operator opens a dated session with mode, lane/batch configuration, policy version, assigned roles, and verified devices.
4. Run reader, display, time, signal feedback, LAN, and WAN checks. Test signal hardware only in an approved maintenance state.
5. Confirm remaining-student baseline and staff readiness. Start intake. Critical failed checks keep the affected function held.

## Standard pickup

1. Reader and camera observations create a candidate; deduplicate repeated reads within a configurable observation window.
2. Resolve registered vehicle/family association. Unknown or conflicting observations route to exceptions.
3. Create the visit and attach each currently eligible student, taking current pickup method, sibling relationships, and approved carpools into account.
4. Queue by observed entrance order; allow audited operator correction. Do not assume a reader measures exact physical position after vehicles overtake.
5. Lock a batch, request indoor staging, and receive teacher acknowledgements. Staff confirms the physical batch and safe loading conditions.
6. Pickup staff records each actual student handoff. Any uncollected student must be explicitly retained with a safe disposition; do not mark them collected to clear the batch.
7. When every visit has a resolved disposition and movement checks pass, authorize batch exit. Observe vehicles clearing before closing the batch and admitting conflicting movements.

## Enhanced pickup

Use the same arrival, queue, and staging flow. Add authorization evaluation and driver verification before handoff. Proposed conservative default: allow an eligible student to be prepared indoors while verification is pending, but do not permit handoff or display a misleading verified state. Schools may require verification before staging through an approved policy setting.

Driver verification records verifier, method, time, visit, person identity reference, and authorization revision. Manual visual ID checking may be a school-approved method. Do not store ID images by default or use an LPR plate match as proof of driver identity. Changed driver, vehicle, or authorization invalidates the old verification context.

## Siblings and carpools

One visit may have many students, each with an independent dismissal record and permission decision. Siblings in different classrooms stage independently. A carpool request lists each student and authorized driver, effective dates, recurring windows, and approvals. Activate only when every required guardian and school approval is complete. Revocation affects the relevant student immediately when synchronized; never revoke or grant unrelated siblings by inference.

If one student is held, the operator may explicitly split that student from the planned pickup and retain them safely. The remaining students may proceed only if their own checks pass and the school permits a partial pickup. The audit records the retained student, responsible staff, reason, and updated visit contents.

## Exceptions and end of session

Unknown tag, unreadable plate, mismatched tag/plate, duplicate active visit, changed driver, invalid QR, missing student, custody restriction, late parent, stalled vehicle, overtaking, and staff disagreement create typed exceptions. Assign owner, severity, affected entities, actions, and resolution evidence. High-impact resolutions require appropriate elevated permissions and a reason; they never erase prior events.

At close, reconcile all students to handed over, dismissed by another method, absent, or held with a named staff owner. Reconcile all visits and batch occupancy. Close only with a remaining-student report and acknowledgement of unresolved cases. Reopen through a new audited action; do not rewrite history.
