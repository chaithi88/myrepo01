#!/usr/bin/env bash
# usage: e2e.sh <label> <spec...> [-- extra playwright args]
W=/workspace/rideguard-wt-qa-p2088pm; E=$W/evidence/test-runs/2026-10-16-p2-088-postmerge; cd $W
label=$1; shift
export DISPLAY=:12 AUTH_MODE=signed-synthetic EDGE_DATA_DIR=/tmp/p2085-edge
export E2E_API_URL=http://127.0.0.1:4185 E2E_TEACHER_URL=http://localhost:3185 E2E_PARENT_URL=http://localhost:3186 \
       E2E_DELEGATE_URL=http://localhost:3187 E2E_RCC_URL=http://127.0.0.1:5185 E2E_RCC_PINE_URL=http://127.0.0.1:5186 E2E_TEACHER_ENHANCED=1 \
       E2E_SHOTS_DIR=$E/screenshots PLAYWRIGHT_JSON_OUTPUT_NAME=$E/logs/E-$label.json
echo "health: $(curl -s $E2E_API_URL/health)" > $E/logs/E-$label.txt
npx playwright test -c tests/e2e/playwright.config.ts --reporter=list,json --output=$E/logs/pw-output/$label "$@" >> $E/logs/E-$label.txt 2>&1; echo "exit=$?" >> $E/logs/E-$label.txt
rm -f $W/evidence/test-runs/2026-10-09-p2-045/playwright-results.json
grep -E "✓|✘|-  |passed|failed|skipped|flaky|exit=" $E/logs/E-$label.txt | tail -25
