# TASK-P2-122a — AUD-R retention proposal (Architect)

**Owner:** Architect. **Branch:** `task/P2-122a-audr-retention` from main `501fe3e2`.  
**Worktree:** `/workspace/rideguard-wt-architect-prop2`.  
**Local only:** no push, no remotes. **Proposal/docs only.** **No purge / no deletion of existing records.**

## Deliverable
- `docs/architecture/P2-122a_AUDR_RETENTION_PROPOSAL.md`

## Source
Chandra decision 3, 2026-11-07, as recorded by Coordinator: preserving audit history approved; no retention/auto-deletion until proposal (duration, access, delete/archive, scope) approved; do not purge existing audit records.

## Contents
Inventory of audit/history/secrets-adjacent tables at `501fe3e2`; P2-105 idempotency plaintext note; options + recommendations for duration, access, delete vs archive, scope; acceptance criteria; dependencies; estimates; exact Chandra questions Q-R1–Q-R6.

## Recommendation summary
- Preserve history; **no job until approved**.
- Intended durations: ~2 years audit/authorization history; ~30 days idempotency; shorter device health.
- Access/export: `school_admin` only for bulk export.
- Synthetic now: document only (no deletion); production intent archive-then-delete with legal hold.
- Scope: `audit_event` + listed authorization/safety/outbox/idempotency tables; not live aggregates.

## Conflicts with 2026-11-07 batch
None. Separates retention from refusal-write "AUD-R/Q-C".

## SHA
See `git log -1 --oneline` on this branch after commit `P2-122a:`.
