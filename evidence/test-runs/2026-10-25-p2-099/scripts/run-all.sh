#!/usr/bin/env bash
# P2-099 verification, one after another. sql.js with CLOUD_DB_DRIVER unset; pg on 127.0.0.1:55991 only.
W=/workspace/rideguard-wt-backend-p2099; OUT=$W/evidence/test-runs/2026-10-25-p2-099; cd $W
red() { sed -E 's#(postgresql://[^:]+:)[^@*]+@#\1***@#g'; }
r() { local log=$1; shift; echo "### $(date '+%F %T %Z') START $log :: $*" >> $OUT/SUMMARY.txt; "$@" > $OUT/$log 2>&1; local rc=$?; red < $OUT/$log > $OUT/$log.tmp && mv $OUT/$log.tmp $OUT/$log; echo "exit=$rc" >> $OUT/$log;
  echo "    $(date '+%T') END exit=$rc :: $(grep -E '^(ℹ|#) (tests|pass|fail|skipped|cancelled) [0-9]+' $OUT/$log | tr -s ' ' | tr '\n' ' ')" >> $OUT/SUMMARY.txt; }
echo "HEAD $(git rev-parse HEAD) CLOUD_DB_DRIVER=${CLOUD_DB_DRIVER:-<unset>}" > $OUT/SUMMARY.txt
r 10-cloud-api-sqljs.txt env -u CLOUD_DB_DRIVER npm test -w @rideguard/cloud-api
r 11-cloud-api-pglite.txt env CLOUD_DB_DRIVER=pglite npm test -w @rideguard/cloud-api
source $OUT/scripts/pg-env.sh
r 20-pg-new-and-migration-tests.txt bash -c 'cd services/cloud-api && RG_P2099_DRIVERS=pg node --import tsx --test --test-reporter=spec test/migration-0018-idempotent-p2-099.test.ts test/lock-batch-disassociated-p2-099.test.ts'
r 21-pg-p2088-regression.txt bash -c 'cd services/cloud-api && RG_P2088_DRIVERS=pg node --import tsx --test --test-reporter=spec test/guardian-reserve-commit-p2-088.test.ts'
unset CLOUD_DB_DRIVER
r 30-typecheck-all.txt npm run typecheck
r 31-contracts.txt npm test -w @rideguard/contracts
echo "### $(date '+%F %T %Z') ALL DONE" >> $OUT/SUMMARY.txt
