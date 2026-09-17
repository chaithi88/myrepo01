# Data model and API requirements

## Relational entities

Tenant and School contain organization identity, timezone, policy references, and isolation keys. User and Membership connect authenticated subjects to school-scoped roles. Student contains external identifiers, class membership, permitted display name, optional approved photo, and active status. GuardianStudentRelationship stores the authoritative relationship source, permissions, effective interval, and restriction reference. Family is a grouping convenience and never an authorization grant.

Vehicle contains plate jurisdiction and normalized plate, registered identifiers, and linked family records. RFIDCredential has a replaceable identifier, status, assignment interval, and audit history. Do not treat ordinary RFID tags as cryptographic proof. AuthorizedDriver links a verified person record to approved student relationships. PickupPlan stores date, method, window, and authoritative version. Carpool and CarpoolApproval store participants and separate approvals.

Delegation stores student, school, delegate reference, date/window, creator, authorization revision, state, and consumption link. QRPresentation stores a hashed opaque nonce, short expiry, delegation reference, and key/version metadata if applicable. DriverVerification stores the visit binding and approved method. DismissalSession pins mode and policy. VehicleVisit, VisitStudent, StudentDismissal, Lane, Batch, and BatchVisit represent operational state without any bay field.

Observation, Device, DeviceHealth, SignalCommand, SignalFeedback, ExceptionCase, Notification, AuditEvent, OutboxEvent, InboxReceipt, SyncCheckpoint, PolicyRevision, and EdgeControllerEpoch support operations. MediaObject stores access scope and retention metadata rather than public student-photo URLs.

## Mandatory integrity constraints

Use tenant and school keys in foreign keys where practical, and reject cross-school associations at service and database layers. Enforce uniqueness for one active student dismissal per session and one handoff per student per session. Enforce one consumption record per delegation. Use database constraints plus transactional locking or compare-and-swap; application prechecks alone do not prevent races.

Use server-generated IDs, immutable creation metadata, update versions, and soft-deactivation where history must survive. Deletion and retention workflows must distinguish operational history, identifying fields, and legal holds. Sensitive fields require restricted access and encryption appropriate to the threat model. Do not store raw QR tokens, secrets, or driver ID images in logs.

## API convention

Expose versioned /v1 resources with OpenAPI schemas and generated clients. All mutations use Idempotency-Key and expectedVersion where they update an aggregate. Bind an idempotency key to actor, route, target, and request hash. A retry with the same body returns the original outcome; changed content returns conflict. Check authorization again when accepting a genuinely new command.

Responses include requestId, entity version, authoritative timestamps, and mode/policy context when relevant. Use 401 for missing authentication, 403 for denied permission, 404 without leaking inaccessible resource existence, 409 for state/version conflicts, 422 for validation errors, and 503 for unavailable authority. Do not encode all failures as 200.

## Minimum endpoint groups

- Identity and onboarding: /me, /schools, /memberships, /invitations, /device-enrollments, /policies.
- Roster: /students, /guardians, /relationships, /vehicles, /rfid-credentials, /imports and /imports/{id}/preview or /commit.
- Planning: /pickup-plans, /carpools, /carpools/{id}/approvals, /delegations, /delegations/{id}/revoke.
- Sessions: /sessions, /sessions/{id}/start, /pause, /resume, /close, and /remaining-students.
- Local operations: /observations, /visits, /visits/{id}/resolve, /batches, /batches/{id}/lock, /stage, /authorize-exit.
- Students: /dismissals/{id}/acknowledge-staging, /ready, /handoff, /hold, /retain, /correct.
- Enhanced: /visits/{id}/driver-verifications, /qr-presentations/validate, /delegations/{id}/reserve-release, /delegations/{id}/commit-consumption.
- Exceptions and devices: /exceptions, /exceptions/{id}/resolve, /devices, /device-health, /signal-commands and /signal-feedback.
- Sync and messaging: /sync/events, /sync/checkpoints, /notifications, /notification-preferences and provider callback endpoints.

Architect must turn this catalog into an endpoint-by-endpoint owner, permission, request, response, guard, and error definition before implementation. Operational endpoints live at the edge; cloud endpoints proxy to that authority when needed. Browser clients cannot call provider-internal reservation endpoints directly.

## Real time and contract evolution

Events have eventId, schemaVersion, tenantId, schoolId, sessionId, aggregateId, aggregateVersion, occurredAt, recordedAt, source, actorId, correlationId, and payload. Use sequence checkpoints on reconnect and a full authorized snapshot if the client fell behind retention. Heartbeats display connection age. Never show a stale optimistic success as a committed handoff.

Keep event versions backward compatible during rolling updates. Readers tolerate documented optional additions; breaking changes require a new version and a compatibility window. Contract tests validate both cloud and edge consumers. The initial JSON schemas in contracts define envelopes only and must be expanded into concrete payload schemas.

## Database isolation

PostgreSQL row-level security can add defense in depth, but table owners and privileged roles may bypass policies. Use constrained application roles, forced policies where appropriate, and explicit isolation tests for requests, workers, websocket topics, exports, object storage, and backups. Official reference: https://www.postgresql.org/docs/current/ddl-rowsecurity.html.
