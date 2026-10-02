# Engineering handoff

Task ID and requirement IDs: **TASK-P2-031a** / RG-016 Exceptions and Admin first-slice contracts (specs/03, 04, 07, 18; PRD-004; ROLE_PERMISSIONS).
Author and reviewer: RG Architect (author); RG Coordinator (integrator review)
Repository branch and commit: `task/P2-031a-exceptions-contracts` — input tip `ee61294` (P2-031 RCC slice). Delivery commit recorded below after commit.
Specification and contract revisions read: specs/03, 04, 07, 18; docs/security/ROLE_PERMISSIONS.md; docs/security/access-matrix.csv; docs/design/screens/rcc-exceptions.md; apps/rcc/src/lib/exceptions.ts, auditTrail.ts, rccRoles.ts; apps/rcc/src/api/client.ts + types.ts; services/cloud-api/src/auth/roles.ts; services/cloud-api/src/db/seed.ts; packages/contracts/openapi/openapi.yaml.

## What is implemented
- OpenAPI (not yet in cloud-api) for:
  - `GET /v1/exceptions` and `POST /v1/exceptions`
  - `GET /v1/exceptions/{exceptionId}`
  - `POST /v1/exceptions/{exceptionId}/resolve` (was missing)
  - `GET /v1/audit-events`
  - `POST /v1/memberships`
- Event payloads + fixtures: `exception.created`, `exception.resolved`.
- `docs/architecture/EXCEPTIONS_CONTRACTS.md` and a pointer in `ARCHITECTURE_STATUS.md`.
- `npm test -w @rideguard/contracts` → **25 pass / 0 fail**.

## Role matrix (one line)
Read list/detail + audit: `exception_operator|rcc_operator|school_admin` (guardian denied); create: those three staff roles; resolve: **`exception_operator` only**; memberships: **`school_admin` only**.

## exception_operator seed answer
`exception_operator` **is in-spec** (specs/18, ROLE_PERMISSIONS, access-matrix `resolve_permitted_exceptions`). It is not a client invention. Oak `userOakRcc` (`services/cloud-api/src/db/seed.ts`) is `['rcc_operator','pickup_staff']` only. That is a **seed gap / later Backend seed change**, not a reason to let `rcc_operator` resolve. Recommend a later seed task add a synthetic Oak exception-operator actor or a dual-role membership. This contract does **not** collapse the roles.

## Files changed
- `packages/contracts/openapi/openapi.yaml`
- `packages/contracts/events/exception-created.payload.schema.json`
- `packages/contracts/events/exception-resolved.payload.schema.json`
- `packages/contracts/fixtures/events/exception-created.event.json`
- `packages/contracts/fixtures/events/exception-resolved.event.json`
- `packages/contracts/scripts/validate-schemas.mjs`
- `packages/contracts/README.md`
- `docs/architecture/EXCEPTIONS_CONTRACTS.md`
- `docs/architecture/ARCHITECTURE_STATUS.md`
- `evidence/handoffs/TASK-P2-031a.md`
- `evidence/test-runs/2026-10-02-p2-031a-exceptions-contracts/validate-schemas.txt`

## Interfaces and migrations
- HTTP contract only. No cloud-api code, no migration, no push.
- Resolve 200 body: `{ exception, audit }` with `audit.outcome=success` and `exception.status=resolved` or RCC will not mark resolved.
- Membership 200/201 body: `{ membership, roles, audit }` with `audit.action=assign_role`. RCC singular `role` is an **add**, not a full replace.
- Forbidden resolutions are not in the enum. No bay properties. No signal write.

## How to run / exact verification
```bash
cd /workspace/rideguard-wt-architect
npm test -w @rideguard/contracts
```

## Observed results
- **25 pass / 0 fail** (14 payload compiles + 9 fixtures + bay-forbidden negative + openapi bay scan).
- Artifact: `evidence/test-runs/2026-10-02-p2-031a-exceptions-contracts/validate-schemas.txt`

## Known limitations
- Not implemented on cloud-api. RCC will keep seeing 404 until Backend ships the routes.
- No separate "name secondary reviewer" route. Create may set `secondaryReviewerUserId`. Resolve of `custody_restriction` or `staff_disagreement` without a named reviewer is 409 `SECONDARY_REVIEW`.
- `GET /v1/audit-events` returns server-committed success audits only in this slice (not client-observed denials).
- Oak demo actor still cannot resolve until the seed gains `exception_operator`.

## Next owner asks
- **Coordinator:** integrate `task/P2-031a-exceptions-contracts` onto main (local only) before Backend implements.
- **RG Backend:** implement the five routes to this OpenAPI. Do not let `rcc_operator` resolve. Add `exception_operator` to a synthetic Oak actor in a **later seed task**, not by widening the resolve role. Idempotency-Key + expectedVersion. Success audits required.
- **RG RCC:** keep calling `POST /v1/exceptions/{id}/resolve` only. Singular membership `role` remains an add. No client change required for the contract to match current request shapes (`role` + `reason`; resolve body `expectedVersion`, `resolution`, `reason`). Optional `evidenceRefs` may be sent later.

## Readiness stage: **specified**
Contracts frozen for RG-016 first slice. Not implemented, not E2E, not field-approved.
