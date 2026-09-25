# Exact commands — P2-021 gate re-matrix @ 6cc288f

```bash
cd /workspace/rideguard-wt-qa-p2021
git reset --hard 6cc288f11e0b34d471963f32805a771573a49565
export AUTH_MODE=signed-synthetic
export DISPLAY=:12
export E2E_TEACHER_URL=http://localhost:3002
export E2E_PARENT_URL=http://localhost:3003
export E2E_RCC_URL=http://localhost:5173

EVID=$PWD/evidence/test-runs/2026-09-25-p2-021-gate-rematrix-6cc288f
CLOUD_SQLITE_PATH=$EVID/rideguard-qa-p2021-rematrix-6cc288f.sqlite \
  PORT=4010 npm start -w @rideguard/cloud-api

NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:4010 npm run dev -w @rideguard/teacher-web   # :3002
NEXT_PUBLIC_CLOUD_API_URL=http://127.0.0.1:4010 NEXT_PUBLIC_API_MODE=live \
  npm run dev -w @rideguard/parent-web   # :3003
VITE_CLOUD_API_URL=http://127.0.0.1:4010 npm run dev -w @rideguard/rcc   # :5173

# Inject
node --import tsx --test tests/acceptance/parent-enhanced/*.test.ts
node --import tsx --test tests/acceptance/hold-retain-snapshot.test.ts
node --import tsx --test tests/acceptance/t01-standard-single-child.test.ts
node --import tsx --test tests/acceptance/t08-partial-pickup.test.ts
node --import tsx --test tests/acceptance/priority-failures.test.ts
node --import tsx --test tests/security/parent-delegate-authz.mjs
node --import tsx --test tests/security/attack-fixtures.test.ts
node --import tsx --test tests/simulation/reconnect-no-replay.test.ts

# Browser
npm run test:e2e:harness
npm run test:e2e   # shells; Enhanced/Jordan skipped without flag
E2E_TEACHER_ENHANCED=1 npx playwright test -c tests/e2e/playwright.config.ts \
  tests/e2e/specs/teacher-enhanced-smoke.spec.ts \
  tests/e2e/specs/zz-jordan-shared-outcome.spec.ts
```
