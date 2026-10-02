# Engineering handoff

Task ID and requirement IDs: **TASK-P2-029a** — pickup-plan cancellation API (PRD-007 / PRD-004 no bay). Implements TASK-P2-029 semantics. Not D08 carpool, not delegation revoke, not RG-011 / SEC-002, not SEC-004, not G1.
Author and reviewer: RG Backend (implementer). Semantics author: RG Architect. Integrate: RG Coordinator. Do not close the semantics task.
Repository branch and commit: `task/P2-029a-cancel-plan-change` from main tip **`7696261`** (`7696261be65e17c909baec7a007f82456ebd86a2`, merge of `43452f8`; semantics commit **`cdf8ea1`**). Implementation **`3786b24`** (`3786b24b574a9550254fdd9d2d8f38b94a29af52`). This handoff commit is the branch tip — `git rev-parse HEAD`. Local only. Not pushed.
Specification and contract revisions read: `docs/architecture/PICKUP_PLAN_CHANGE_SEMANTICS.md` (source of truth; `cdf8ea1`); `packages/contracts/openapi/openapi.yaml` (`POST /v1/pickup-plan-change-requests/{changeRequestId}/cancel`, decide `expectedVersion`, staff `GET /v1/pickup-plan-change-requests`); event `packages/contracts/events/pickup-plan-change-cancelled.payload.schema.json` and fixture `packages/contracts/fixtures/events/pickup-plan-change-cancelled.event.json`; `evidence/handoffs/TASK-P2-029.md`.

What is implemented:
- `POST /v1/pickup-plan-change-requests/:changeRequestId/cancel` — guardian (own request, active relationship, `request_plan_change`) or `school_admin`. `rcc_operator` is `403 ROLE_DENIED`.
- Transition only `pending_school_review` → `cancelled`. `applied` / `approved` / `rejected` / `cancelled` → `409 ALREADY_DECIDED` (message includes current disposition and version). Does not mutate live `pickup_plan` method or version.
- CAS: `expectedVersion` required on cancel and on decide. Update only when `version = expectedVersion` and disposition is `pending_school_review`; success increments version. Still pending + wrong version → `409 STALE_VERSION`. First writer wins: decide-then-cancel does not roll back the plan; cancel-then-decide does not apply `toMethod`.
- Original `reason` kept. Cancel text stored in `cancel_reason` / `cancelReason` only. `decidedByUserId` / `decidedAt` set to the cancelling actor and UTC time. `applied` still has null decider.
- Outbox row `pickup-plan-change.cancelled` inserted in the same transaction as the cancel. Payload matches the contract schema (`planUnchanged=true`, `previousDisposition=pending_school_review`, `version` is the new version). Idempotent replay of the same key + body returns the stored 200 and does not emit a second event. Same key + different body → `409 IDEMPOTENCY_CONFLICT` on this route (shared store still raises `IDEMPOTENCY_KEY_REUSE`; cancel maps it).
- Staff `GET /v1/pickup-plan-change-requests` for `school_admin` and `rcc_operator`, including `cancelled`, optional `schoolDate` / `studentId` / `disposition`. Response includes school IANA `timezone`. Guardian own list also includes `timezone` and `cancelReason`.
- Column `cancel_reason` on `pickup_plan_change_request` (`database/schema.sql`, sqlite twin, migration `0009_p2_029a_pickup_plan_cancel_reason.sql`).
- P2-020a decide test now sends `expectedVersion` (required tightening).

Files changed:
- `services/cloud-api/src/services/pickupPlanService.ts`
- `services/cloud-api/src/routes/register.ts`
- `services/cloud-api/src/auth/roles.ts`
- `services/cloud-api/src/db/pglite-store.ts`
- `services/cloud-api/README.md`
- `services/cloud-api/test/pickup-plan-cancel-p2-029a.test.ts`
- `services/cloud-api/test/parent-apis-p2-020a.test.ts`
- `database/schema.sql`
- `database/sqlite/schema.sqlite.sql`
- `database/migrations/0009_p2_029a_pickup_plan_cancel_reason.sql`
- `evidence/handoffs/TASK-P2-029a.md`

Interfaces and migrations:
- New route `POST /v1/pickup-plan-change-requests/{changeRequestId}/cancel` (Idempotency-Key + `expectedVersion`).
- New route `GET /v1/pickup-plan-change-requests`.
- Decide body `expectedVersion` required. Clients that omit it get `422 VALIDATION`.
- Event type `pickup-plan-change.cancelled` written to `outbox_event` (`payload_json` on sql.js, `payload` on pg/pglite). No worker publish (P2-021d still deferred).
- Additive column `cancel_reason TEXT`.

