#!/usr/bin/env bash
# usage: e2e.sh <label> <spec...>   (trace on for every test so network timings can be read back)
W=/workspace/rideguard-wt-qa-p2088pm; E=$W/evidence/test-runs/2026-10-25-p2-035-flake-triage; T=/tmp/p2035-triage; cd $W
label=$1; shift
export DISPLAY=:12 AUTH_MODE=signed-synthetic EDGE_DATA_DIR=$T/edge
export E2E_API_URL=http://127.0.0.1:4285 E2E_TEACHER_URL=http://localhost:3285 E2E_PARENT_URL=http://localhost:3286 \
       E2E_DELEGATE_URL=http://localhost:3287 E2E_RCC_URL=http://127.0.0.1:5285 E2E_RCC_PINE_URL=http://127.0.0.1:5286 E2E_TEACHER_ENHANCED=1 \
       PLAYWRIGHT_JSON_OUTPUT_NAME=$E/logs/E-$label.json
echo "health: $(curl -s http://127.0.0.1:4285/health)" > $E/logs/E-$label.txt
npx playwright test -c tests/e2e/playwright.config.ts --reporter=list,json --trace=on --output=$T/pw-output/$label "$@" >> $E/logs/E-$label.txt 2>&1; echo "exit=$?" >> $E/logs/E-$label.txt
rm -f $W/evidence/test-runs/2026-10-09-p2-045/playwright-results.json
grep -E "✓|✘|passed|failed|flaky|exit=" $E/logs/E-$label.txt | tail -12
