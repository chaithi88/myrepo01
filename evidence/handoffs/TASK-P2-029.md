# Engineering handoff

Task ID and requirement IDs: **TASK-P2-029** — pickup-plan change cancellation semantics (before Backend implements). PRD-004 (no bay). Not D08 carpool, not delegation revoke, not RG-011 QR.
Author and reviewer: RG Architect (author); RG Coordinator (integrate); RG Backend (implement — do not invent policy).
Repository branch and commit: `task/P2-029-cancel-semantics` parent `ebbb905`. Semantics commit **`cdf8ea1`** (`P2-029: freeze pickup-plan change cancel semantics`). Local only — not pushed. SHA recorded in the follow-up P2-033 commit so this line stays stable.
Specification and contract revisions read: `packages/contracts/openapi/openapi.yaml` (cancel + decide CAS); event `pickup-plan-change.cancelled`; specs intent for parent plan change (P2-020a provisional routes were list/get/create/decide only); ADR-009; ADR-010 (no second backend); D02 local; D08 carpool out of scope.

What is implemented:
- Authoritative semantics in `docs/architecture/PICKUP_PLAN_CHANGE_SEMANTICS.md`.
- OpenAPI: `POST /v1/pickup-plan-change-requests/{changeRequestId}/cancel`; decide now requires `expectedVersion`; staff `GET /v1/pickup-plan-change-requests` includes `cancelled` history; `cancelReason` + terminal actor fields on `PickupPlanChangeRequest`.
- Event payload schema + synthetic fixture. README + validator fixture map updated.
- **Not implemented** in `services/cloud-api`. Backend must implement against this contract.

Files changed:
- `docs/architecture/PICKUP_PLAN_CHANGE_SEMANTICS.md`
- `packages/contracts/openapi/openapi.yaml`
- `packages/contracts/events/pickup-plan-change-cancelled.payload.schema.json`
- `packages/contracts/fixtures/events/pickup-plan-change-cancelled.event.json`
- `packages/contracts/README.md`
- `packages/contracts/scripts/validate-schemas.mjs`
- `evidence/handoffs/TASK-P2-029.md`

Interfaces and migrations:
- New route `POST /v1/pickup-plan-change-requests/{changeRequestId}/cancel` (Idempotency-Key + `expectedVersion`).
- Decide body `expectedVersion` becomes required (tightening of P2-020a).
- Event type `pickup-plan-change.cancelled`.
- No SQL migration in this task. Backend may add `cancel_reason` (do not overwrite original reason) and set decided-by/at on cancel.

How to run:
```bash
cd /workspace/rideguard-wt-architect
npm test -w @rideguard/contracts
```

Exact verification commands:
```bash
npm test -w @rideguard/contracts
```

Observed pass fail blocked or not run results:
- `npm test -w @rideguard/contracts`: **21 pass / 0 fail** (12 payload schema compiles including `pickup-plan-change-cancelled`, 7 fixtures including the cancel event, bay-forbidden negative, openapi bay property scan). Offline ajv. Worktree had no `node_modules`; test used the main checkout's installed ajv via a temporary symlink that is **not** part of the commit.

Screenshots logs and test artifacts:
- None (contract/docs only).

Negative case and side-effect evidence:
- Specified, not coded: 403 `rcc_operator` / `NOT_REQUEST_OWNER` / missing permission or relationship; 404 cross-school; 409 `ALREADY_DECIDED` on applied/approved/rejected/cancelled; 409 `STALE_VERSION`; decide-first must not be rolled back; cancel does not change live `pickup_plan`; no bay fields. OpenAPI text and the semantics doc are the negative-case spec. Validator still rejects bay property definitions.

Security privacy and operational implications:
- Guardian scope is own request + linked student only. No sibling or cross-family expansion. School list is school-scoped. Cross-school ids are 404. Synthetic data only. No production IdP.

Known limitations and unresolved decisions:
- cloud-api does not implement cancel yet (`cancelled` may exist only as an enum member).
- D08 guardian/carpool custody remains open (M3) and is a non-goal.
- ADR-006 OIDC still proposed.
- Idempotency replay is specified; Backend must match existing idempotency store behavior.

Rollback and compatibility:
- Contract is additive (new route + required `expectedVersion` on decide). Clients that omitted `expectedVersion` on decide will 422/validation-fail once Backend enforces it — call that out in the implementer's notes. No live plan migration.

Next owner and concrete next task:
- **RG Backend:** implement cancel + CAS on decide + staff history including `cancelled` + `pickup-plan-change.cancelled` per `docs/architecture/PICKUP_PLAN_CHANGE_SEMANTICS.md`. Do not invent alternate transitions. Branch off integrated main after Coordinator merges this commit.
- **RG Parent / RCC:** do not call cancel until Backend ships the route. Parent shows cancelled disposition and an unchanged live plan; RCC operator is read-only.

Readiness stage: **specified** (contract + semantics). Not implemented, not E2E, not field-approved.
