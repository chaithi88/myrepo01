# P2-059b / P2-059c test outputs (2026-10-15)

Branch `task/P2-059b-owner-reserve-rules`, parent main `d8b6d12f000552b347f8649f10e6ad17c65779f0` (P2-059c contracts merged at `eb251bee023af8ea3a42dc19194c6dd459a1f16a`). Impl commit `073eddc36bbfb4a0d95fb3c9deb6c7869995f28c`. Local only; no push, no remotes, no demo restart, no live migration. Saved as `.txt` (`*.log` is gitignored).

| File | What | Result |
|------|------|--------|
| npm-test-sqljs.txt | cloud-api `npm test` (sql.js) | 496/496 |
| npm-test-pglite.txt | cloud-api `CLOUD_DB_DRIVER=pglite npm test` | 496/496 |
| new-tests-p2-059b-sqljs.txt | `test/owner-reserve-rules-p2-059b.test.ts` | 14/14 |
| new-tests-p2-059b-pglite.txt | same with `CLOUD_DB_DRIVER=pglite` | 14/14 |
| related-suites-sqljs.txt | authorization-protocol, disassoc-owner, eligible-owners, deactivated-owner, past-owner, owner-reserve-rules | 114/114 |
| prefix-new-tests-on-base-d8b6d12.txt | new suite on base d8b6d12 (temp detached worktree + textLimits stub so the file loads; removed after) | 1 pass / 13 fail |
| tsc-cloud-api.txt | cloud-api `tsc --noEmit` | exit 0 |

Pre-fix: the one pass on base is `codePointLength treats emoji as one` (pure util control after stubbing `textLimits.ts`). Every product assertion fails on base.

Not exercised: TCP Postgres driver; shared demo not restarted; ports 4000/4100/3002/5173 not touched; no seed --force/--reset; no live migration. RG-016 open, SEC-004 open.
