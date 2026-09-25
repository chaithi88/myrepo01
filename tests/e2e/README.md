# RideGuard QA Playwright E2E (TASK-P2-021)

Owned under `tests/e2e/`. Synthetic / local demo only. **G1 not claimed.**

## Install

```bash
# from repo root (worktree)
npm install -D @playwright/test@1.55.0
# channel:chrome uses system Google Chrome — optional browser download:
npx playwright install chromium
```

Chrome 151 + `DISPLAY=:12` expected on the QA box.

## Run

```bash
export DISPLAY=:12
# Harness-only (always green when Chrome works):
npm run test:e2e:harness
# Full e2e folder (app smokes skip if ports down):
npm run test:e2e
# or:
npx playwright test -c tests/e2e/playwright.config.ts
```

## App URLs (local synthetic)

| App | Default URL | Start |
|-----|-------------|-------|
| cloud-api | http://127.0.0.1:4000 | `CLOUD_SQLITE_PATH=… npm start -w @rideguard/cloud-api` |
| teacher-web | http://127.0.0.1:3002 | `npm run dev -w @rideguard/teacher-web` |
| parent-web | http://127.0.0.1:3003 | `npm run dev -w @rideguard/parent-web` |
| rcc | http://127.0.0.1:5173 | `npm run dev -w @rideguard/rcc` |

Override with `E2E_PARENT_URL` / `E2E_TEACHER_URL` / `E2E_RCC_URL`.

## Auth

Acceptance HTTP inject helpers mint signed synthetic Bearer (`AUTH_MODE=signed-synthetic` default).
`AUTH_MODE=legacy-user-id` is emergency-only — see evidence AUTH.md.
