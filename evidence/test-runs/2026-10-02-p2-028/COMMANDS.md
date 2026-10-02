# Exact commands — P2-028 @ product tip 22b8b70 / board ebbb905

```bash
cd /workspace/rideguard-wt-qa-p2028
# branch rebased onto ebbb905 (docs-only); product tree = 22b8b70
export AUTH_MODE=signed-synthetic
export DISPLAY=:12

# Build (include api-client before edge)
npm run build -w @rideguard/domain
npm run build -w @rideguard/device-adapters
npm run build -w @rideguard/api-client
npm run build -w @rideguard/edge
npm run build -w @rideguard/cloud-api

# Fresh sqlite API (NOT stale :4000)
EVID=$PWD/evidence/test-runs/2026-10-02-p2-028
CLOUD_SQLITE_PATH=$EVID/rideguard-qa-p2028.sqlite PORT=4028 npm start -w @rideguard/cloud-api

# UIs (ports free of devops :3002/:5173). Started via devops next/vite binaries
# against QA/devops app trees on tip ebbb905 pointing at :4028.
# teacher :3028  parent :3029  delegate :3030  rcc :5180

# Inject
node --import tsx --test tests/acceptance/parent-enhanced/*.test.ts
node --import tsx --test tests/acceptance/hold-retain-snapshot.test.ts
node --import tsx --test tests/acceptance/t01-standard-single-child.test.ts
node --import tsx --test tests/acceptance/t08-partial-pickup.test.ts
node --import tsx --test tests/acceptance/priority-failures.test.ts
node --import tsx --test tests/security/parent-delegate-authz.mjs
node --import tsx --test tests/security/attack-fixtures.test.ts
node --import tsx --test tests/simulation/reconnect-no-replay.test.ts
node --import tsx --test tests/security/ab-pd-11-referer-sw-analytics.test.ts
node --import tsx --test tests/security/ab-pd-12-csrf-delegation.test.ts

# Browser
export E2E_TEACHER_URL=http://127.0.0.1:3028
export E2E_PARENT_URL=http://127.0.0.1:3029
export E2E_RCC_URL=http://127.0.0.1:5180
export E2E_DELEGATE_URL=http://127.0.0.1:3030
export E2E_TEACHER_ENHANCED=1
npm run test:e2e:harness
npx playwright test -c tests/e2e/playwright.config.ts \
  tests/e2e/specs/parent-today-smoke.spec.ts \
  tests/e2e/specs/rcc-outcome-smoke.spec.ts
npx playwright test -c tests/e2e/playwright.config.ts \
  tests/e2e/specs/teacher-enhanced-smoke.spec.ts \
  tests/e2e/specs/zz-jordan-shared-outcome.spec.ts
npx playwright test -c tests/e2e/playwright.config.ts \
  tests/e2e/specs/ab-pd-11-delegate-headers.spec.ts
```
