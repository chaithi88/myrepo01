# TASK-P2-131c5 — Backend: P2-131a10 §17.3 confirm-physical terminal check on the bound visit

- Branch `task/P2-131c5-confirm-physical-terminal`, worktree `/workspace/rideguard-wt-backend-P2-131c5`, from `72a78f52`. Local only; not pushed; not merged.
- Sat 2026-12-12, America/Chicago (CST). Evidence: `evidence/test-runs/2026-12-12-P2-131c5-backend/SUMMARY.txt`.

## Change
`services/cloud-api/src/services/dismissalService.ts`, `confirmPhysicalHandoff`: the early guard condition is now `if (row.visit_id)`, so it no longer requires a matching `release_commit_id`. The comment now says "the visit the row is bound to". The guard stays after `getDismissalScoped` and before `assertStudentAvailable`. The in-tx guard is unchanged. Nothing else changed.

## Tests
New `services/cloud-api/test/p2-131c5-confirm-physical-terminal.test.ts`, run on sql.js, PGlite and pg:
- Standard and Enhanced: bound visit, mark-absent, cancel `all_students_non_car`, then confirm-physical with a random commit, another uuid, and a stale version. Each gives 409 `INVALID_TRANSITION` "Visit is cancelled" with zero writes across all write tables.
- §17.4.3 fixture: bound, ready, no commit → 409 INVALID_TRANSITION, not RELEASE_COMMIT_MISMATCH.
- §17.4.5: an unbound absent row keeps STUDENT_UNAVAILABLE; an unbound available row keeps RELEASE_COMMIT_MISMATCH.
- §17.4.6: unknown dismissal → 404; a live Standard confirm → 200, and its replay → 200.
- bus/walker variants: declared skipped as unreachable (schema CHECK, see below).

## Results
- QA P2-131q: 101/0/14/25 before and after. The a8 revert fixture failures are already fixed on this base.
- Canonical 123/123. Full cloud-api: 1692 tests (1683 pass, 9 skip) on sql.js+PGlite; 2145 tests (2132 pass, 13 skip) with pg.
- contracts 321/0. Probes green except the pre-existing lazy-expiry BAD(4).

## Questions (separate from defects)
1. **bus/walker on a bound cancelled visit is unreachable.** The schema CHECK `other_method IS NULL OR visit_id IS NULL` (migration 0020, Q-A5) forbids a bound `dismissed_other_method` row. dismiss-other-method refuses a bound row with METHOD_MISMATCH. The brief and §17.4.1 ask for "dismiss-other-method (bus/walker) instead of mark-absent"; those cells are declared skipped with this reason. Please confirm.
2. **QA catalog:** `Q131q-13.2.1-confirmPhysicalHandoff-cancelled` and `Q131q-15.5.1-std-confirmPhysicalHandoff-cancelled` are still not-run in QA's unmodified suite, although §17.5 makes them runnable. This is QA's delta.
3. Local main has moved to `8aecbb9c` (QA a9). This branch is based on `72a78f52` as instructed and does not include a9.
