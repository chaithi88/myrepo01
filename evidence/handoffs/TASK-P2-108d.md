# TASK-P2-108d handoff (QA)

- **Branch:** `task/P2-108d-delta` (local only). The HEAD SHA is in the final report and in `git log`.
- **Official target:** main **66775d3** (d8a7a17 + Backend P2-110). It was merged into the branch as normal merge commit f4591ec, after verifying that 66775d3 contains d8a7a17.
- **Results gathered before the retarget** are kept and labeled d8a7a17: `item1-suites-d8a7a17/` and the item-5 commit e766241.
- **Evidence:** `evidence/test-runs/2026-10-30-p2-108d/SUMMARY.md` has the per-item table, commands, CT times, DBs and findings.

## Status
- All 10 items plus the P2-108 black-box rerun passed on 66775d3. **0 failures.** The only skip is J4.19 (unchanged, OPEN-RETAIN-HELD, awaiting Chandra).
- **Findings for Coordinator:**
  - F1, the copy wording: the literal "link shown only once" is absent; the semantic requirement passes.
  - F2, info: the replay status is 201.
- **The new QA tests** under `tests/acceptance/p2-108d/` can be reused:
  - `delegation-create-concurrency.test.ts`. With `P2108D_API_ROOT` pointed at a pre-fix tree, it fails, as the negative control showed.
  - `delegation-replay-journey.test.ts`
  - `parent-replay-browser.mts`
  - `run-inproc.sh`
- **QA redaction is in the harness paths only.** `evidence-check.sh` has 4 new token patterns. The scan runs before PG teardown with the password pattern active.
- **Demo:** untouched. PIDs are identical before and after.
