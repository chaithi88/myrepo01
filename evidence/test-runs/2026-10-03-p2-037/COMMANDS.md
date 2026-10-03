# Commands — P2-037 @ cc4edee01d7e7179b8d17003e30a1999bc2588d6

Suites ran with `git rev-parse HEAD` = `cc4edee01d7e7179b8d17003e30a1999bc2588d6`.
Recorded in `rev-parse-before-suites.txt` (2026-10-03T13:47:58-05:00) and `rev-parse-playwright-start.txt` (2026-10-03T13:49:36-05:00).
The only uncommitted tree change at Playwright time was retargeting `tests/e2e/playwright.config.ts` reporter/outputDir from the P2-035 folder to this folder. Product code was not patched. The evidence commit is after the suites.

```bash
cd /workspace/rideguard
git worktree add -b task/P2-037-qa-wave-check /workspace/rideguard-wt-qa-p2037 cc4edee01d7e7179b8d17003e30a1999bc2588d6
cd /workspace/rideguard-wt-qa-p2037
git rev-parse HEAD   # cc4edee01d7e7179b8d17003e30a1999bc2588d6
# node_modules hardlinked from /workspace/rideguard (same SHA). No npm ci.
npm run build -w @rideguard/domain
npm run build -w @rideguard/device-adapters
npm run build -w @rideguard/api-client
npm run build -w @rideguard/edge
npm run build -w @rideguard/cloud-api

export AUTH_MODE=signed-synthetic
EVID=$PWD/evidence/test-runs/2026-10-03-p2-037

node --import tsx --test tests/acceptance/parent-enhanced/*.test.ts
node --import tsx --test services/cloud-api/test/pickup-plan-cancel-p2-029a.test.ts
node --import tsx --test services/cloud-api/test/classroom-assignment-p2-030a.test.ts
node --import tsx --test apps/teacher-web/test/classroom-filter.test.ts
node --import tsx --test services/cloud-api/test/exceptions-api-p2-031b.test.ts
node --import tsx --test services/cloud-api/test/exceptions-api-p2-036.test.ts

# fresh sqlite; no seed --force / --reset
AUTH_MODE=signed-synthetic PRESENTATION_TTL_MS=600000 \
  CLOUD_SQLITE_PATH=$EVID/rideguard-qa-p2037.sqlite PORT=4060 HOST=127.0.0.1 \
  npm start -w @rideguard/cloud-api

# apps/teacher-web:  NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:4060 npx next dev -H localhost -p 3055
# apps/parent-web:   NEXT_PUBLIC_CLOUD_API_URL=http://127.0.0.1:4060 NEXT_PUBLIC_API_MODE=auto npx next dev -H localhost -p 3056
# apps/delegate-web: NEXT_PUBLIC_CLOUD_API_URL=http://127.0.0.1:4060 NEXT_PUBLIC_API_MODE=auto npx next dev -H localhost -p 3057
# apps/rcc:          VITE_CLOUD_API_URL=http://127.0.0.1:4060 npx vite --port 5197 --host 127.0.0.1 --strictPort

export DISPLAY=:12
export E2E_API_URL=http://127.0.0.1:4060
export E2E_TEACHER_URL=http://localhost:3055
export E2E_PARENT_URL=http://localhost:3056
export E2E_DELEGATE_URL=http://localhost:3057
export E2E_RCC_URL=http://127.0.0.1:5197
export E2E_TEACHER_ENHANCED=1
npx playwright test -c tests/e2e/playwright.config.ts tests/e2e/specs/p2-035-delegate-journey.spec.ts
```

No `seed --force` or `seed --reset`. Legacy-user-id not used. Shared demo ports not touched. Processes started on 4060/3055/3056/3057/5197 were stopped after the run.
