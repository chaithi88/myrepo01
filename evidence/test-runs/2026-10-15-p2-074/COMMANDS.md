# TASK-P2-074 — commands

Worktree `/workspace/rideguard-wt-qa-p2074`, branch `task/P2-074-qa-delta`, tip `549cb87e42ee2dd8ae3ba02045e78b6f270bda3a`.

```bash
git worktree add -b task/P2-074-qa-delta /workspace/rideguard-wt-qa-p2074 549cb87e42ee2dd8ae3ba02045e78b6f270bda3a
npm ci && npm run build -w @rideguard/domain && npm run build -w @rideguard/device-adapters && npm run build -w @rideguard/api-client   # logs/setup.txt
export AUTH_MODE=signed-synthetic; unset CLOUD_DATABASE_URL CLOUD_SQLITE_PATH CLOUD_DB_DRIVER
npm test -w @rideguard/cloud-api                              # 591/591 logs/R-cloud-api-full-sqljs.txt
CLOUD_DB_DRIVER=pglite npm test -w @rideguard/cloud-api       # 591/591 logs/R-cloud-api-full-pglite.txt
npm test -w @rideguard/teacher-web                            # 85/85  logs/U-teacher-web.txt
node --import tsx --test --test-reporter=spec tests/acceptance/parent-enhanced/*.test.ts   # 24/24 (sql.js) logs/A-parent-enhanced-sqljs.txt
cd services/cloud-api
node --import tsx --test test/close-ack-cap-p2-065.test.ts                         # 14/14 sqljs
CLOUD_DB_DRIVER=pglite node --import tsx --test test/close-ack-cap-p2-065.test.ts  # 14/14 pglite
node --import tsx --test test/session-date-validation-p2-066.test.ts               # 47/47 sqljs
CLOUD_DB_DRIVER=pglite node --import tsx --test test/session-date-validation-p2-066.test.ts # 47/47 pglite
```
No TCP pg used (optional; not run). No credentials in logs. Demo :5432/:4000/:3002/:3003 not started, stopped, seeded or connected.
