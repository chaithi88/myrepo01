#!/usr/bin/env bash
# P2-125s5: Backend oracles (p2-107, p2-104 expiry+import, audit-coverage-p2-123j, ar-au-obs-p2-123k, consumed-verification-p2-123e) on sqljs+pglite+pg (RG_TEST_TCP_PG=1, throwaway 55896)
W=${1:-/workspace/rideguard-wt-security-p2125s5}; OUT=${2:-$W/evidence/test-runs/2026-11-20-p2-125s5-security-p2123k-a-recheck/suites/oracles}; mkdir -p $OUT
unset RG_QA_PG_DB_PREFIX RG_QA_TASK CLOUD_DATABASE_URL CLOUD_DB_DRIVER
set -a; . ${PG_BASE:-/tmp/pg-p2125s5-r}/env; set +a
case "$RG_QA_PG_ADMIN_URL" in *127.0.0.1:55896/*) ;; *) echo "REFUSE admin url"; exit 9;; esac
export RG_TEST_TCP_PG=1 RG_QA_PG_DB_PREFIX=rg_sec_p2125s5_or
for t in ${ORACLES:-invitation-decide-atomic-p2-107 invitation-expiry-p2-104 invitation-import-iso-p2-104 audit-coverage-p2-123j ar-au-obs-p2-123k consumed-verification-p2-123e}; do
  f=$W/services/cloud-api/test/$t.test.ts; [ -f $f ] || { echo "$t MISSING" >> $OUT/SUMMARY.txt; continue; }
  ( cd $W/services/cloud-api && timeout 900 node --import tsx --test test/$t.test.ts ) > $OUT/$t.log 2>&1; rc=$?
  echo "$(date '+%F %T %Z') $t exit=$rc $(grep -E '^ℹ (tests|pass|fail)' $OUT/$t.log | tr '\n' ' ') pgDriverMentions=$(grep -c '\bpg\b' $OUT/$t.log)" | tee -a $OUT/SUMMARY.txt
done
