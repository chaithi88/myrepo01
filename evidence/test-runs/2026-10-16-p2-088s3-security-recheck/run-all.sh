#!/bin/bash
# Sequential: probes on sqljs, pglite, pg (one file at a time), then npm tests.
E=/workspace/rideguard-wt-security-p2088s3/evidence/test-runs/2026-10-16-p2-088s3-security-recheck; W=/workspace/rideguard-wt-security-p2088s3; cd $E
bash run-probes.sh sqljs; bash run-probes.sh pglite
( source pg-env.sh > pg-preconnect-guard.log 2>&1 && cat pg-preconnect-guard.log && bash run-probes.sh pg )
cd $W/services/cloud-api
(npx tsc --noEmit -p tsconfig.json > $E/tsc-cloud-api.log 2>&1; echo "tsc exit=$?")
(CLOUD_DB_DRIVER=sqljs npm test > $E/npm-test-sqljs.log 2>&1; echo "npm sqljs exit=$?")
(CLOUD_DB_DRIVER=pglite npm test > $E/npm-test-pglite.log 2>&1; echo "npm pglite exit=$?")
cd $W
(npm run test -w @rideguard/teacher-web > $E/teacher-web-test.log 2>&1; echo "teacher exit=$?")
(npm run test -w @rideguard/parent-web > $E/parent-web-test.log 2>&1; echo "parent-web exit=$?")
(npm run test -w @rideguard/contracts > $E/contracts-test.log 2>&1; echo "contracts exit=$?")
echo ALLDONE
