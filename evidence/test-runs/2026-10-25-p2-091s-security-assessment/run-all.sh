#!/bin/bash
# Sequential: probes on sqljs, pglite, pg (one file at a time), then cloud-api tsc + npm tests, then web/contract tests.
W=/workspace/rideguard-wt-security-p2091s; E=$W/evidence/test-runs/2026-10-25-p2-091s-security-assessment; cd $E
bash run-probes.sh sqljs; bash run-probes.sh pglite
( source pg-env.sh > pg-preconnect-guard.log 2>&1 && cat pg-preconnect-guard.log && bash run-probes.sh pg )
H=$(git -C $W rev-parse HEAD)
cd $W/services/cloud-api
(echo "# reviewed=$H" > $E/tsc-cloud-api.log; npx tsc --noEmit -p tsconfig.json >> $E/tsc-cloud-api.log 2>&1; echo "tsc exit=$?")
(echo "# reviewed=$H driver=sqljs" > $E/npm-test-sqljs.log; CLOUD_DB_DRIVER=sqljs npm test >> $E/npm-test-sqljs.log 2>&1; echo "npm sqljs exit=$?")
(echo "# reviewed=$H driver=pglite" > $E/npm-test-pglite.log; CLOUD_DB_DRIVER=pglite npm test >> $E/npm-test-pglite.log 2>&1; echo "npm pglite exit=$?")
cd $W
(echo "# reviewed=$H" > $E/teacher-web-test.log; npm run test -w @rideguard/teacher-web >> $E/teacher-web-test.log 2>&1; echo "teacher exit=$?")
(echo "# reviewed=$H" > $E/parent-web-test.log; npm run test -w @rideguard/parent-web >> $E/parent-web-test.log 2>&1; echo "parent-web exit=$?")
(echo "# reviewed=$H" > $E/contracts-test.log; npm run test -w @rideguard/contracts >> $E/contracts-test.log 2>&1; echo "contracts exit=$?")
echo ALLDONE
