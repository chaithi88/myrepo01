# API permissions and configuration blueprint

## Mutation contract examples

These examples are proposed designs, not already running endpoints. All operations require authenticated scope, validated request bodies, request IDs, and the common error conventions in specification 04. The server obtains actor and school membership from verified credentials, never from an untrusted body.

Create session through POST /v1/sessions with schoolId, schoolDate, mode, policyRevision, laneConfigurationRevision, and idempotency key. Only school admin or a delegated session operator may create it. Return sessionId, version, mode, policyRevision, and draft status. Reject an invalid calendar date or a concurrent conflicting active session. Starting the session separately requires preflight evidence and valid assigned staff.

Ingest observation through POST /v1/observations with deviceId, deviceSequence, observedAt, laneId, observationType, and typed payload. Only an enrolled device adapter scoped to that school may call it. Return durable receipt ID and duplicate status. Device enrollment and event signature/channel identity must match. An accepted observation is not an accepted visit or handoff.

Resolve candidate through POST /v1/visits/{id}/resolve with expectedVersion, selectedVehicleId or explicitly unknown outcome, evidenceRefs, and reason. RCC or exception operator supplies reviewed association evidence. Return updated visit and eligible student candidates. Association changes invalidate incompatible staging and Enhanced verification context; already completed handoffs cannot be reassigned.

Create and lock batch through POST /v1/batches and POST /v1/batches/{id}/lock. Supply laneId, visitIds, sessionId, expectedVersion, and physicalOrderConfirmed. RCC operator must own that session. Validate capacity, active membership, no duplicate visit in another locked batch, and no held conflicting movement. Return immutable locked membership and staging eligibility.

Request staging through POST /v1/batches/{id}/stage with expectedVersion and selected eligible student IDs. Require locked membership and valid session/policy. Emit student-specific staging events. Do not automatically stage an absent, already dismissed, or prohibited student. Repeated request keys return the original result without duplicate calls.

Acknowledge staging through POST /v1/dismissals/{id}/acknowledge-staging; mark ready through POST /v1/dismissals/{id}/ready. Both take expectedVersion. Only assigned classroom staff or explicitly delegated staff may act. Ready requires an active staging request and a physical-readiness acknowledgement. Neither endpoint can consume delegation or confirm pickup.

Verify driver through POST /v1/visits/{id}/driver-verifications with expectedVersion, driverPersonId, approvedMethod, evidenceReference, and authorizationRevision. Only Enhanced verifier role may act in an Enhanced session. Record immutable verification evidence and expiry. Reject unsupported methods or a driver not eligible for the intended students. Do not accept arbitrary client-provided verified=true.

Validate QR through POST /v1/qr-presentations/validate with the opaque scanned token and visitId. Require an authorized verifier, current trusted time, matching school/session window, and rate limit. Return scoped grant status and minimal allowed display fields; never return a reusable authorization secret. Validation does not consume. Return reason codes QR_EXPIRED, GRANT_REVOKED, WRONG_SCOPE, ALREADY_CONSUMED, or AUTHORITY_UNAVAILABLE as applicable.

Authorize handoff through POST /v1/dismissals/{id}/handoff with expectedVersion, visitId, verificationId if required, delegationId if applicable, and idempotency key. The operation's response must distinguish electronic release authorization from actual physical handoff. Implement the reviewed cloud reservation/commit and edge durable-record sequence. A pending outcome disables retry with a different key until recovered. Use POST /v1/dismissals/{id}/confirm-physical-handoff with releaseCommitId and expectedVersion to record actual handoff and trigger the completion notification. Only assigned pickup staff may complete either operation. Standard still checks current eligibility and student holds but does not require verificationId.

Retain a student through POST /v1/dismissals/{id}/retain with expectedVersion, reason, responsibleStaffId, and safeDisposition. Only authorized staff may remove the student from planned pickup. Return held/retained status and updated visit disposition. This action cannot mark them collected. The exception owner verifies the child remains supervised.

Authorize exit through POST /v1/batches/{id}/authorize-exit with expectedVersion and staffMovementConfirmation. RCC operator requests; edge service evaluates all interlocks and creates a short-lived controller command. Return command ID and requested state, not a claim of physical green. Observe feedback separately. Reject BATCH_UNRESOLVED, DEVICE_UNHEALTHY, OCCUPANCY_UNKNOWN, STALE_EPOCH, or INTERLOCK_FAILED.

