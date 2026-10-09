# P2-050e test outputs (2026-10-09)

Branch `task/P2-050e-deactivated-owner-reviewer`, parent main `31e0efa85f678a903a3865d6f52ea7246f35c611`
(merge of P2-056; contains `25f8f50`). Impl commit `22814a89542acef887b596570b75478770757672`. All runs on the impl commit.

| File | What | Result |
|------|------|--------|
| npm-test-sqljs.txt | cloud-api `npm test` (sql.js) | 446/446 |
| npm-test-pglite.txt | cloud-api `CLOUD_DB_DRIVER=pglite npm test` | 446/446 |
| new-tests-p2-050e.txt | `test/deactivated-owner-reviewer-p2-050e.test.ts` (8 tests x sql.js + PGlite) | 16/16 |
| new-tests-on-base-31e0efa.txt | same file with `exceptionsService.ts` reset to 31e0efa (unfixed) | 4 pass / 12 fail (only active-owner-unchanged and proposer-separation controls pass) |
| tsc.txt | cloud-api `tsc --noEmit` | exit 0 |
| contracts.txt | packages/contracts `npm test` | 102/102 |
| rcc-realapi.txt | `npx vitest run realapi --root apps/rcc` | 32/32 |

Baseline on main 31e0efa was 430/430 per driver (P2-056 handoff); +16 = the new file.
No servers started; no ports used; apps unchanged. RG-016 open, SEC-004 open.
