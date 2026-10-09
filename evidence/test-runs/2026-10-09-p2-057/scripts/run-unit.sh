#!/usr/bin/env bash
# TASK-P2-057 Section 3: unit suites (+ RCC realapi on sqljs / pglite / guarded TCP pg per-file).
source "$(dirname "$0")/lib.sh"
run U-rcc-vitest-all sqljs bash -c 'cd apps/rcc && npx vitest run'
for f in p2044 p2048c p2048h; do
  run U-rcc-realapi-$f pglite bash -c "cd apps/rcc && CLOUD_DB_DRIVER=pglite npx vitest run realapi/$f.realapi.test.ts"
  run U-rcc-realapi-$f pg pgfile rcc-realapi-$f bash -c "cd apps/rcc && npx vitest run realapi/$f.realapi.test.ts"
done
run U-teacher-web none npm test -w @rideguard/teacher-web
run U-parent-web none npm test -w @rideguard/parent-web
run U-delegate-web none npm test -w @rideguard/delegate-web
run U-contracts none npm test -w @rideguard/contracts
echo DONE-UNIT
