# P2-056 test outputs (2026-10-09, rebased)

Branch `task/P2-056-security-fixes`, parent main `e4a0513cb65cebd12b71398302d9523b98a627ff`.
Impl commits: `814ff061dda8b4988a92e01fe1e4c85e208dcada` (Security fixes, rebased) and `20e2dc604b1f832e2912973964745764eb23c66d` (malformed JSON 400 + contract-alignment tests). All logs were produced on `20e2dc6`.

| File | What |
|------|------|
| npm-test-sqljs.log | cloud-api `npm test`, sql.js: 430/430 |
| npm-test-pglite.log | cloud-api `CLOUD_DB_DRIVER=pglite npm test`: 430/430 |
| new-tests-on-base-e4a0513.log | P2-056 test file run with `src/` reset to e4a0513 (unfixed): 16 fail / 7 pass (only the 2 control tests per driver and the 3 contract-only tests pass) |
| tsc.log | cloud-api `tsc --noEmit`: exit 0 |
| contracts.log | packages/contracts `npm test`: 102/102 |
| rcc-realapi.log | `npx vitest run realapi --root apps/rcc`: 32/32 |
| teacher-web-unit.log | teacher-web unit: 62/62 |
| teacher-web-integration.log | teacher-web `test:integration` against a throwaway cloud-api on 127.0.0.1:4561 (temp SQLite file, deleted afterwards): 6/6 |
| teacher-web-integration-server.log | that temp server's output |
| parent-web-unit.log | parent-web unit: 23/23 |
| delegate-web-unit.log | delegate-web unit: 25/25 |
| app-callers-grep.log | `/v1/dismissals` callers across apps/ |