How to run:
```bash
cd /workspace/rideguard-wt-backend-p2029a
npm test -w @rideguard/domain
npm test -w @rideguard/device-adapters
npm test -w @rideguard/cloud-api
```

Exact verification commands:
```bash
node --import tsx --test services/cloud-api/test/pickup-plan-cancel-p2-029a.test.ts
npm test -w @rideguard/domain
npm test -w @rideguard/device-adapters
npm test -w @rideguard/cloud-api
```

Observed pass fail blocked or not run results:
- Focused cancel file: **8 pass / 0 fail** (guardian cancel + plan unchanged + one event + replay + idempotency conflict; school_admin cancel; rcc read vs cancel deny; after-cutoff cancel; permission / other-guardian / relationship / cross-school 404; bay forbidden; ALREADY_DECIDED applied/approved/rejected/cancelled; STALE_VERSION; missing expectedVersion 422 on cancel and decide; decide-wins does not revert; cancel-wins does not apply).
- `@rideguard/domain`: **24 pass / 0 fail**. Domain sources not changed; dist not rebuilt.
- `@rideguard/device-adapters`: **19 pass / 0 fail**. Package not changed. Scenario test loads gitignored `dist` via the main checkout's workspace link.
- `@rideguard/cloud-api`: **144 pass / 0 fail** (includes the 8 focused tests and the updated P2-020a decide call). sql.js in-memory. No G1.

Screenshots logs and test artifacts:
- None beyond the test runner TAP.

Negative case and side-effect evidence:
- 403 `ROLE_DENIED` (`rcc_operator` cancel; guardian staff list).
- 403 `PERMISSION_DENIED` (Casey, no `request_plan_change`).
- 403 `NOT_REQUEST_OWNER` (Casey granted `request_plan_change` in the test only, then restored).
- 403 `RELATIONSHIP_REQUIRED` (Avery vs an Oak request for Alice).
- 404 `NOT_FOUND` cross-school (Pine id looked up with Oak `X-School-Id`; id not echoed).
- 409 `ALREADY_DECIDED` / `STALE_VERSION` / `IDEMPOTENCY_CONFLICT`.
- 400 `BAY_FORBIDDEN`. Live plan method and version unchanged on cancel. No second outbox row on replay.

Security privacy and operational implications:
- Guardian scope is own request + linked student + `request_plan_change`. No sibling or cross-family expansion. School list is school-scoped. Cross-school ids are 404. Synthetic signed bearer only (P2-018). No production IdP. No pickup-bay fields. SEC-004 untouched.

Known limitations and unresolved decisions (fail closed; not guessed):
- An actor who holds **both** `guardian` and `school_admin` is `403 ROLE_DENIED` on cancel. The semantics table treats those roles as exclusive; no combined rule was specified.
- Staff list: unknown or other-school `studentId` returns an empty school-scoped list (not 404). The doc specifies 404 for unknown **change-request** ids, and is silent on an unknown student filter.
- Invalid `schoolDate` or `disposition` on the staff list is `422 VALIDATION`.
- Decide may still replace `reason` when the decide body includes `reason` (P2-020a `COALESCE`). P2-029 forbids that only for cancel. Cancel does not overwrite `reason`.
- Audit history is the change-request row (`reason`, `cancelReason`, `decidedByUserId`, `decidedAt`, version) plus the outbox event and the staff/guardian lists. No `audit_event` insert: the semantics doc does not name that table.
- Outbox is written and not published. No async worker (P2-021d deferred).
- D08 carpool, delegation revoke, Enhanced QR, pickup-bay, and SEC-004 are out of scope.

Rollback and compatibility:
- Additive route + column. Decide clients that omitted `expectedVersion` now receive 422. Dropping the route and ignoring `cancel_reason` rolls back behavior; do not delete the column if cancelled rows exist. Cancel never rewrites `pickup_plan`.

Next owner and concrete next task:
- **RG Coordinator:** integrate `task/P2-029a-cancel-plan-change`.
- **RG Parent (P2-029b):** call cancel only after this lands. Show `cancelled`, original reason, `cancelReason`, and an unchanged live plan. Handle 409 `ALREADY_DECIDED` / `STALE_VERSION` and idempotency replay.
- **RCC:** read-only history including `cancelled`. No cancel action for `rcc_operator`.

Readiness stage: **implemented** (local API + focused tests). Not E2E, not field-approved, no G1 claim.
