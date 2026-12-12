#!/usr/bin/env bash
set -uo pipefail
W=/workspace/rideguard-wt-backend-P2-131c3; EV=/workspace/rideguard-wt-backend-P2-131c3/evidence/test-runs/2026-12-12-P2-131c3-backend; mkdir -p $EV/logs/probes
unset RG_QA_PG_DB_PREFIX RG_QA_TASK RG_TEST_TCP_PG CLOUD_DATABASE_URL CLOUD_DB_DRIVER
SUM=$EV/logs/probes/PROBES-SUMMARY.txt; : > $SUM
run() { local f="$1" d="$2"; local n=$(basename $f .test.mts); local out=$EV/logs/probes/$n-$d.log
  ( export PROBE_DRIVER=$d PROBE_EXPECT=fixed PROBE_ROOT=$W/services/cloud-api PROBE_JSON_DIR=$EV/logs/probes/json
    if [ $d = pg ]; then set -a; . /tmp/pg-p2131c3-backend/env; set +a; export CLOUD_DB_DRIVER=pg; ss -ltn | grep -q ":55963 " || { echo FAIL-LOUD pg down > $out; exit 97; }; else export CLOUD_DB_DRIVER=sqljs; fi
    echo "# CMD PROBE_DRIVER=$d PROBE_EXPECT=fixed PROBE_ROOT=<wt>/services/cloud-api node --import tsx --test $f" > $out
    echo "# START $(date '+%F %T %Z')" >> $out
    cd $W && timeout 900 node --import tsx --test $f >> $out 2>&1; rc=$?; echo "# EXIT $rc $(date '+%F %T %Z')" >> $out; exit $rc )
  local rc=$?; sed -E 's#(postgresql://[^:]+:)[^@]+@#\1***@#g' -i $out
  echo "$n $d exit=$rc $(grep -aE '^ℹ (tests|pass|fail|skipped) ' $out | tr '\n' ' ')" >> $SUM; }
for f in tests/security/p2-131bc/p2-131bc-c2-writers.test.mts tests/security/p2-131bc/p2-131bc-new-writers.test.mts tests/security/p2-125s2/p2-125s2-authz-revision.test.mts tests/security/p2-125s2/p2-125s2-lazy-expiry-claims.test.mts; do
  for d in sqljs pglite pg; do run $f $d; done; done
cat $SUM