# Engineering handoff

Task ID and requirement IDs: **TASK-P2-031b** — exceptions, audit, and staff membership API (RG-016 first slice). Implements TASK-P2-031a contract. Not SEC-004, not OIDC, not G1. Does not close SEC-008 or any security finding.
Author and reviewer: RG Backend (implementer). Contract author: RG Architect. Integrate: RG Coordinator.
Repository branch and commit: `task/P2-031b-exceptions-api` from main tip **`db20663`** (`db206636b21a5f22dc9e2610a9887f45bdbd08bb`, merge of P2-030a `1fc1811`; P2-031a contract remains `bc8f89f` / `b5f8880`). Implementation **`ac5acc7`** (`ac5acc726286d41f40c3b26f851fc7275889434a`). This handoff commit is the branch tip — `git rev-parse HEAD`. Local only. Not pushed. P2-030a was already on main; it was not merged again from the unintegrated branch.
Specification and contract revisions read: `docs/architecture/EXCEPTIONS_CONTRACTS.md` (only policy source); `packages/contracts/openapi/openapi.yaml` exception/audit/membership schemas; `packages/contracts/events/exception-created.payload.schema.json`; `packages/contracts/events/exception-resolved.payload.schema.json`. OpenAPI prose still says “not implemented yet”; that text was not edited.

What is implemented:
- `GET /v1/exceptions` and `GET /v1/exceptions/:exceptionId` — `exception_operator`, `rcc_operator`, `school_admin`. Guardian, `classroom_staff`, `pickup_staff`, and `enhanced_verifier` are `403 ROLE_DENIED` unless they also hold one of the three. Other-school id is `404 NOT_FOUND` (id not echoed).
- `restrictionDetail` is returned only to `exception_operator` and `school_admin`. `rcc_operator` gets `null`.
- `POST /v1/exceptions` — same three create roles. `Idempotency-Key` required. Status `in_progress` when `ownerUserId` is set, else `open`. `secondaryReviewerRequired` is true only for `custody_restriction` and `staff_disagreement`. Owner must be active staff at `X-School-Id`. Named reviewer must hold `exception_operator` or `school_admin`. Client `restrictionDetail` is `422 RESTRICTION_DETAIL_FORBIDDEN`.
- `POST /v1/exceptions/:exceptionId/resolve` — **`exception_operator` only**. `rcc_operator` and `school_admin` are `403 ROLE_DENIED`. Success body has `exception.status = resolved` and `audit` (`outcome: success`, `action: exception_resolve`, `entityType: exception_case`). Already resolved is `409 ALREADY_RESOLVED` (checked before version). Stale version is `409 STALE_VERSION`. Required unnamed reviewer is `409 SECONDARY_REVIEW`. Forbidden or unknown resolution is `422 RESOLUTION_FORBIDDEN`. Spec resolution absent from the stored list is `422 RESOLUTION_NOT_ALLOWED`.
- Outbox `exception.created` and `exception.resolved` in the same transaction as the write. Resolved payload fixes `actorRole` to `exception_operator`, `grantsGuardianAuthority: false`, `writesSignalState: false`. Resolve does not update `signal_command`, dismissal, or visit rows.
- `GET /v1/audit-events` — same read roles. Filters: `entityType`, `entityId`, `action`, `since`, `until`, `limit`, `sessionId`. Name/plate/narrative query keys are `400 AUDIT_QUERY_FORBIDDEN`. Newest first. Default limit 50, max 200.
- `POST /v1/memberships` — **`school_admin` only**. `role` adds one staff role and preserves the others. `roles` replaces the staff set. Both: `role` must be in `roles`, and `roles` is the written set. `reason` required. `schoolId` if sent must equal `X-School-Id` (`422 SCHOOL_MISMATCH`). Existing row without `expectedVersion` is `409 VERSION_REQUIRED`; stale is `409 STALE_VERSION`; `expectedVersion` with no row is `404`. Create is `201` (beforeState null). Update is `200`. Audit `action: assign_role`, `entityType: membership`, `entityId` = `userId`, before/after comma-separated with no spaces. Prior audit rows are not deleted.
- Shared idempotency `IDEMPOTENCY_KEY_REUSE` is mapped to `409 IDEMPOTENCY_CONFLICT` on these three mutating routes only. Bay fields are `400 BAY_FORBIDDEN`. Signal/handoff body fields are `422 SIGNAL_WRITE_FORBIDDEN`.
- Schema: exception case columns, `membership.version`, audit `before_state` / `after_state` / `session_id` (`database/schema.sql`, sqlite twin, migration `0011_p2_031b_exceptions_api.sql`). Oak seed roles were not changed.

