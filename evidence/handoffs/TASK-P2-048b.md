# TASK-P2-048b: disassociated-visit refusal + exception owner assignment (server)

Rules approved by Chandra 2:34 PM CT 2026-10-09, **local synthetic build only**. RG-016 open, SEC-004 open, G1 unchanged.

- Branch: `task/P2-048b-disassoc-owner` (worktree `/workspace/rideguard-wt-backend-p2048b`). Local only: not pushed, not merged.
- Parent: main `488df155b384cc33b53c85d446805a97ed5184d2` (P2-048a contracts merge; contains P2-042g 4606f78, P2-041d 1b9a963, P2-041e 68744c4). The branch was first cut from `1a47a2f`; it had no commits and was moved onto 488df15 before committing.
- Impl commit: `e8d52cf4cdbbc72ff159fdf04a1adc4b52f51bed`. This handoff is the next commit (tip).
- No migration. No schema change. Seed, roles of existing users, `userOakRcc`, apps/rcc untouched. Shared demo, ports, and the live DB not touched.

## 1. VISIT_DISASSOCIATED (409)

Implemented exactly at the three steps the P2-048a contract lists:

| Route | Where it is checked |
|---|---|
| `POST /v1/dismissals/{id}/handoff` (authorizeHandoff) | fail-fast before the transition, and again inside the write transaction before the `student_dismissal` UPDATE (`applyTransition` `guardInTx`) |
| `POST /v1/delegations/{id}/reserve-release` | fail-fast after the visit lookup, and again inside a new transaction wrapping the `release_reservation` INSERT |
| `POST /v1/delegations/{id}/commit-consumption` | inside the existing commit transaction, after the reservation/grant decision and before the delegation consume UPDATE. Catches a disassociation recorded after a successful reserve |

- Key: any `visit_disassociation` row for the visit in the school (`visitService.assertVisitNotDisassociated`), the same rule P2-042f uses for batching. Empty vehicle/family fields alone don't trigger it.
- A rejection writes nothing: no dismissal/handoff, reservation, or delegation change (state, version, `releaseCommitId`, expiry). The reservation lock is not released, consumed, or altered. No audit, outbox, idempotency record, or signal command. Tests snapshot all of these.
- Permissions and other semantics of these routes are unchanged.
- **Not added** to `confirm-physical-handoff` or `batches/{id}/lock`. The contract excludes both by name. Its "handoff" means `/dismissals/{id}/handoff` (authorizeHandoff) and is not ambiguous. A test records that confirm-physical-handoff is unchanged (open question 6).
- **Re-link limitation:** no approved re-link workflow exists. `POST /v1/visits/{id}/resolve` on a disassociated (queued) visit is 409 `INVALID_TRANSITION` (P2-042f), and no route ends a disassociation. A disassociated visit stays blocked **permanently** at handoff, reserve, and commit, as well as at batch create/stage/authorize-exit. There is no automatic re-link and no restored authorization.
- **Limitation:** a reservation made without `visitId` (it is optional in `ReserveReleaseRequest`) has no visit to check, so reserve and commit cannot apply the block to it.

## 2. POST /v1/exceptions/{exceptionId}/owner (assignExceptionOwner)

Aligned to the committed P2-048a OpenAPI and `exception-owner-assigned.payload.schema.json`.

