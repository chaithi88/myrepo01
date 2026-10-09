# TASK-P2-048h (RCC): owner picker bound to the eligible-owner list

- Base: main d47c967 (P2-048c merged as cc8e1f1; 9e6d41f is an ancestor)
- Branch: task/P2-048h-rcc-eligible-owners (worktree /workspace/rideguard-wt-rcc-p2048h), local only, not pushed
- Impl commit: 8e7affe. This handoff/evidence is in the next commit.
- Scope: apps/rcc, RCC tests, and evidence only. No service, package, OpenAPI, or seed edits.

## Contract bound (P2-048f, OpenAPI operationId `listEligibleExceptionOwners`)

`GET /v1/exceptions/{exceptionId}/eligible-owners`
- Roles: school_admin or exception_operator at the case's school. Other roles get 403 `ROLE_DENIED`. An unknown or other-school case gets 404 `NOT_FOUND`. Unauthenticated gets 401.
- It uses the same eligibility function as `POST /v1/exceptions/{id}/owner`, so they agree unless eligibility changes between calls. It is policy-agnostic, and the current owner is listed if and only if eligible.
- `eligibleOwners: []` is valid, and the RCC shows it as empty rather than inventing an owner.
- Read-only: no audit row, no event, no Idempotency-Key. Being listed grants nothing.
- `EligibleExceptionOwnersResponse { eligibleOwners: EligibleExceptionOwner[] }`: required, additionalProperties false, may be empty, order not guaranteed.
- `EligibleExceptionOwner { userId: uuid, displayName: string|null, roles: StaffRole[] (uniqueItems) }`: additionalProperties false. No ordering, paging, or filters are guaranteed.

RCC binding: `CloudApiClient.listEligibleOwners(exceptionId)` sends GET with signed-synthetic Bearer and X-School-Id. It sends no Idempotency-Key and no token in the query. Types are `EligibleExceptionOwnerDto` and `EligibleExceptionOwnersResponse` in `src/api/types.ts`.

## Behaviour
- **Picker:** shows exactly the returned list in the order returned. Each entry shows `displayName` (a null name shows "(no display name) <id>") and its `roles`. The select offers the same entries in the same order. There is no client-side filtering, adding, or reordering. The current owner stays visible, and the planner still blocks re-assigning them (ALREADY_OWNER).
- **Who fetches:** only school_admin and exception_operator, and only for server cases (`shouldFetchEligibleOwners`). rcc_operator and everyone else never call the route and see the owner read-only.
- **Self-only path removed:** choices no longer come from `/v1/me` (`ownerChoicesFromMe` and `STAFF_READ_GAP` are deleted).
- **Empty list:** the panel shows "No eligible owners were returned by the server for this case, so nothing can be assigned. The RCC does not add anyone itself." There is no select, and Assign stays disabled (planner code `NO_ELIGIBLE_OWNERS`). The signed-in user is never added.
- **Not loaded yet:** the panel shows a loading line and Assign stays blocked (`OWNERS_NOT_LOADED`).
- **Errors:**
  - 404 → "NOT_FOUND: … The case was not found in this school (unknown id or another school). This is not an empty owner list."
  - 403 → "ROLE_DENIED: … Only school_admin or exception_operator can read eligible owners."
  - In both cases the code is visible and nothing is assignable.
- **Refetch:** the list is re-read after a successful assign, after STALE_VERSION, and after OWNER_NOT_ELIGIBLE. The last one is an addition: the contract says eligibility can change between calls.
- **Unchanged:**
  - free-text reason: required, helper text "Operational reason only, no custody details", no max length, sent as typed;
  - idempotency key per attempt;
  - expectedVersion / STALE_VERSION / VERSION_REQUIRED, OWNER_NOT_ELIGIBLE, REASON_REQUIRED;
  - the ownership-grants-nothing note;
  - VISIT_DISASSOCIATED handoff handling.

## Tests
- Total 200, all passing: 32 real-API and 168 mocked.
- Real-API files: p2044 12, p2048c 9, p2048h 11 (new). p2048c now takes its choices from the eligible-owner list.

| Code / behaviour | Real API | Mocked |
|---|---|---|
| 200 list; school_admin and exception_operator; UI choices == server list (userId, displayName, roles, order) | yes | yes (unsorted list, null name) |
| Contract shape (keys, uniqueItems); read writes no audit row | yes | - |
| 403 ROLE_DENIED for rcc_operator (test-only raw GET); RCC never calls it | yes (gate + raw 403) | yes (hook harness: no request made) |
| 404 NOT_FOUND for another school's case, an unknown id, and a malformed id; "not an empty list" | yes | yes (text) |
| 401 unauthenticated (test-only) | yes | - |
| Empty list → NO_ELIGIBLE_OWNERS, no select, nobody added | no (unreachable, see below) | yes |
| null displayName label | no (app_user.display_name is NOT NULL) | yes |
| Assign someone from the list → 200, then re-read | yes | yes (hook: POST body, then refetch) |
| Signed-in user not offered when absent from list | yes (planner with list minus self → OWNER_NOT_OFFERED) | yes (hook: signed-in actor absent from stub list, not rendered) |
| Eligibility changes between reads → drops off, OWNER_NOT_OFFERED, raw POST 422 OWNER_NOT_ELIGIBLE | yes | - |
| Refetch after STALE_VERSION | 409 code real (p2048c) | yes (hook) |
| REASON_REQUIRED, VERSION_REQUIRED, IDEMPOTENCY_CONFLICT, VISIT_DISASSOCIATED | yes (p2048c) | yes |

**Why the empty list is mocked only:** only an active school_admin or exception_operator at the case's school can read the list. Both are staff roles, so the caller always passes the server's eligibility check and appears on the list. A deactivated caller gets 401 before the list is built. Producing `[]` over HTTP would need a server or seed change, which is out of scope.

Evidence: `evidence/test-runs/2026-10-09-p2-048h-rcc-eligible-owners/` (tsc.txt, build.txt, test.txt, realapi.txt, SUMMARY.md).

## Confirmations
- Local only: not pushed, no cloud agent, ports 4000/5173 untouched (ephemeral port only).
- Edits are limited to apps/rcc, RCC tests, and evidence. No services, packages, OpenAPI, or seed edits, and no permissions widened.
- Not added or touched:
  - no guardian routes;
  - no userOakRcc change;
  - no role switcher, narrative field, registry, or re-link;
  - screens never send exception resolve.
- Never called: `POST /v1/delegations/{id}/revoke`, `POST /v1/pickup-plans/{studentId}/change-requests`.
- RG-016 and SEC-004 remain open.
- Git: no amend, rebase, or destructive git steps.

## Follow-ups
- Real-API empty-list coverage needs a server-side test hook or a contract change; not done here.
- The contract does not guarantee order. The RCC shows server order (currently by userId); a display sort would need a product decision.
