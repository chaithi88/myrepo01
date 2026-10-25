#!/usr/bin/env bash
# P2-101 verification, one after another (shared 16 GB box: --test-concurrency=3).
# sql.js with CLOUD_DB_DRIVER unset; TCP pg on throwaway 127.0.0.1:55101 only (never 5432 / rideguard_cloud).
unset CLOUD_DB_DRIVER RG_QA_PG_ADMIN_URL RG_QA_PG_DB_PREFIX RG_QA_TASK RG_QA_PG_PORT RG_QA_PG_ROOT RG_QA_PG_USER RG_QA_PG_NATIVE
W=/workspace/rideguard-wt-backend-p2101; OUT=$W/evidence/test-runs/2026-10-25-p2-101; cd $W
red() { sed -E 's#(postgresql://[^:]+:)[^@*]+@#\1***@#g'; }
r() { local log=$1; shift; echo "### $(date '+%F %T %Z') START $log :: $*" >> $OUT/SUMMARY.txt; "$@" > $OUT/$log 2>&1; local rc=$?; red < $OUT/$log > $OUT/$log.tmp && mv $OUT/$log.tmp $OUT/$log; echo "exit=$rc" >> $OUT/$log;
  echo "    $(date '+%T') END exit=$rc :: $(grep -E '^(ℹ|#) (tests|pass|fail|skipped|cancelled) [0-9]+' $OUT/$log | tr -s ' ' | tr '\n' ' ')" >> $OUT/SUMMARY.txt; }
echo "HEAD $(git rev-parse HEAD) base 51f795628d31b2e1310fe436877cc053a27985c2 CLOUD_DB_DRIVER=${CLOUD_DB_DRIVER:-<unset>}" > $OUT/SUMMARY.txt
r 10-cloud-api-sqljs.txt env -u CLOUD_DB_DRIVER bash -c 'cd services/cloud-api && node --import tsx --test --test-concurrency=3 test/*.test.ts'
r 11-cloud-api-pglite.txt env CLOUD_DB_DRIVER=pglite bash -c 'cd services/cloud-api && node --import tsx --test --test-concurrency=3 test/*.test.ts'
r 12-new-tests-sqljs-pglite-spec.txt env -u CLOUD_DB_DRIVER bash -c 'cd services/cloud-api && RG_P2101_DRIVERS=sqljs,pglite node --import tsx --test --test-reporter=spec test/security-nf9-11-p2-101.test.ts'
source $OUT/scripts/pg-env.sh
r 20-pg-new-tests.txt bash -c 'cd services/cloud-api && RG_P2101_DRIVERS=pg RG_P2101_RACE_ROUNDS=24 node --import tsx --test --test-reporter=spec test/security-nf9-11-p2-101.test.ts'
r 21-pg-p2088-regression.txt bash -c 'cd services/cloud-api && RG_P2088_DRIVERS=pg node --import tsx --test --test-reporter=spec test/guardian-reserve-commit-p2-088.test.ts'
r 22-pg-new-tests-race-repeat.txt bash -c 'cd services/cloud-api && for n in 1 2; do RG_P2101_DRIVERS=pg RG_P2101_RACE_ROUNDS=30 node --import tsx --test --test-reporter=spec --test-name-pattern=race test/security-nf9-11-p2-101.test.ts || exit 1; done'
unset CLOUD_DB_DRIVER RG_QA_PG_ADMIN_URL
r 30-typecheck-all.txt npm run typecheck
r 31-contracts.txt npm test -w @rideguard/contracts
r 40-acceptance-sqljs.txt env -u CLOUD_DB_DRIVER node --import tsx --test --test-concurrency=3 tests/acceptance/*.test.ts tests/acceptance/*/*.test.ts
git checkout -- evidence/test-runs/2026-10-09-p2-045 evidence/test-runs/2026-10-09-p2-054 2>/dev/null
echo "### $(date '+%F %T %Z') ALL DONE" >> $OUT/SUMMARY.txt
