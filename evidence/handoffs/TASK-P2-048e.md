# TASK-P2-048e: read-only eligible-owner list (contracts only)

Base: `712e9b4` (contains P2-048a owner route `POST /exceptions/{exceptionId}/owner` and P2-050c `DismissalRow`). Branch `task/P2-048e-eligible-owners`. Local only, not pushed, no remotes (D02). Synthetic data only. Docs/contracts only; no product code (cloud-api, apps, database untouched). RG-016 and SEC-004 stay open. G1 unchanged.

## Route
`GET /exceptions/{exceptionId}/eligible-owners` → `listEligibleExceptionOwners` → `EligibleExceptionOwnersResponse`.
- Params: `X-School-Id`, `exceptionId`. No Idempotency-Key, no body.
- Callers: `school_admin` or `exception_operator` at the case's school only. Others 403 `ROLE_DENIED`; unknown/other-school case 404 `NOT_FOUND`; 401 unauthenticated.
- Returns exactly the users `POST .../owner` would accept, from the same server eligibility function; the two must never disagree (apart from changes in the meantime, which the write-time checks catch).
- Policy-agnostic: today eligibility is an active staff membership at the school (P2-048a); if Chandra narrows it (pending), the route follows with no contract change.
- Current owner is included iff eligible. Empty list valid. No ordering/paging/filters guaranteed. Listing grants nothing.

## Schemas
- `EligibleExceptionOwnersResponse { eligibleOwners: EligibleExceptionOwner[] }`, additionalProperties false, may be empty.
- `EligibleExceptionOwner { userId: uuid, displayName: string|null, roles: StaffRole[] (unique) }`, additionalProperties false. No contact details.

## Tests
`npm test -w @rideguard/contracts`: exit 0, **95/95** (was 90; +5).
- Positive: populated list; empty list.
- Negative: item with `email`; item with role `guardian`.
- Contract check: route exists, GET only, operationId, params, no Idempotency-Key, 200 schema, 401/403 `ROLE_DENIED`/404 `NOT_FOUND`, role/same-function/policy-agnostic/current-owner/grants-nothing notes, exact item fields, owner route/resolve/retain unchanged.

## Backend notes (not edited)
- Route not implemented in cloud-api yet.
- Eligibility today: `staffRolesAtSchool` in `services/cloud-api/src/services/exceptionsService.ts` (called by `assignExceptionOwner`'s `assertEligible`): active (`deactivated_at` null) membership at the actor's school/tenant with ≥1 role in `STAFF_ROLES`. Build the list from the same predicate (ideally a shared function).
- It does not check `app_user.deactivated_at`; list and route must match whatever the route accepts.
- `displayName` from `app_user.display_name`, same source as `ownerName`.

## Files
- `packages/contracts/openapi/openapi.yaml`
- `packages/contracts/scripts/validate-schemas.mjs`
- `packages/contracts/fixtures/responses/eligible-owners.{response,empty.response,email.invalid,guardian-role.invalid}.json`
- `docs/architecture/RG016_SESSION_CLOSE_AND_RESOLUTIONS.md` (P2-048e section)
- `evidence/handoffs/TASK-P2-048e.md`
