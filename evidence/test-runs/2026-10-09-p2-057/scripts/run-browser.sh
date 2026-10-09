#!/usr/bin/env bash
# TASK-P2-057 section 2: one Playwright spec per fresh API stack (guarded TCP pg). Usage: run-browser.sh <id> <spec> [extra env...]
source "$(dirname "$0")/lib.sh"
id=$1; spec=$2; shift 2
export DISPLAY=:12 P2057_PW_TAG=$id E2E_SHOTS_DIR=$EVID/screenshots/$id
export E2E_P2045_API=http://127.0.0.1:4290 E2E_P2045_FIXTURE=http://127.0.0.1:4294
export E2E_P2045_RCC_ADMIN=http://127.0.0.1:5281 E2E_P2045_RCC_PROPOSER=http://127.0.0.1:5282 E2E_P2045_RCC_REVIEWER=http://127.0.0.1:5283 E2E_P2045_RCC_OAKRCC=http://127.0.0.1:5284
export E2E_API_URL=http://127.0.0.1:4290 E2E_TEACHER_URL=http://localhost:3265 E2E_PARENT_URL=http://localhost:3266 E2E_DELEGATE_URL=http://localhost:3267 E2E_RCC_URL=http://127.0.0.1:5285 E2E_TEACHER_ENHANCED=1
run B-$id pg-browser env "$@" npx playwright test -c tests/e2e/playwright.p2057.config.ts "$spec" --reporter=list
