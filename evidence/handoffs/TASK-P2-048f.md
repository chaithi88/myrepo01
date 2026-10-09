# TASK-P2-048f: GET /v1/exceptions/{id}/eligible-owners + deactivated-user eligibility fix

Branch `task/P2-048f-eligible-owners`, worktree `/workspace/rideguard-wt-backend-p2048f`.
Parent: main `9c37e96c78a01d37c88a9fb361a498e047bf6ac2` (contains P2-048e contract `6408e58` and P2-048d merge of `74cf63a`).
Impl commit: `2c062faae1923404f472d47636fc20e1e4275d2e`. Local only: not pushed, not merged. Synthetic data only. No schema or migration change, no seed change, userOakRcc not elevated, apps/rcc and packages/contracts not edited. Shared demo and ports 4000/4100/3002/5173 untouched; no server started. RG-016 and SEC-004 stay open.

## Route (per P2-048e contract)
`GET /v1/exceptions/:exceptionId/eligible-owners` (`listEligibleExceptionOwners`) in `services/cloud-api/src/routes/register.ts`.
- Callers: `requireRole(actor, EXCEPTION_OWNER_ASSIGN_ROLES)`, the same constant as `POST .../owner` (school_admin | exception_operator at the X-School-Id school). Others 403 `ROLE_DENIED`; 401 unauthenticated (resolveActor).
- Unknown, malformed or other-school/tenant case: 404 `NOT_FOUND`.
- 200 `{ eligibleOwners: [{ userId, displayName, roles }] }`. No paging/filters (contract defines none). Order by userId (stable, non-normative). `roles` deduplicated staff roles only.
- Read-only: no audit, outbox, idempotency or version change (tested). No Idempotency-Key.

## One eligibility function
`eligibleOwnersAtSchool(db, actor, onlyUserId?)` in `exceptionsService.ts`. The list calls it for all users; `assignExceptionOwner`'s `assertEligible` (both pre-check and in-transaction re-check) calls it via `isEligibleOwner` for the one `ownerUserId`. Predicate: membership at actor school+tenant, `membership.deactivated_at IS NULL`, `app_user.deactivated_at IS NULL`, ≥1 role in STAFF_ROLES (= contract StaffRole enum). Selects only user_id, roles, `app_user.display_name`; no contact columns are read.

## Defect fix
`app_user.deactivated_at` now excludes a user from both routes (POST .../owner returns the existing 422 `OWNER_NOT_ELIGIBLE`). Column verified present in `database/schema.sql` (TIMESTAMPTZ, applied to PG/PGlite via 0001) and `database/sqlite/schema.sqlite.sql` (TEXT) — no migration needed.
Mutation check: with the `u.deactivated_at IS NULL` clause removed, 3 tests per driver fail (list oracle, parity, deactivated user); restored before commit.

## Not changed (scope, flagged)
- Owner-at-create (`ownerUserId` on POST /v1/exceptions, 422 OWNER_NOT_STAFF) and `secondaryReviewerUserId` still use `staffRolesAtSchool`, which checks membership deactivation only, not `app_user.deactivated_at`. Left as is (Coordinator: don't change owner-at-create). A deactivated app_user could still be named owner at create time. Follow-up decision for Coordinator/Architect.
- A deactivated actor cannot call either route (resolveActor already returns 401).

## Tests
New file `services/cloud-api/test/eligible-owners-p2-048f.test.ts`, 9 tests × 2 drivers = 18, separate synthetic identities `…48f201–…48f20f`:
contract present; admin/operator/multi-role get a list validating `EligibleExceptionOwnersResponse` and GET writes nothing; rcc_operator/pickup/classroom/enhanced_verifier/guardian/guardian+staff 403 ROLE_DENIED (ErrorBody), 401 unauthenticated; unknown/malformed/other-school 404 NOT_FOUND; list equals an independent oracle of active staff at Oak (excludes inactive membership, Pine-only, guardian-only, no-role, deactivated app_user; guardian role never returned); no contact fields (exact keys, no email/phone in body); parity: every listed user accepted by POST .../owner, every unlisted Oak member plus Pine users and an unknown uuid rejected 422 OWNER_NOT_ELIGIBLE with no write; deactivated user rejected, and deactivating a listed user removes them from both routes; current owner listed iff eligible, listing/ownership grants nothing.

## Results (`evidence/test-runs/2026-10-09-p2-048f/`, run on the impl tree)
- `cloud-api-sqljs.txt`: `npm test` 391/391, exit 0
- `cloud-api-pglite.txt`: `CLOUD_DB_DRIVER=pglite npm test` 391/391, exit 0
- `cloud-api-tsc.txt`: `tsc --noEmit` clean
- `contracts.txt`: packages/contracts `npm test` 95/95
- `rcc-realapi.txt`: `npx vitest run realapi --root apps/rcc` 21/21 (2 files), apps/rcc unchanged

## Contract mismatches
None found. Notes: malformed (non-uuid) exceptionId returns 404 NOT_FOUND (contract lists 404 for unknown ids; no 422 defined for this path).
