#!/usr/bin/env bash
# usage: run-full.sh lite|pg
set -uo pipefail
MODE=$1; W=/workspace/rideguard-wt-backend-P2-131c4; EV=/workspace/rideguard-wt-backend-P2-131c4/evidence/test-runs/2026-12-12-P2-131c4-backend; D=$EV/logs/full-$MODE; mkdir -p $D
cd $W/services/cloud-api
unset CLOUD_DATABASE_URL RG_TEST_TCP_PG
if [ $MODE = pg ]; then set -a; . /tmp/pg-p2131c4-backend/env; set +a; export RG_TEST_TCP_PG=1; ss -ltn | grep -q ":55964 " || { echo FAIL-LOUD pg down; exit 97; }; fi
S=$D/CHUNKS.txt; echo "# MODE=$MODE START $(date '+%F %T %Z') cmd per chunk: $([ $MODE = pg ] && echo 'RG_TEST_TCP_PG=1 RG_QA_PG_ADMIN_URL=<masked :55964> ')node --import tsx --test --test-concurrency=1 <2-3 files>" > $S
files=( $(ls test/*.test.ts) ); i=0; n=0
while [ $i -lt ${#files[@]} ]; do
  chunk="${files[@]:$i:3}"; n=$((n+1)); log=$D/chunk-$(printf %03d $n).log
  st=$(date '+%T'); timeout 1200 node --import tsx --test --test-concurrency=1 $chunk > $log 2>&1; rc=$?; en=$(date '+%T')
  sed -E 's#(postgresql://[^:]+:)[^@]+@#\1***@#g' -i $log
  echo "chunk $n rc=$rc $st-$en files=[$chunk] $(grep -aE '^ℹ (tests|pass|fail|skipped|cancelled|todo) ' $log | sed 's/ℹ //' | tr '\n' ' ')" >> $S
  i=$((i+3)); done
echo "# END $(date '+%F %T %Z')" >> $S
awk '/^chunk/{for(i=1;i<=NF;i++){if($i=="tests"){t+=$(i+1)} if($i=="pass"){p+=$(i+1)} if($i=="fail"){f+=$(i+1)} if($i=="skipped"){s+=$(i+1)} if($i=="cancelled"){c+=$(i+1)} if($i=="todo"){d+=$(i+1)}}} END{print "TOTAL tests="t" pass="p" fail="f" skipped="s" cancelled="c" todo="d}' $S >> $S
tail -2 $S; grep "rc=[^0]" $S | cut -c1-300