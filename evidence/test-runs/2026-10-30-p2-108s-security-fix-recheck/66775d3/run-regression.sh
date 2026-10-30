#!/bin/bash
# P2-108s phase 2 sequential (product 66775d3, detached worktree) regression (after pg teardown): cloud-api tsc + npm test (sql.js, then PGlite, each alone), web + contracts.
W=/workspace/rideguard-wt-security-p2108s-66775d3; E=/workspace/rideguard-wt-security-p2108s/evidence/test-runs/2026-10-30-p2-108s-security-fix-recheck/66775d3; H=$(git -C $W rev-parse HEAD)
unset RG_QA_PG_ADMIN_URL CLOUD_DATABASE_URL
cd $W/services/cloud-api
(echo "# reviewed=$H" > $E/tsc-cloud-api.log; npx tsc --noEmit -p tsconfig.json >> $E/tsc-cloud-api.log 2>&1; echo "tsc exit=$?")
(echo "# reviewed=$H driver=sqljs" > $E/npm-test-sqljs.log; CLOUD_DB_DRIVER=sqljs npm test >> $E/npm-test-sqljs.log 2>&1; echo "npm sqljs exit=$?")
(echo "# reviewed=$H driver=pglite" > $E/npm-test-pglite.log; CLOUD_DB_DRIVER=pglite npm test >> $E/npm-test-pglite.log 2>&1; echo "npm pglite exit=$?")
cd $W
(echo "# reviewed=$H" > $E/teacher-web-test.log; npm run test -w @rideguard/teacher-web >> $E/teacher-web-test.log 2>&1; echo "teacher exit=$?")
(echo "# reviewed=$H" > $E/parent-web-test.log; npm run test -w @rideguard/parent-web >> $E/parent-web-test.log 2>&1; echo "parent-web exit=$?")
(echo "# reviewed=$H" > $E/contracts-test.log; npm run test -w @rideguard/contracts >> $E/contracts-test.log 2>&1; echo "contracts exit=$?")
echo ALLDONE
