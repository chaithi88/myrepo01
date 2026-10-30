#!/bin/bash
# P2-112s sequential full suites on e87e7be9 (detached worktree at e87e7be9, no evidence commits).
# Detached worktree, no evidence commits; product diff vs HEAD tag recorded first (must be empty).
W=/workspace/rideguard-wt-security-p2112s-e87; E=/workspace/rideguard-wt-security-p2112s/evidence/test-runs/2026-10-30-p2-112s-security-recheck/e87e7be9; H=$(git -C $W rev-parse HEAD)
unset RG_QA_PG_ADMIN_URL CLOUD_DATABASE_URL
echo "HEAD=$H non-evidence diff vs e87e7be9: $(git -C $W diff --name-only e87e7be9 HEAD -- . ':(exclude)evidence' | wc -l) files" > $E/suites-product-identity.log
cd $W/services/cloud-api
(echo "# reviewed=e87e7be9 (HEAD=$H)" > $E/tsc-cloud-api.log; npx tsc --noEmit -p tsconfig.json >> $E/tsc-cloud-api.log 2>&1; echo "tsc exit=$?")
(echo "# reviewed=e87e7be9 (HEAD=$H) driver=sqljs" > $E/npm-test-sqljs.log; CLOUD_DB_DRIVER=sqljs npm test >> $E/npm-test-sqljs.log 2>&1; echo "npm sqljs exit=$?")
(echo "# reviewed=e87e7be9 (HEAD=$H) driver=pglite" > $E/npm-test-pglite.log; CLOUD_DB_DRIVER=pglite npm test >> $E/npm-test-pglite.log 2>&1; echo "npm pglite exit=$?")
cd $W
(echo "# reviewed=e87e7be9 (HEAD=$H)" > $E/teacher-web-test.log; npm run test -w @rideguard/teacher-web >> $E/teacher-web-test.log 2>&1; echo "teacher exit=$?")
(echo "# reviewed=e87e7be9 (HEAD=$H)" > $E/parent-web-test.log; npm run test -w @rideguard/parent-web >> $E/parent-web-test.log 2>&1; echo "parent-web exit=$?")
(echo "# reviewed=e87e7be9 (HEAD=$H)" > $E/contracts-test.log; npm run test -w @rideguard/contracts >> $E/contracts-test.log 2>&1; echo "contracts exit=$?")
echo ALLDONE