Files changed:
- `services/cloud-api/src/services/exceptionsService.ts`
- `services/cloud-api/src/routes/register.ts`
- `services/cloud-api/src/auth/roles.ts`
- `services/cloud-api/src/db/pglite-store.ts`
- `services/cloud-api/README.md`
- `services/cloud-api/test/exceptions-api-p2-031b.test.ts`
- `database/schema.sql`
- `database/sqlite/schema.sqlite.sql`
- `database/migrations/0011_p2_031b_exceptions_api.sql`
- `evidence/handoffs/TASK-P2-031b.md`

Interfaces and migrations:
- `GET/POST /v1/exceptions`, `GET /v1/exceptions/{exceptionId}`, `POST /v1/exceptions/{exceptionId}/resolve`, `GET /v1/audit-events`, `POST /v1/memberships`.
- Events `exception.created` and `exception.resolved` written to `outbox_event` (`payload_json` on sql.js, `payload` on pg/pglite). Not published (no worker).
- Additive columns only. No pickup-bay columns. No signal toggle.

How to run:
```bash
cd /workspace/rideguard-wt-backend-p2031b
npm test -w @rideguard/domain
npm test -w @rideguard/device-adapters
npm test -w @rideguard/cloud-api
```

Exact verification commands:
```bash
node --import tsx --test services/cloud-api/test/exceptions-api-p2-031b.test.ts
npm test -w @rideguard/domain
npm test -w @rideguard/device-adapters
npx tsc -p services/cloud-api/tsconfig.json --noEmit
npm test -w @rideguard/cloud-api
```

Observed pass fail blocked or not run results:
- Focused exceptions file: **8 pass / 0 fail** (seed roles unchanged; read denials; rcc create vs resolve deny; school_admin resolve deny; exception_operator resolve + audit + one event + replay + ALREADY_RESOLVED; signal and dismissal unchanged; forbidden resolution; bay; signal body; restrictionDetail; secondary review; RESOLUTION_NOT_ALLOWED; rcc mask; cross-school 404; STALE_VERSION; membership add preserves rcc_operator+pickup_staff; write-role denials; VERSION_REQUIRED; IDEMPOTENCY_CONFLICT; ROLE_NOT_STAFF; SCHOOL_MISMATCH; MEMBERSHIP_NON_STAFF; audit name query denied).
- `@rideguard/domain`: **24 pass / 0 fail**. Domain sources not changed; dist not rebuilt.
- `@rideguard/device-adapters`: **19 pass / 0 fail**. Package not changed.
- `@rideguard/cloud-api`: **157 pass / 0 fail** (includes the 8 focused tests). sql.js in-memory. `tsc --noEmit` clean. No G1.

Screenshots logs and test artifacts:
- None beyond the test runner TAP.

Negative case and side-effect evidence:
- 403 `ROLE_DENIED` for resolve (`rcc_operator`, `school_admin`) and for membership writes (`rcc_operator`, `exception_operator`, guardian, pickup, classroom).
- 403 `ROLE_DENIED` for list/audit (guardian, classroom, pickup-only, verifier).
- 404 `NOT_FOUND` other-school exception id (id not in the body).
- 409 `ALREADY_RESOLVED`, `STALE_VERSION`, `SECONDARY_REVIEW`, `VERSION_REQUIRED`, `IDEMPOTENCY_CONFLICT`, `MEMBERSHIP_NON_STAFF`.
- 422 `RESOLUTION_FORBIDDEN`, `RESOLUTION_NOT_ALLOWED`, `RESTRICTION_DETAIL_FORBIDDEN`, `SIGNAL_WRITE_FORBIDDEN`, `ROLE_NOT_STAFF`, `SCHOOL_MISMATCH`.
- 400 `BAY_FORBIDDEN`, `AUDIT_QUERY_FORBIDDEN`.
- `signal_command` count and Jordan dismissal version/state unchanged across resolve. Event `writesSignalState` and `grantsGuardianAuthority` are false.

