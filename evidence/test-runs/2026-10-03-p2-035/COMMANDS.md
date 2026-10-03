# Commands — P2-035 @ 262e5d465c484267212e1f694cfe3bc00f7a3b79

```bash
cd /workspace/rideguard
git worktree add -b task/P2-035-qa-delegate-journey /workspace/rideguard-wt-qa-p2035 262e5d465c484267212e1f694cfe3bc00f7a3b79
cd /workspace/rideguard-wt-qa-p2035
git rev-parse HEAD   # 262e5d465c484267212e1f694cfe3bc00f7a3b79
# node_modules hardlinked from the matching main checkout; then:
npm run build -w @rideguard/domain
npm run build -w @rideguard/device-adapters
npm run build -w @rideguard/api-client
npm run build -w @rideguard/edge
npm run build -w @rideguard/cloud-api

export AUTH_MODE=signed-synthetic
export DISPLAY=:12
EVID=$PWD/evidence/test-runs/2026-10-03-p2-035
# Port 4045 is a fetch bad-port (undici/Chromium). API is 4090.
AUTH_MODE=signed-synthetic PRESENTATION_TTL_MS=600000 \
  CLOUD_SQLITE_PATH=$EVID/rideguard-qa-p2035.sqlite PORT=4090 HOST=127.0.0.1 \
  npm start -w @rideguard/cloud-api

# apps/teacher-web:  NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:4090 npx next dev -H localhost -p 3045
# apps/parent-web:   NEXT_PUBLIC_CLOUD_API_URL=http://127.0.0.1:4090 NEXT_PUBLIC_API_MODE=auto npx next dev -H localhost -p 3046
# apps/delegate-web: NEXT_PUBLIC_CLOUD_API_URL=http://127.0.0.1:4090 NEXT_PUBLIC_API_MODE=auto npx next dev -H localhost -p 3047
# apps/rcc:          VITE_CLOUD_API_URL=http://127.0.0.1:4090 npx vite --port 5195 --host 127.0.0.1 --strictPort

export E2E_API_URL=http://127.0.0.1:4090
export E2E_TEACHER_URL=http://localhost:3045
export E2E_PARENT_URL=http://localhost:3046
export E2E_DELEGATE_URL=http://localhost:3047
export E2E_RCC_URL=http://127.0.0.1:5195
export E2E_TEACHER_ENHANCED=1
npx playwright test -c tests/e2e/playwright.config.ts tests/e2e/specs/p2-035-delegate-journey.spec.ts
npx playwright test -c tests/e2e/playwright.config.ts tests/e2e/specs/harness-chrome.spec.ts
```

No `seed --force` or `seed --reset`. Shared demo ports not touched.
