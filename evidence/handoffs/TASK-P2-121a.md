# TASK-P2-121a — RG-016 next-wave proposal (Architect)

**Owner:** Architect. **Branch:** `task/P2-121a-rg016-next-wave` from main `501fe3e2`.  
**Worktree:** `/workspace/rideguard-wt-architect-prop` (fresh; `/workspace/rideguard-wt-architect` was dirty).  
**Local only:** no push, no remotes. **Proposal/docs only** — no contracts, product code, migrations, or other agents' files.

## Deliverable
- `docs/architecture/P2-121a_RG016_NEXT_WAVE_PROPOSAL.md`

## Scope covered (Chandra decision 9, 2026-11-07, as recorded by Coordinator)
Bus/walker dismissal, absent disposition, visit exit, batch closure, indoor displays — each with current state at `501fe3e2` (code file:line + matrix rows), proposed permissions, workflow rules, sketched (non-contract) API/events, acceptance criteria, dependencies (incl. P2-120a / decision 15), estimates, and Chandra questions with recommendations.

## Binding constraints respected
- Decision 15: one active session/date; absent & dismissed_other_method non-vehicle but block car; closed-session releases count.
- PRD-009.3: bus/walker must not borrow vehicle identification.
- RG-016 stays OPEN; no implementation until approved.

## Open questions for Chandra (see proposal §5)
Q-BW1, Q-BW2, Q-BW3, Q-AB1, Q-AB2, Q-VX1, Q-ID1, Q-ID2.

## Conflicts with 2026-11-07 batch
None found (proposal §6).

## SHA
See `git log -1 --oneline` on this branch after commit `P2-121a:`.
