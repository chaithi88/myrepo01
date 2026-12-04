# TASK-P2-131c Backend — visit exit, batch begin-clearing, batch close

Date: 2026-12-03 America/Chicago (UTC-6)
Branch: `task/P2-131bc-dispositions-exit-close`
Implemented with P2-131b on the same branch (routes tip `50f13fc9`; final tip in SUMMARY.txt).
Local merge into main: **not done** (see 131b handoff / SUMMARY).

## Contract

rcc_operator visit exit (`pickup_resolved` → `exited`) and batch begin-clearing / close
as contracted. Refuse while any student is non-final (`BATCH_UNRESOLVED`).
Batch close requires every visit exited or cancelled plus `physicalExitConfirmed`
(`EXIT_NOT_CONFIRMED` when the flag is not true; `RECONCILIATION_INCOMPLETE` when a visit
is still open). Close never exits visits, never writes `signal_command`, and never changes
student dismissal state. Session close/reopen is unchanged (school_admin only via
`SESSION_CLOSE_ROLES`; RCC still `403 ROLE_DENIED`).

Visit create on a reopened session remains `SESSION_NOT_ACTIVE` (not in this contract).
No contract edits. No Architect question.

## Coverage (all 3 drivers)

`services/cloud-api/test/p2-131bc-dispositions-exit-close.test.ts` (11 tests × 3 drivers = 33/33 after merging main):

- Visit exit, begin-clearing, batch close; no signal writes; refusals
- Full session lifecycle through APIs only: start, mix of car / absent / bus / walker,
  batch close, session close, reopen unchanged
- Explicit `BATCH_UNRESOLVED` on visit exit and begin-clearing after a SQL revert of a
  student to a non-final state post authorize-exit (authorize-exit already requires
  dispositions resolved, so a clean API-only path cannot reach this after a happy authorize)
- `RECONCILIATION_INCOMPLETE` when a visit is forced back to `pickup_resolved` after clearing
- Session close still admin-only
- R-RAW-2 pins present for session.started (incl. rosterRowsProvisioned) and the five new
  actions; live after_state keys ⊆ pin
- pg races (tallies 1/1): same-student mark-absent, disposition vs visit bind, double visit
  exit, double batch close, begin-clearing vs late disposition

Invalid / duplicate / stale / concurrent / school and role isolation / held refusal /
vehicle-field 422 / METHOD_MISMATCH and no-plan / no-release / no-hold-clear / audit
completeness are covered in the Q1 and success tests of the same file (and the 131c lifecycle).

## Verification

Full sql.js+PGlite cloud-api suite 1606/1605/0/1, domain 25/25, device-adapters 19/19,
contracts 285/0 after P2-131a3 merge, Security unmodified regressions as in SUMMARY
(known-open unchanged; new start-row / site-count collisions listed separately).
Targeted 3-driver re-run after merging main: 11/11/0 each driver, races 1/1.
