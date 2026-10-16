#!/usr/bin/env bash
# P2-085 step 1: unit/API suites (sql.js / PGlite). Logs to $E/logs.
cd /workspace/rideguard-wt-qa-p2085; E=$PWD/evidence/test-runs/2026-10-16-p2-085/logs
export AUTH_MODE=signed-synthetic EDGE_DATA_DIR=/tmp/p2085-edge; mkdir -p $EDGE_DATA_DIR
unset CLOUD_DB_DRIVER CLOUD_DATABASE_URL CLOUD_SQLITE_PATH
r() { local log=$1; shift; "$@" > $E/$log 2>&1; echo "exit=$?" >> $E/$log; }
r R-cloud-api-sqljs.txt npm test -w @rideguard/cloud-api
r R-cloud-api-pglite.txt env CLOUD_DB_DRIVER=pglite npm test -w @rideguard/cloud-api
r U-teacher-web.txt npm test -w @rideguard/teacher-web
r U-parent-web.txt npm test -w @rideguard/parent-web
r U-delegate-web.txt npm test -w @rideguard/delegate-web
r U-rcc.txt npm test -w @rideguard/rcc
r A-G-R1-R2-sqljs.txt env P2085_DRIVER=sqljs node --import tsx --test --test-reporter=spec tests/acceptance/p2-085/handoff-r1-r2.test.ts
r A-G-R1-R2-pglite.txt env P2085_DRIVER=pglite node --import tsx --test --test-reporter=spec tests/acceptance/p2-085/handoff-r1-r2.test.ts
r A-acceptance-sqljs.txt node --import tsx --test --test-reporter=spec tests/acceptance/*.test.ts tests/acceptance/parent-enhanced/*.test.ts tests/acceptance/p2-045/*.test.ts tests/acceptance/p2-054/*.test.ts tests/acceptance/p2-080/*.test.ts
echo DONE > $E/unit-api.done
