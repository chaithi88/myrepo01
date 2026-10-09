# Engineering handoff

Task ID: **TASK-P2-052** — commit existing P2-042f/g security re-check evidence (docs/evidence only)
Author: RG Security
Branch: `task/P2-052-security-recheck-evidence` off main `1a47a2f`
Worktree: `/workspace/rideguard-wt-security-p2052` (local only; no push / no PR)

## Reviewed tip

| Item | Value |
|------|-------|
| Reviewed commit | `4606f78fd2e166751f892e1154ba7a4ab8731056` (P2-042f + P2-042g) |
| Result | **PASS** |
| SEC-004 | **NOT closed** (untouched) |
| RG-016 | **NOT closed** |
| G1 | **No** |
| Scope | Synthetic / local only |

## What passed

- Obs e bypass is **closed** on sql.js and PGlite. The batch block keys on the `visit_disassociation` record. The approval check runs inside the resolve transaction. A duplicate batch gives `409 VISIT_ALREADY_BATCHED`. Transaction scoping is per request.
- `sql-prep.ts` rewrites only the SELECT column list, with no widening (3 of 19 role/permission statements change, all fixing a Postgres double alias).
- `userOakRcc` is not elevated; the cover user is `pickup_staff` only.

## Tests

| Run | Result |
|-----|--------|
| sql.js full suite | **294/294** |
| PGlite full suite | **294/294** |
| Focused | **42/42** |
| `tsc` | exit 0 |
| Independent probes | **29/29** on each driver |

## Still open

- Handoff and Enhanced reserve/commit still accept a disassociated visit (addressed in P2-048b).
- Case-owner assignment has no rule yet (P2-048b).
- Obs d (custody text in free-text fields) remains a reported residual.

## Latent issues (not blocking this PASS)

- A detached async job keeps the transaction scope after commit.
- On pg only, two simultaneous `VISIT_ALREADY_BATCHED` creates could race and return 500 (fails closed).
- Lock has no disassociation check.
- A plain resolve writes no audit event.
- Stage and lock don't check the updated row count.

## Evidence

`evidence/test-runs/2026-10-09-p2-042fg-security-recheck/`

Probes are evidence copies, not wired into the suite. See that folder's `README.md` for file → commit/driver mapping and re-run notes.

## Next owner

- **RG Coordinator:** Integrate this evidence branch. Do not close RG-016 or SEC-004. Later: ask Security to re-check P2-048b when it merges (disassociated-visit refusal at handoff / Enhanced reserve-commit; exception owner assignment; confirm `userOakRcc` not elevated).
