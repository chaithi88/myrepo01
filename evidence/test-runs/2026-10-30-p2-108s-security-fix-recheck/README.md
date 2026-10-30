# P2-108s Security targeted fix recheck — product 1db6e61 (local synthetic only)

Evidence-only branch `task/P2-108s-security-fix-recheck` (worktree /workspace/rideguard-wt-security-p2108s). No product code changed.
All runs sequential. pg = throwaway TCP cluster 127.0.0.1:55883 from a private /tmp copy of embedded-postgres 18.4
(source manifest 1037 entries, sha256-of-manifest 5a7749a4… before == after). 5432 / rideguard_cloud never touched.

## Probe sweep (22 files, PROBE_NF16=fixed PROBE_NF13=fixed PROBE_FIXED=1)
| driver | pass | fail | log index |
|---|---|---|---|
| sqljs | 264 | 0 | runner-sqljs.out |
| PGlite | 264 | 0 | runner-pglite.out |
| pg (55883) | 266 | 0 | runner-pg.out |
| pg run2 (p2108s-nf16 + p2106s-inv) | 8 + 31 | 0 | runner-pg-run2.out |
| approve-without-accept (A) | 5 x 3 drivers | 0 | probe-p2108s-approve-noaccept-*.log |

pg race depth: NF-16 A/F/G/H/I 24 rounds x2, B/E 12 rounds x3; inv C1/C2 24, C3 12x3; x2 runs. 5xx=0, bad=[] everywhere.

## Regression (after pg teardown) — regression.out
tsc 0 errors; cloud-api npm test sql.js 1084 tests / 1083 pass / 0 fail / 1 skip; PGlite 1084/1083/0/1;
teacher-web 270/270; parent-web 73/73; contracts passed=209 failed=0.

## Teardown — pg-teardown.log
0 leftover rg_sec_p2108s_* DBs; guard log 25/25 entries on 55883, 0 on 5432, 0 rideguard_cloud, URLs masked 25/25;
postgres stopped, 55883 free; /tmp/pg-p2108s*, /tmp/p2108s-pgdir removed; source manifest unchanged.
Secret scans: secret-scan-*.log hit=0.
