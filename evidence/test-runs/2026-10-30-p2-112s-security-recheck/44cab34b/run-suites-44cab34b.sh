#!/bin/bash
# P2-112s 44cab34b affected suites (sequential).
# 44cab34b = e87e7be9 + docs/contracts only. Affected suites: contracts (fixtures+openapi+validate-schemas), cloud-api (contractSchema reads openapi.yaml) sqljs, teacher-web (validate-reason test reads contracts). Detached worktree.
W=/workspace/rideguard-wt-security-p2112s-44c; E=/workspace/rideguard-wt-security-p2112s/evidence/test-runs/2026-10-30-p2-112s-security-recheck/44cab34b; H=$(git -C $W rev-parse HEAD)
unset RG_QA_PG_ADMIN_URL CLOUD_DATABASE_URL
echo "HEAD=$H non-evidence diff vs 44cab34b: $(git -C $W diff --name-only 44cab34b HEAD -- . ':(exclude)evidence' | wc -l) files" > $E/suites-product-identity.log
cd $W/services/cloud-api
(echo "# reviewed=44cab34b (HEAD=$H)" > $E/tsc-cloud-api.log; npx tsc --noEmit -p tsconfig.json >> $E/tsc-cloud-api.log 2>&1; echo "tsc exit=$?")
(echo "# reviewed=44cab34b (HEAD=$H) driver=sqljs" > $E/npm-test-sqljs.log; CLOUD_DB_DRIVER=sqljs npm test >> $E/npm-test-sqljs.log 2>&1; echo "npm sqljs exit=$?")
cd $W
(echo "# reviewed=44cab34b (HEAD=$H)" > $E/teacher-web-test.log; npm run test -w @rideguard/teacher-web >> $E/teacher-web-test.log 2>&1; echo "teacher exit=$?")
(echo "# reviewed=44cab34b (HEAD=$H)" > $E/contracts-test.log; npm run test -w @rideguard/contracts >> $E/contracts-test.log 2>&1; echo "contracts exit=$?")
echo ALLDONE
