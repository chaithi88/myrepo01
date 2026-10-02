# Exact commands — P2-028b re-verify @ 16aa782b8e2949aa9180de60b0e5d891823dbbe0

```bash
cd /workspace/rideguard
git worktree add -b task/P2-028b-qa-wave-tip /workspace/rideguard-wt-qa-p2028b 16aa782b8e2949aa9180de60b0e5d891823dbbe0
cd /workspace/rideguard-wt-qa-p2028b
git rev-parse HEAD   # 16aa782b8e2949aa9180de60b0e5d891823dbbe0
npm ci --no-audit --no-fund
npm run build -w @rideguard/domain
npm run build -w @rideguard/device-adapters
npm run build -w @rideguard/api-client
npm run build -w @rideguard/edge
npm run build -w @rideguard/cloud-api

export AUTH_MODE=signed-synthetic
export DISPLAY=:12
EVID=$PWD/evidence/test-runs/2026-10-02-p2-028b-wave-16aa782
# fresh sqlite; no seed --force / --reset
AUTH_MODE=signed-synthetic CLOUD_SQLITE_PATH=$EVID/rideguard-qa-p2028b.sqlite PORT=4038 HOST=127.0.0.1 \
  npm start -w @rideguard/cloud-api

# UIs (localhost for Next so teacher sign-in Host is localhost)
# apps/teacher-web:  NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:4038 npx next dev -H localhost -p 3038
# apps/parent-web:   NEXT_PUBLIC_CLOUD_API_URL=http://127.0.0.1:4038 NEXT_PUBLIC_API_MODE=auto npx next dev -H localhost -p 3039
# apps/delegate-web: NEXT_PUBLIC_CLOUD_API_URL=http://127.0.0.1:4038 NEXT_PUBLIC_API_MODE=auto npx next dev -H localhost -p 3040
# apps/rcc:          VITE_CLOUD_API_URL=http://127.0.0.1:4038 npx vite --port 5188 --host 127.0.0.1 --strictPort

export AUTH_MODE=signed-synthetic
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

export E2E_TEACHER_URL=http://localhost:3038
export E2E_PARENT_URL=http://localhost:3039
export E2E_RCC_URL=http://127.0.0.1:5188
export E2E_DELEGATE_URL=http://localhost:3040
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

Harness-only path change (not an oracle): `tests/e2e/playwright.config.ts` reporter/outputDir retargeted from `2026-10-02-p2-028` to this folder so JSON/output do not overwrite the first matrix. `playwright-results.json` is the last invocation only (AB-PD-11 headers). Per-suite txt logs are the counts.
