#!/bin/bash
# P2-111s sequential full suites on efce4fd (after pg teardown): cloud-api tsc + npm test (sql.js, then PGlite), teacher-web, parent-web, contracts.
# Worktree HEAD carries evidence-only commits on top of efce4fd; product diff vs efce4fd is recorded first (must be empty).
W=/workspace/rideguard-wt-security-p2111s; E=$W/evidence/test-runs/2026-10-30-p2-111s-security-nf17-recheck; H=$(git -C $W rev-parse HEAD)
unset RG_QA_PG_ADMIN_URL CLOUD_DATABASE_URL
echo "HEAD=$H non-evidence diff vs efce4fd: $(git -C $W diff --name-only efce4fd HEAD -- . ':(exclude)evidence' | wc -l) files" > $E/suites-product-identity.log
cd $W/services/cloud-api
(echo "# reviewed=efce4fd (HEAD=$H)" > $E/tsc-cloud-api.log; npx tsc --noEmit -p tsconfig.json >> $E/tsc-cloud-api.log 2>&1; echo "tsc exit=$?")
(echo "# reviewed=efce4fd (HEAD=$H) driver=sqljs" > $E/npm-test-sqljs.log; CLOUD_DB_DRIVER=sqljs npm test >> $E/npm-test-sqljs.log 2>&1; echo "npm sqljs exit=$?")
(echo "# reviewed=efce4fd (HEAD=$H) driver=pglite" > $E/npm-test-pglite.log; CLOUD_DB_DRIVER=pglite npm test >> $E/npm-test-pglite.log 2>&1; echo "npm pglite exit=$?")
cd $W
(echo "# reviewed=efce4fd (HEAD=$H)" > $E/teacher-web-test.log; npm run test -w @rideguard/teacher-web >> $E/teacher-web-test.log 2>&1; echo "teacher exit=$?")
(echo "# reviewed=efce4fd (HEAD=$H)" > $E/parent-web-test.log; npm run test -w @rideguard/parent-web >> $E/parent-web-test.log 2>&1; echo "parent-web exit=$?")
(echo "# reviewed=efce4fd (HEAD=$H)" > $E/contracts-test.log; npm run test -w @rideguard/contracts >> $E/contracts-test.log 2>&1; echo "contracts exit=$?")
echo ALLDONE
