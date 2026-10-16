# TASK-P2-074b — commands
Tip `f7054c2fb1343bab0a10de465589a9f03c784d6a` (Board: P2-073 merged at ddb4990). Worktree `/workspace/rideguard-wt-qa-p2074b`, branch `task/P2-074b-p2073-rowcount`.
```bash
git worktree add -b task/P2-074b-p2073-rowcount /workspace/rideguard-wt-qa-p2074b f7054c2fb1343bab0a10de465589a9f03c784d6a
npm ci && npm run build -w @rideguard/domain && npm run build -w @rideguard/device-adapters && npm run build -w @rideguard/api-client  # logs/setup.txt
export AUTH_MODE=signed-synthetic; unset CLOUD_DATABASE_URL CLOUD_SQLITE_PATH CLOUD_DB_DRIVER
node --import tsx --test --test-reporter=spec services/cloud-api/test/session-rowcount-p2-073.test.ts  # 10/10 (sqljs + pglite suites) logs/S-session-rowcount-p2-073.txt
npm test -w @rideguard/cloud-api   # 601/601 sql.js logs/R-cloud-api-full-sqljs.txt
```
No TCP pg. Demo :5432/:4000/:3002/:3003/rideguard_cloud untouched.
