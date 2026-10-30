# P2-112s: independent security recheck of b2e01c1f (Backend P2-112b), synthetic and local only

- Worktree: /workspace/rideguard-wt-security-p2112s, branch task/P2-112s-security-recheck. The product equals b2e01c1f; commits are evidence-only.
- Control: /workspace/rideguard-wt-security-p2111s, whose product equals efce4fd.
- Runner: `run.sh <driver> <b2e01c1f|efce4fd> [suffix]`, run sequentially.
- pg: throwaway TCP pg on 127.0.0.1:55883 (pg-setup.sh, pg-env.sh, pg-teardown.sh), using a private /tmp copy of the binaries. The manifest was unchanged.
- Files:
  - `probe-p2112s.test.mts`: NF-17 cases, OBS-7/8 (O), malformed visitId (F).
  - `probe-p2112s-case.test.mts`: case-variant matrix, parametrised by `PROBE_CASE_EXPECT=claim|reject422`. For the P2-112c recheck, add the tree to run.sh and run `PROBES=p2112s-case PROBE_CASE_EXPECT=reject422 bash run.sh <driver> <sha>`.
  - `case-table.md`: per-case results and root cause.
  - `diff-efce4fd-b2e01c1f.md`: step 0.
  - `PORTING.md`: probe fixes.
- Regression: 12 earlier probe files, all passing on sqljs, PGlite and pg (runner-regression.out). NF-14 V7 still reproduces, so it stays open.
- Full suites: runner-suites.out.

## Retarget e87e7be9 (P2-112c) + 44cab34b carry-over
- e87e7be9/ — RESULTS.md, diff-b2e01c1f-e87e7be9.md, p2113-regex-classification.md, all probe logs (sqljs/PGlite/pg), b2e01c1f control twin logs (`*-b2e01c1f-control*`), suites logs, pg-teardown.log, run-pg.sh, run-regression-e87e7be9.sh, run-suites-chain.sh, runner-*.out.
- 44cab34b/ — CARRYOVER.md, npm ci/build/tsc/cloud-api sql.js/teacher-web/contracts logs, run-suites-44cab34b.sh.
- probe-p2113s-uuidcase.test.mts — P2-113 /i regex twin probe (guardian-arrival, hold responsibleStaffId, plan-change cancel).
- Final: NF-17 CLOSED, OBS-7/8 CLOSED, OBS-9 new obs, GO-with-notes for a code-only demo restart to e87e7be9/44cab34b.