Create delegation through POST /v1/delegations with studentId, delegate name/contact, schoolDate, start/end times, and consent acknowledgement. Guardian permissions and school policy govern allowed duration and approval. Return pending or active grant, never a full unrestricted family token. Revoke through POST /v1/delegations/{id}/revoke with expectedVersion and reason. Serialize against release commit; return confirmed revocation, already committed, or explicit pending/unknown status.

Approve carpool through POST /v1/carpools/{id}/approvals with studentId, approve/reject, effective schedule, and expectedVersion. A guardian approves only their authorized child. School administrator records a separate approval. The service activates only the complete required set and checks every student again at pickup.

Close session through POST /v1/sessions/{id}/close with expectedVersion, reconciliationReportId, and unresolvedCaseAcknowledgements. Require all remaining students to have an explicit disposition and responsible staff where held, all physical batches reconciled, and authorized session closer. Return the immutable closure report. Closing does not delete open follow-up exceptions.

## Permission matrix

District admin may manage authorized schools and district policy templates; it does not inherently grant pickup verifier privileges. School admin manages roster, staff, school policy, approved relationships, and session setup. RCC operator manages arrivals, batches, and movement requests for assigned sessions. Exception operator resolves only permitted exception types and cannot invent guardian permission. Classroom staff acknowledges staging and readiness for assigned students. Pickup staff confirms handoff for assigned sessions. Enhanced verifier adds driver/QR validation; assign explicitly, possibly to the same pickup staff member. Guardian reads linked children and requests allowed plan/delegation/carpool changes. Delegate reads only its scoped active invitation/presentation. Display account reads limited assigned display fields. Device adapter submits only its own device observations/feedback. Edge service writes active local operational transitions. Cloud authorization service serializes grants/revocations/consumption. Support requires time-limited approved scope and cannot silently impersonate a guardian.

Test every role against both allowed and denied actions, including direct API calls, export jobs, background workers, and websocket subscriptions. UI visibility is not authorization.

## Configuration registry

Store each setting with type, scope, proposed default, validation, owner, revision, activation time, and audit record. The server publishes only client-safe settings. Secrets are references to a secret manager, never configuration values returned to clients.

Session mode: enum STANDARD or ENHANCED_SECURITY, school/session scope, selected by school owner and pinned at start. Batch capacity: positive integer per lane, synthetic default 6, bounded by commissioned physical layout. Lane count: positive integer, synthetic default 2. School timezone: IANA identifier, required, no silent browser-timezone substitution. School calendar and cutoff windows: school policy, required before real scheduling.

QR presentation lifetime: proposed 60 seconds, security-reviewed bounded range. Delegation valid window: required start/end within school-approved policy, no unlimited default. Authorization check: online required for Enhanced release in initial design. Local staff-token maximum age and policy freshness: explicitly selected with Security and school approval; until decided, permit simulation only and block live degraded release. Analytics batch interval: proposed 15 minutes; never used for critical authorization sync.

Reader deduplication interval: adapter-specific measured value, documented in compatibility record, not guessed universally. Device health threshold and command expiry: commissioned controller-specific values with bench evidence. Controller epoch: monotonically increasing server-managed value, never user-editable. Signal actuation enabled: false in all uncommissioned environments. Notification mode: sandbox in development/test; live requires scoped provider configuration and release approval. Data retention: approved by school/privacy owner before production, with test data cleared by development policy.

Feature flags cannot disable server authorization checks. Changing a security-critical setting creates a new policy/configuration revision and follows the live-session activation rules.

## Runtime environment template

Required categories are APP_ENV, PUBLIC_BASE_URL, CLOUD_API_URL, EDGE_API_URL, SCHOOL_TIMEZONE, DATABASE_URL, OIDC_ISSUER, OIDC_CLIENT_ID, DEVICE_CERT_REF, AUTHORIZATION_SERVICE_URL, OBJECT_STORAGE_BUCKET, NOTIFICATION_PROVIDER_MODE, SECRET_MANAGER_PREFIX, TELEMETRY_ENDPOINT, and SIGNAL_ACTUATION_ENABLED. Separate cloud and edge database references. Generate an example file with placeholders and startup validation; do not commit usable credentials. Production startup must reject simulator credentials or sandbox identities in live control paths.
