# TASK-P2-054: QA API verification of P2-048b (VISIT_DISASSOCIATED at handoff/reserve/commit; exception owner assign)

- Product commit tested: **`a505fece8634a7dff10830d40f7bece8bb8f161c`** (main). 66 timestamped rev-parse lines, all a505fec; no product diff. `b147876` is an ancestor.
- Branch `task/P2-054-qa-p2048b-api`, worktree `/workspace/rideguard-wt-qa-p2054`. Local commits only: no push, no merge.
- Drivers: sql.js, PGlite (in-memory), and real TCP Postgres 18.4 on a disposable 127.0.0.1:55449 cluster (deleted afterwards; logs kept). The demo on 5432 / `rideguard_cloud` and ports 4000/4100/3002/5173 were untouched.

## Result
- New `tests/acceptance/p2-054/p2048b-api.test.ts`: **24/24 on each of sql.js, PGlite and TCP pg.**
  - A: VISIT_DISASSOCIATED at handoff, at reserve, and for reserve → disassociate → commit. Full before/after snapshots are identical; no re-link; no signal command.
  - B: owner roles, 404, 422, version, reason, validation, audit, event, idempotency, reassign.
  - B-close: an ownerless case can now be closed after assignment.
  - C: ownership grants no self-approval.
- Regression (fail 0, skip 0):
  - closure-matrix 31/31 ×3; disassociation-bypass 7/7 ×3; pg-path-cases 3/3 ×3.
  - parent-enhanced 24/24 on sql.js and TCP pg.
  - cancel 8/8 ×3, classroom 5/5 ×3 + teacher filter 16/16, membership 8/8 + 3/3 ×3.
  - cloud-api 334/334 on sql.js and PGlite; exploratory per-file TCP pg 171/171 over 21 files that use pg.
  - contracts 90/90; guard self-tests 11/11 and 10/10.
- Failures: none.
- Observations for owners: O1 Enhanced reserve with `visitId: null` succeeds for a student whose visit is disassociated (Architect/Security). O2 the 403 code for no-membership callers is CROSS_SCHOOL_DENIED (Architect). O3 reassign-to-current-owner bumps the version (open question 2).
- Re-classified from P2-045: owner assignment and handoff/reserve/commit VISIT_DISASSOCIATED are now **passed**. Still unfinished or not-run: staff picker (RCC P2-048c), the unreachable resolve-gate codes, visit exit via the API, and confirm-physical-handoff (open question 6).
- RG-016 and SEC-004 open. G1 not expanded. userOakRcc not elevated. No product code changed.

Evidence: `evidence/test-runs/2026-10-09-p2-054/` (SUMMARY.md, COMMANDS.md, logs/, scripts/run-all.sh).