Security privacy and operational implications:
- School scope is `X-School-Id` plus membership. Guardians never receive the schoolwide exception or audit list. Cross-school ids are 404. `restrictionDetail` is masked for `rcc_operator`. Synthetic signed bearer only (P2-018). No production IdP. No pickup-bay fields. No live-signal write. SEC-004 untouched. Oak seed still has no `exception_operator` — do not paper over that by letting `rcc_operator` resolve.

Known limitations and unresolved decisions (fail closed; not guessed):
- Per-type `allowedResolutions` is not in the contract. New cases store the six specs/07 resolutions and never a forbidden value. A stored narrower list is enforced (`RESOLUTION_NOT_ALLOWED`). Design-screen hints were not turned into a type map.
- `pending_secondary` and `deferred` are accepted as stored statuses but this slice never writes them. Naming a reviewer does not change status. Session close was not taught to treat `deferred` as unresolved; that rule is stated in the contract and is not an API transition here.
- No school custody-narrative column is defined. Create rejects client `restrictionDetail`. The field stays null unless a row already has `restriction_detail`. Masking still applies.
- `evidenceSummary`, `policySummary`, and `priorActions` have no specified source. They are null / empty. Resolve does not append prior actions; the audit row is the history.
- Non-empty `evidenceRefs` is `422 EVIDENCE_UNVERIFIED`. There is no approved-evidence registry. Empty or omitted is allowed. Refs are not signal commands and are not stored.
- No reviewer-attach route. If secondary review is required and `secondaryReviewerName` is null, resolve stays `409 SECONDARY_REVIEW`.
- Contract `laneId` is a uuid. Table `lane.id` is text (seed `L1`). A non-uuid lane id is `422`. Seeded lanes cannot be referenced under this format.
- Create `actorRole` when the actor holds more than one create role is chosen in this order: `exception_operator`, then `school_admin`, then `rcc_operator`. The event schema allows only one.
- `role` and `roles` together: `roles` replaces, and `role` must be a member of that set. Add-without-wipe is `role` alone.
- Adding a role the user already holds still increments version and writes an audit (beforeState equals afterState).
- Deactivated membership is `409 MEMBERSHIP_INACTIVE` and is not reactivated.
- A stored non-staff role (`guardian`, `device_adapter`) is `409 MEMBERSHIP_NON_STAFF`. It is not stripped.
- Idempotency target is the school id for create and membership, and the exception id for resolve (same shape as other cloud-api routes).
- Audit list returns `outcome = success` only. Default limit 50 is not in the contract. Unknown exception `owner` values that are not `unassigned`, `assigned`, or a uuid are `422`. A uuid that matches nothing returns an empty list.
- Outbox is written and not published. No async worker.

Rollback and compatibility:
- Additive routes and columns. Existing audit inserts omit the new nullable columns. Removing the routes rolls back behavior; do not drop columns if rows exist. Oak seed is untouched.

Next owner and concrete next task:
- **RG Coordinator:** integrate `task/P2-031b-exceptions-api`.
- **Security:** re-check after integrate. Do not treat this handoff as a close.
- **Seed (later, not this contract):** Oak `userOakRcc` is still only `rcc_operator` + `pickup_staff`. Add a synthetic exception-operator actor or a dual-role membership in a seed task. Do not let `rcc_operator` resolve.
- **RCC:** may call these routes after integrate. Resolve still requires `exception_operator`.

Non-claims:
- No `exception_operator` added to the Oak seed (seed gap remains).
- No bay fields. No live-signal toggle. Resolve does not write signal state.
- No G1. No SEC-004. No production IdP. Standard and Enhanced only via existing session mode; this slice does not branch policy by mode.

Readiness stage: **implemented** (local API + focused tests). Not E2E, not field-approved, no G1 claim.
