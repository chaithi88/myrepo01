# TASK-P2-105b — NF-15 delegation claimToken stored in idempotency_record (Backend)

Branch `task/P2-105-invitation-token-idempotency` (worktree `/workspace/rideguard-wt-backend-p2105`), on top of the Step A tip
`42594c7` (P2-105 `4dac2df` + REBASE-READY). Local only.

## Gate: PASS (no consumer depends on replaying the token)
- `apps/parent-web/src/api/cloudClient.ts:191-213`: `createDelegation` sends a fresh `newIdempotencyKey('deleg-create')` (:41-46) and doesn't retry.
- `apps/parent-web/src/components/DelegationPanel.tsx:74-75`: uses `claimToken` from the first 201. The list re-display (:204) reads
  `d.claimToken ?? d.demoClaimToken` from GET /v1/delegations, which never carries a token (only the seeded Jordan token is attached
  client-side, `cloudClient.ts:176-185`). So a created pass is only re-displayed during that session, from the first 201.
- `apps/parent-mobile`: no delegation create flow. `apps/delegate-web`: claim comes from the `/d/{claimToken}` URL, never from POST /v1/delegations.
- `packages/*`: no caller. E2E/acceptance (`tests/e2e/specs/p2-035`, `p2-085`, `tests/e2e-journeys/p2-091/lib/common.ts:176-178`,
  `tests/acceptance/p2-054`, `p2-085`) all read the token from the first 201 and never replay the key.

## Commits
| SHA | What |
|---|---|
| `e4edf1f` | Failing-first tests `test/delegation-claim-token-idempotency-p2-105b.test.ts` (sqljs/PGlite/TCP pg) + pre-fix run (3/9 pass) |
| `11cdfd0` | Fix: `delegationService.delegationIdempotencyBody` strips `claimToken` before `completeIdempotent` (`register.ts` POST /v1/delegations) |
| `8902cf5` | Cleanup `src/db/cleanup/stripDelegationClaimTokens.ts` + `src/scripts/strip-invitation-accept-token.ts` now does both routes; 3-driver test |
| evidence commit | `evidence/test-runs/2026-10-30-p2-105b/` + this handoff |

The first 201 still returns `claimToken` (and `claimExpiresAt`). A same-key replay returns 201 with the same delegation, without
`claimToken` (`claimExpiresAt` is kept, not secret). The cleanup is dry run by default; `--apply` runs one UPDATE per route, is idempotent,
and removes only that key. Never run it on the demo or a real DB without operator approval.

## Results
See `evidence/test-runs/2026-10-30-p2-105b/SUMMARY.txt`. Pre-fix 3/9 → post-fix 9/9 (+3/3 cleanup) across 3 drivers; focused 62/62 +
P2-094 delegation on pg 19/19; full sql.js 1061/0/1 skip; full PGlite 1061/0/1 skip; tsc 0; contracts 206/0.

## Contract wording needed (Architect; contract NOT edited)
`openapi.yaml` `Delegation.claimToken` (~:4937-4939) currently says "One-time plaintext claim token returned only on create (hash stored)".
Proposed: "**Secret.** One-time plaintext claim token. Returned only in the first 201 of createDelegation (POST /delegations). An
Idempotency-Key replay of that create returns the same delegation **without** claimToken (claimExpiresAt is still present). It is
never in GET /delegations or GET /delegations/{id}, and the server stores only its hash. Clients must keep it from the first response;
it can't be recovered by replaying the create." Same alignment is needed for `acceptToken` (~:5237-5243), which still says it is
returned "including an Idempotency-Key replay of that create". That has been false since P2-105 `31c8bf7`.
