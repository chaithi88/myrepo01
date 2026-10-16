# TASK-P2-080 — commands
Tip `ff6dec7061aff80ea50b868fdef00fdf5c01ff9b` (Board: P2-078 + P2-078b merged at ffad2dd). Worktree `/workspace/rideguard-wt-qa-p2080`, branch `task/P2-080-qa-guardian-arrival`.
```bash
git worktree add -b task/P2-080-qa-guardian-arrival /workspace/rideguard-wt-qa-p2080 ff6dec7061aff80ea50b868fdef00fdf5c01ff9b
npm ci && npm run build -w @rideguard/domain && npm run build -w @rideguard/device-adapters && npm run build -w @rideguard/api-client   # logs/setup.txt
export AUTH_MODE=signed-synthetic; unset CLOUD_DATABASE_URL CLOUD_SQLITE_PATH CLOUD_DB_DRIVER
npm test -w @rideguard/cloud-api                          # 655/655 logs/R-cloud-api-full-sqljs.txt
CLOUD_DB_DRIVER=pglite npm test -w @rideguard/cloud-api   # 655/655 logs/R-cloud-api-full-pglite.txt
npm test -w @rideguard/teacher-web                        # 99/99  logs/U-teacher-web.txt
node --import tsx --test --test-reporter=spec tests/acceptance/p2-080/guardian-arrival-qa.test.ts   # 14/14 (7 sqljs + 7 pglite) logs/A-p2-080-guardian-arrival-sqljs-pglite.txt

# Teacher live (isolated; fresh sql.js file under /tmp/p2080, migration 0017 via additive path)
PORT=4180 HOST=127.0.0.1 CLOUD_SQLITE_PATH=/tmp/p2080/cloud.sqlite npm start -w @rideguard/cloud-api        # logs/L-cloud-api-4180.txt
NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:4180 npm run test:integration -w @rideguard/teacher-web          # 9/9 logs/I-teacher-web-integration-4180.txt
# restart cloud-api :4180 on fresh /tmp/p2080/cloud-ui.sqlite, then
(cd apps/teacher-web && NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:4180 npx next dev -p 3180 -H 127.0.0.1)    # logs/L-teacher-web-3180.txt
DISPLAY=:12 node evidence/test-runs/2026-10-15-p2-080/scripts/teacher-guardian-arrival.mjs $PWD/evidence/test-runs/2026-10-15-p2-080/screenshots  # logs/B-*.txt, screenshots/
# teardown: killed :4180/:3180, rm -rf /tmp/p2080
```
TCP pg: not-run (sql.js + PGlite cover both engines; optional). JWTs redacted in logs. Demo ports untouched (same PIDs before/after).
