# TASK-P2-048d: past-owner approval separation (Security NEW-1, high priority)

RG-016 open, SEC-004 open, G1 unchanged. No new policy.

- Branch: `task/P2-048d-past-owner-approval` (worktree `/workspace/rideguard-wt-backend-p2048d`). Local only: not pushed, not merged.
- Parent: main `712e9b45ac107733ba5f9dec8e800d3337026493`.
- Impl commit: `acfd45e712f4b6ea7e3c9c8ffd7c2aa795f01a08`. This handoff is the next commit (tip).
- No migration, no schema change, no new codes. Seed, roles, `userOakRcc`, and `apps/rcc` untouched. Shared demo, ports, and live DB not touched. P2-050b worktree/branch not touched.

## Defect

An exception_operator who owned a case could reassign it (`POST /v1/exceptions/:id/owner`) and then approve its secondary review (`POST /v1/exceptions/:id/secondary-approvals`), because separation only excluded the **current** owner (`separationIds`, exceptionsService.ts ~1230).

## Fix (services/cloud-api/src/services/exceptionsService.ts)

`separationIds` is now async and adds `ownersSinceProposal(...)`: everyone who owned the case at the time the current proposal was created or at any time after.

- Source: `audit_event` rows `action = 'exception_owner_assign'` for the case (`before_state` = previous owner, `after_state` = new owner), plus the current `owner_user_id`.
- Ordering: by case version. The proposal's audit row (`exception_resolution_proposal.audit_id`) and each owner-assign audit row carry the `state_version` they produced; both writes bump the case version under an expectedVersion check, so ordering is exact with no timestamp ties. Fallback for legacy rows with no `state_version`: compare `recorded_at` vs the proposal `created_at`; a tie or unparseable time counts as at/after the proposal (conservative).
- Owner at proposal time: `after_state` of the last assignment before the proposal; if none preceded it, the create-time owner (`before_state` of the first assignment, or the current owner when no assignment audit exists).
- Owners after the proposal: `before_state` and `after_state` of every assignment at/after the proposal, plus the current owner.

Where it applies (all existing call sites of `separationIds`):

| Point | Behavior |
|---|---|
| Approval (`createSecondaryApproval`) pre-check | 403 `SELF_APPROVAL_FORBIDDEN` (still before `ROLE_DENIED` / 409 `NO_ELIGIBLE_REVIEWER`); message names the past-owner reason |
| Approval, **inside** the write transaction | new re-check against a re-read case and the current proposal, before any write; 403 `SELF_APPROVAL_FORBIDDEN`, rolls back |
| Resolve gate (`assertSecondaryApprovalGate`, already inside the resolve transaction since P2-042f) | approvals by a past owner are not independent: 409 `SECONDARY_APPROVAL_INVALID` (same as the existing current-owner behavior) |
| Read `GET /v1/exceptions/:id/secondary-review` | `reviewerStillEligible` / `approvedForCurrentRevision` use the same set (no shape change) |

Unchanged: roles that may approve, proposer/creator/resolver separation, `RESOLVER_IS_APPROVER`, approval rows are not invalidated (`valid` stays 1; they just don't count), owner assignment itself.

## Edge-case decisions

1. Owner at proposal time who reassigned before approving: 403 (Security repro).
2. Approver approves, later becomes owner, ownership moves to someone else: still `SECONDARY_APPROVAL_INVALID` at resolve. A **new** independent approval is required.
3. Owned only **before** the current proposal was created, never after: allowed.
4. A new proposal resets the window (past owners of an earlier proposal's window may approve the new one if they did not own at/after its creation). Current owner always forbidden.
5. Legacy: create-time owner with no assignment audit is treated as owner from case creation. Rows without `state_version` fall back to timestamps, ties counted against the approver.
6. Security's repro is interpreted as own → (proposal exists) → reassign → approve. If an owner reassigns **before** any proposal and a proposal is created later, that person is a pre-proposal-only owner and may approve, per the rule "at the time the proposal was created or after".
7. A past owner acting as **resolver** is not restricted (no such rule; resolver separation unchanged).

## Changed existing test

`test/disassoc-owner-p2-048b.test.ts` "an approval stops counting at resolve when its approver becomes the owner..." asserted that the approval **counts again** after ownership is handed back. That is the NEW-1 behavior, so it now asserts 409 `SECONDARY_APPROVAL_INVALID` after hand-back, then gets fresh approvals (RESOLVER then ADMIN), keeps the 403 `RESOLVER_IS_APPROVER` check, and resolves 200.

## Tests (evidence/test-runs/2026-10-09-p2-048d/)

New file `test/past-owner-approval-p2-048d.test.ts`, 8 tests × 2 drivers (sql.js + PGlite in-memory), test-local synthetic identities `...3334d4801-08`:
Security repro (403, case/approval/audit/outbox snapshot unchanged); owner-at-proposal from history (403); legacy create-time owner (403); approve → become owner → move away (resolve gate `SECONDARY_APPROVAL_INVALID`, read shows `reviewerStillEligible:false`); pre-proposal-only owners approve (201); new proposal resets window; timestamp fallback; proposer/creator/owner/`userOakRcc` separation and `RESOLVER_IS_APPROVER` unchanged.

- `services/cloud-api` `npm test` (sql.js): **350/350** (`cloud-api-sqljs.txt`; was 334 + 16 new)
- `CLOUD_DB_DRIVER=pglite npm test`: **350/350** (`cloud-api-pglite.txt`)
- `tsc --noEmit` (cloud-api): clean (`cloud-api-tsc.txt`)
- `packages/contracts` `npm test`: 90 passed, 0 failed (`contracts.txt`)
- `npx vitest run realapi --root apps/rcc`: 12/12 (`rcc-realapi.txt`), apps/rcc unchanged
- New tests against the unfixed base service: 12 of 16 fail (`prefix-repro-against-base.txt`), confirming they reproduce NEW-1.
