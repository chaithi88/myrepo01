#!/bin/bash
# P2-112s sequential full suites on b2e01c1f (after pg teardown): cloud-api tsc + npm test (sql.js, then PGlite), teacher-web, parent-web, contracts.
# Worktree HEAD carries evidence-only commits on top of b2e01c1f; product diff vs b2e01c1f is recorded first (must be empty).
W=/workspace/rideguard-wt-security-p2112s; E=$W/evidence/test-runs/2026-10-30-p2-112s-security-recheck; H=$(git -C $W rev-parse HEAD)
unset RG_QA_PG_ADMIN_URL CLOUD_DATABASE_URL
echo "HEAD=$H non-evidence diff vs b2e01c1f: $(git -C $W diff --name-only b2e01c1f HEAD -- . ':(exclude)evidence' | wc -l) files" > $E/suites-product-identity.log
cd $W/services/cloud-api
(echo "# reviewed=b2e01c1f (HEAD=$H)" > $E/tsc-cloud-api.log; npx tsc --noEmit -p tsconfig.json >> $E/tsc-cloud-api.log 2>&1; echo "tsc exit=$?")
(echo "# reviewed=b2e01c1f (HEAD=$H) driver=sqljs" > $E/npm-test-sqljs.log; CLOUD_DB_DRIVER=sqljs npm test >> $E/npm-test-sqljs.log 2>&1; echo "npm sqljs exit=$?")
(echo "# reviewed=b2e01c1f (HEAD=$H) driver=pglite" > $E/npm-test-pglite.log; CLOUD_DB_DRIVER=pglite npm test >> $E/npm-test-pglite.log 2>&1; echo "npm pglite exit=$?")
cd $W
(echo "# reviewed=b2e01c1f (HEAD=$H)" > $E/teacher-web-test.log; npm run test -w @rideguard/teacher-web >> $E/teacher-web-test.log 2>&1; echo "teacher exit=$?")
(echo "# reviewed=b2e01c1f (HEAD=$H)" > $E/parent-web-test.log; npm run test -w @rideguard/parent-web >> $E/parent-web-test.log 2>&1; echo "parent-web exit=$?")
(echo "# reviewed=b2e01c1f (HEAD=$H)" > $E/contracts-test.log; npm run test -w @rideguard/contracts >> $E/contracts-test.log 2>&1; echo "contracts exit=$?")
echo ALLDONE
