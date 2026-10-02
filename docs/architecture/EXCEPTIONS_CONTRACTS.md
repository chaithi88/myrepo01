# Exceptions, audit, and staff membership contracts (P2-031a)

RG-016 first slice. Contract only — cloud-api does not implement these routes yet.
Grounded in specs/03, specs/04 (`/exceptions`, `/exceptions/{id}/resolve`), specs/07, specs/18, `docs/security/ROLE_PERMISSIONS.md`, and the RCC P2-031 client (`apps/rcc/src/lib/exceptions.ts`, `auditTrail.ts`, `rccRoles.ts`).

No pickup-bay fields (PRD-004). No live-signal toggle: resolve and create do not write signal state. Synthetic local auth only (no production IdP).

## Role matrix

| Operation | exception_operator | rcc_operator | school_admin | guardian |
|-----------|--------------------|--------------|--------------|----------|
| `GET /v1/exceptions` and `GET /v1/exceptions/{id}` | read | read | read | **denied** (never schoolwide) |
| `POST /v1/exceptions` (create) | yes | yes | yes | denied |
| `POST /v1/exceptions/{id}/resolve` | **only this role** | denied | denied | denied |
| `GET /v1/audit-events` | read | read | read | denied |
| `POST /v1/memberships` | denied | denied | **only this role** | denied |

Other staff roles (`classroom_staff`, `pickup_staff`, `enhanced_verifier`) are denied on these routes unless the same membership also holds one of the roles above. UI visibility is not authorization.

`restrictionDetail` is returned only to `exception_operator` and `school_admin`. `rcc_operator` gets `null` (release blocked, no custody narrative).

## Types and resolutions

Types (specs/03, RCC `EXCEPTION_TYPES` snake_case only): `unknown_tag`, `unreadable_plate`, `mismatched_tag_plate`, `duplicate_active_visit`, `changed_driver`, `invalid_qr`, `missing_student`, `custody_restriction`, `late_parent`, `stalled_vehicle`, `overtaking`, `staff_disagreement`.

Resolutions (specs/07 examples, RCC `SPEC_RESOLUTIONS` only): `correct_misread_plate`, `disassociate_false_observation`, `retain_missing_student`, `reschedule_pickup_method`, `reject_invalid_delegation`, `reconcile_duplicate_visit`. The value must also be in that case's server `allowedResolutions`.

**Forbidden** (422 `RESOLUTION_FORBIDDEN`, never in the enum): `grant_guardian_authority`, `erase_history`, `confirm_physical_handoff`, `authorize_exit`, `mark_collected`.

Case status: `open`, `in_progress`, `pending_secondary`, `deferred`, `resolved`. Create sets `in_progress` when `ownerUserId` is set, otherwise `open`. `deferred` still counts as unresolved at session close (specs/03). Clients must not send `restrictionDetail`; custody text stays on the school record.

`secondaryReviewerRequired` is true for `custody_restriction` and `staff_disagreement` (specs/07 secondary reviewer; RCC design catalog). Optional `secondaryReviewerUserId` on create must already hold `exception_operator` or `school_admin` at `X-School-Id`. Resolve while required and unnamed is 409 `SECONDARY_REVIEW`. This slice does not add a separate reviewer endpoint.

## Concurrency and audit

Mutations require `Idempotency-Key` (actor + route + body hash). Resolve and membership update require `expectedVersion` (409 `STALE_VERSION`). Already resolved is 409 `ALREADY_RESOLVED` — history is not rewritten.

Resolve **200** must include `exception.status = resolved` and `audit` with `outcome: success`, `auditId`, `actorId`, `occurredAt`, `action: exception_resolve`, `entityType: exception_case`, `entityId`, `reason`, `beforeState`, `afterState`. RCC will not mark resolved without that success audit.

`POST /v1/memberships` is staff roles only (`school_admin`, `rcc_operator`, `classroom_staff`, `pickup_staff`, `enhanced_verifier`, `exception_operator`). Not `guardian` and not `device_adapter`.

- `roles` replaces the full staff set (needs `expectedVersion` when the row exists).
- `role` (RCC P2-031) **adds** one role and preserves the others, so assigning `exception_operator` does not wipe `rcc_operator`.
- `reason` required. `schoolId` if sent must equal `X-School-Id`.
- Success returns `membership`, top-level `roles` (full set; RCC requires the array), and `audit.action = assign_role`.

`GET /v1/audit-events` returns server-committed audits. Filters are ids and action names (`entityType`, `entityId`, `action`, `since`, `until`, `limit`, optional `sessionId`). No student-name query labels.

## Events

`exception.created` and `exception.resolved` (envelope in `packages/contracts/events`). Resolved payload fixes `actorRole` to `exception_operator`, `grantsGuardianAuthority: false`, and `writesSignalState: false`.

## Oak seed

`exception_operator` is **in spec** (specs/18 and ROLE_PERMISSIONS). It is not a client invention. Oak `userOakRcc` is seeded as `rcc_operator` + `pickup_staff` only. That is a **seed gap** for a later Backend seed task (add a synthetic Oak exception-operator actor, or a dual-role membership). Do **not** let `rcc_operator` resolve to paper over the seed.
