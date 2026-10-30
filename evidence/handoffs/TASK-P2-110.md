# TASK-P2-110: atomic, idempotent createDelegation (+ P2-107 follow-ups)

**Branch:** `task/P2-110-delegation-create-atomic`, from main `3d90f9a`. Local only, not pushed or merged.
Main is now `d8a7a17`. It has no cloud-api, packages or database changes, and the merge-tree is clean.

**Commits:**
- `50ce607`: tests + pre-fix runs
- `f432823`: fix (a)+(b)
- `383e3e4`: fix (c)
- `9e60a2d`: post-fix run
- then the evidence commit

Full numbers are in `evidence/test-runs/2026-10-30-p2-110/SUMMARY.txt`.

| Item | Pre-fix: sqljs / PGlite / TCP pg | Post-fix |
|---|---|---|
| (a) same-key concurrent create | Forced interleave: 201 + **500**, 2 delegations + 2 claims on all three drivers (different body: **500**, should be 409). Real concurrency on pg: **12/24** rounds 500 with 2 delegations (in-process drivers serialize: 0/12) | One delegation + one claim; the other request gets a 201 replay (same id, no claimToken) or 409 IDEMPOTENCY_KEY_REUSE; 0 5xx (pg 24 rounds) |
| (b) failure between the delegation and claim inserts | **Orphan delegation** with no claim on all three; a retry creates a second delegation | Nothing persisted; the retry creates exactly 1 + 1 |
| (c) unique violation on the approve winner's own relationship insert | 409 VERSION_CONFLICT **"expected version 1 but invitation is at 1"** on all three (no 5xx reproduced) | The same 409 VERSION_CONFLICT with an accurate message |
| (d) accept after a version-only bump | 409 INVITATION_NOT_OPEN "Invitation state is pending_school_approval" (INFO) | Unchanged (report only) |

**Change summary:**
- `idempotency.ts`: new `createIdempotentInTx`. It runs the create plus `INSERT idempotency_record … ON CONFLICT DO NOTHING` in one transaction. The loser rolls back, then the stored record decides the answer: replay or 409 IDEMPOTENCY_KEY_REUSE.
- `register.ts`: the delegation route uses it. The stored body is still `delegationIdempotencyBody`, so the P2-105b strip holds.
- `delegationService.createDelegation`: its writes are in `db.transaction`.
- `guardianService.throwLostInvitationTransition`: gets an honest message when the invitation is unchanged.
- No new error codes, no contract, migration, role or auth changes, no partial unique index. claimToken is still returned only by the first 201.

**Runs (src `9e60a2d`):**
- Focused pg: 54 + 12 + 13 + 6, all pass.
- Full sql.js: 1097 pass, 1 pre-existing skip, 0 fail.
- Full PGlite: 1097 pass, 1 pre-existing skip, 0 fail.
- tsc: 0 errors.
- Contracts: 213 pass.

**Notes for the reviewer:**
- The (c) probe on pg commits the conflicting relationship row through a separate `pg` client, on the throwaway DB only.
- The in-process drivers can only show (a) through forced interleaving.
