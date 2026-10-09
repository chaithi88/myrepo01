# TASK-P2-050e — deactivated user as owner-at-create / secondary reviewer (defect fix)

- Branch: `task/P2-050e-deactivated-owner-reviewer` (worktree `/workspace/rideguard-wt-backend-p2050e`)
- Parent: main `31e0efa85f678a903a3865d6f52ea7246f35c611` (Merge task/P2-056-security-fixes). Main already
  contained `25f8f50` when work started, so the branch is based on main directly instead of stacking on the
  P2-056 branch (no rebase needed; main still at 31e0efa before commit). P2-056 branch/worktree untouched.
- Impl: `22814a89542acef887b596570b75478770757672`
- Defect fix, no policy change, no schema/migration, no seed change, no app change. userOakRcc untouched.

## Rule

A user whose `app_user.deactivated_at` is set is not accepted as owner-at-create or as secondary reviewer.
Before this fix only `membership.deactivated_at` was checked on these paths (P2-048f had already fixed the
owner route and eligible-owners list via `eligibleOwnersAtSchool`).

## Changes (`services/cloud-api/src/services/exceptionsService.ts`)

1. `staffRolesAtSchool` joins `app_user` and returns null if `app_user.deactivated_at` is set (as well as
   `membership.deactivated_at`). Used only by `createException`.
2. `createException`: owner/reviewer checks moved into `assertCreateParticipants`, run before the transaction
   (fast fail, unchanged ordering) and again inside the write transaction before the INSERT.
   Nothing else about owner-at-create changed: omitted owner still `open`/null owner, set owner still
   `in_progress`, same create roles, same validation order.
3. `eligibleReviewerIds` joins `app_user` and excludes `app_user.deactivated_at`. This one helper feeds:
   approval eligibility (403 ROLE_DENIED), the NO_ELIGIBLE_REVIEWER count, the resolve gate
   (`assertSecondaryApprovalGate`, already inside the resolve transaction since P2-042f) and the
   secondary-review read's `reviewerStillEligible` / `approvedForCurrentRevision`.
4. `approveExceptionSecondary`: reviewer eligibility (ROLE_DENIED) and NO_ELIGIBLE_REVIEWER are re-checked
   inside the write transaction, after the existing in-tx separation check and before the in-tx version check.

## Codes used

| Path | Code | Note |
|------|------|------|
| POST /v1/exceptions, deactivated `ownerUserId` | 422 `OWNER_NOT_STAFF` | the route's existing ineligible-owner code (not OWNER_NOT_ELIGIBLE, which is the owner-assign route's code) |
| POST /v1/exceptions, deactivated `secondaryReviewerUserId` | 422 `REVIEWER_NOT_QUALIFIED` | existing code, same helper |
| Secondary approval by deactivated reviewer (data layer) | 403 `ROLE_DENIED` | existing reviewer-eligibility code. Over HTTP auth already rejects a deactivated actor with 401 `UNAUTHENTICATED` (`auth/actor.ts`) |
| Resolve with an approval whose reviewer was deactivated later | 409 `SECONDARY_APPROVAL_INVALID` | existing |
| Secondary-review read | `reviewerStillEligible: false`, `approvedForCurrentRevision: false` | approval row untouched (`valid` stays true) |
| NO_ELIGIBLE_REVIEWER | 409, count now excludes deactivated users | still practically unreachable (a non-conflicted eligible caller counts) |

## Tests

New `services/cloud-api/test/deactivated-owner-reviewer-p2-050e.test.ts`, 8 tests per driver (sql.js + PGlite),
test-local synthetic identities (`...500e01`–`...500e0b`), membership left active, only `app_user.deactivated_at` set:

- create with deactivated owner -> 422 OWNER_NOT_STAFF; case/audit/outbox/approval counts unchanged
- create with active owner unchanged (201, in_progress); omitted owner still open/null
- create with deactivated secondaryReviewerUserId -> 422 REVIEWER_NOT_QUALIFIED, nothing written
- owner deactivated after a successful create is refused on the next create
- deactivated reviewer: HTTP 401; service-level approval (exception_operator and school_admin) -> 403 ROLE_DENIED, nothing written; active reviewer still approves
- approve -> deactivate -> resolve gate (inside a transaction, as resolve runs it) -> SECONDARY_APPROVAL_INVALID, nothing written; read shows reviewerStillEligible=false; another active reviewer restores the gate
- reactivation restores eligibility (computed live)
- separation unchanged: proposer -> 403 SELF_APPROVAL_FORBIDDEN

| Run | sql.js | PGlite |
|-----|--------|--------|
| cloud-api `npm test` (full) | 446/446 | 446/446 |
| new file | 16/16 (both drivers) | |
| new file with src at 31e0efa | 4/16 (controls only) | |
| cloud-api `tsc --noEmit` | exit 0 | |
| packages/contracts `npm test` | 102/102 | |
| RCC `vitest run realapi` | 32/32 | |

Existing separation suites (P2-042, P2-042d, P2-048d, P2-048f, P2-056) pass unchanged within the full runs.

Outputs: `evidence/test-runs/2026-10-09-p2-050e/` (SUMMARY.md).

## Limits / notes

- The in-transaction re-checks (create, approval) are not exercised by a concurrent-deactivation race test;
  they reuse the same helpers the pre-checks use, and the resolve-time path (deactivate after approval) is tested.
- Contract: OpenAPI createException 422 text already covers an unqualified reviewer; it does not name
  `OWNER_NOT_STAFF` for owner-at-create (pre-existing gap for Architect, not changed here).
- No servers started, no ports used, no seed/migration/demo touched.

RG-016 open. SEC-004 open.
