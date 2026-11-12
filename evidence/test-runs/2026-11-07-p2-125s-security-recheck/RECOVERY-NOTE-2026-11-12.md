# Recovery note — box reboot Thu 2026-11-12 ~14:50 CT (written 17:0x CT)

This commit (`partial, recovered after reboot`) preserves 21 uncommitted files + ignored (*.log) logs that the previous P2-125s run left in the worktree.

**Status of the contents: UNVERIFIED DRAFT — NOT a PASS.** They were produced by a run that was cut off (box reboot) before the handoff was finished; pg runs referenced a throwaway pg (55890/55891) that no longer exists, and no run of this recovered state has been re-executed yet.
Known gaps in the recovered material (all to be redone/extended in the resumed run):
- probes/ copies are duplicates of tests/security/*.mts, kept for evidence; control/ holds only the main-probe control logs (sql.js/PGlite/pg), not control runs of races/E-matrix/strand/regression.
- race probes ran pg at 24x2/12x3 once and lock stress at 48 rounds (< 150 required).
- NEW-STRAND-HOLD.md / migration/0019-analysis.md are drafts.
- `pg-guard-*.jsonl` guard logs are valid as masked records of the pre-reboot pg runs but the pg instances are gone.
Nothing here closes any finding. RG-016 and SEC-004 stay OPEN.