- Request: `{expectedVersion, ownerUserId, reason}`. Unknown keys are 422 `VALIDATION`. `Idempotency-Key` is required: missing is 400 `IDEMPOTENCY_KEY_MISSING`, a replay returns the stored response, and a different body is 409 `IDEMPOTENCY_CONFLICT`.
- Roles: route `EXCEPTION_OWNER_ASSIGN_ROLES = [school_admin, exception_operator]`. Anyone else (rcc_operator, pickup_staff, classroom_staff, guardian) gets 403 `ROLE_DENIED`. An unknown or other-school case is 404 `NOT_FOUND`.
- Owner eligibility: an active (non-deactivated) membership at the case's school/tenant holding at least one existing staff role. This is the same staff set create uses for `ownerUserId`. Otherwise 422 `OWNER_NOT_ELIGIBLE`; this covers other-school staff, an inactive membership, guardian-only users, and unknown users.
- 409 `VERSION_REQUIRED` (omitted/null), 409 `STALE_VERSION`. 422 `REASON_REQUIRED` (missing, blank, or non-string). 422 `VALIDATION` (non-uuid owner, non-integer version).
- Success, all in one transaction (re-reads the case, re-checks version and eligibility): sets `owner_user_id`, bumps `version`, writes audit `exception_owner_assign` (`entity_type exception_case`, actor, `reason`, `recorded_at`, `before_state` = previous owner user id or null, `after_state` = new owner user id), and writes outbox `exception.owner_assigned` with exactly the schema fields (`sessionId` uuid|null, never `''`).
- 200 `{exception, assignment, audit}`. The assignment has `previousOwnerUserId`, `newOwnerUserId`, `actorId`, `assignedAt`, `reason`, and `grantsRoles` / `grantsReleaseAuthority` / `permitsSelfSecondaryApproval` all `false`. The test validates it against `AssignExceptionOwnerResponse`, and validates the event payload against the committed event schema (session and no-session).
- Separation is unchanged: the approve and resolve gates read the current owner. A new owner gets 403 `SELF_APPROVAL_FORBIDDEN` when approving their own case. An approval whose approver becomes owner stops counting at resolve (409 `SECONDARY_APPROVAL_INVALID`) and counts again if ownership moves back. `RESOLVER_IS_APPROVER` stays intact.
- A2: an unowned unresolved case blocks close (`ACKNOWLEDGEMENT_INCOMPLETE`, "needs a named owner"). After this route assigns an owner, close passes that check, and the case stays unresolved.

## Architect's six open questions (TASK-P2-048a.md)

All six were seen in `evidence/handoffs/TASK-P2-048a.md` ("Open questions (not encoded)"). None is implemented as new behavior:

1. Assignment on a resolved case: no special case. The route has no resolved check and no `ALREADY_RESOLVED` code, so a resolved case's owner can be changed (version bump + audit), and the status stays `resolved`. Rejecting it would be new behavior. **Needs a decision.**
2. Reassigning to the current owner: no special case. It succeeds as a normal assignment (version bump, audit, event).
3. Notifications: none added.
4. Owner at create: unchanged (create's existing `ownerUserId` and `in_progress` rule untouched). Assignment does **not** change case status. An `open` case stays `open`.
5. Pending B1 approvals on reassignment: not invalidated. Only the existing current-owner separation applies (tested).
6. confirm-physical-handoff: no rejection added (tested).

## Codes and names

`VISIT_DISASSOCIATED`, `ROLE_DENIED`, `NOT_FOUND`, `OWNER_NOT_ELIGIBLE`, `VERSION_REQUIRED`, `STALE_VERSION`, `REASON_REQUIRED`, `VALIDATION`, `IDEMPOTENCY_KEY_MISSING`, `IDEMPOTENCY_CONFLICT`. Audit action `exception_owner_assign`. Event `exception.owner_assigned`. All match P2-048a; nothing is left to reconcile.

Known gap (pre-existing; P2-048a "envelope schema unchanged"): `event-envelope.schema.json` `sessionId` is a non-null string, but the payload allows null.

## Tests (evidence/test-runs/2026-10-09-p2-048b/)

- `services/cloud-api` `npm test` (sql.js): **334/334** (`cloud-api-sqljs.txt`)
- `CLOUD_DB_DRIVER=pglite npm test`: **334/334** (`cloud-api-pglite.txt`)
- New file `test/disassoc-owner-p2-048b.test.ts`: 20 tests per driver (40 total). The parent had 294.
- `tsc --noEmit` (cloud-api): exit 0 (`tsc-noemit.txt`)
- `npm test -w @rideguard/contracts`: **70/70** (`contracts.txt`)
- `npx vitest run realapi --root apps/rcc`: **12/12** (`rcc-realapi.txt`). apps/rcc not changed.
