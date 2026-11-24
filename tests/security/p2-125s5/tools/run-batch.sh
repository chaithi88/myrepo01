#!/usr/bin/env bash
# usage: run-batch.sh <subdir> <label> <target-root> <expect fixed|baseline> "<drivers>" "<probe basenames (tests/security/<n>.test.mts)>"
# Sequential. One summary line per leg in <subdir>/BATCH-SUMMARY.txt. Never aborts on a failing leg (exit codes recorded).
W=/workspace/rideguard-wt-security-p2125s5; EVD=${EVD:-evidence/test-runs/2026-11-20-p2-125s5-security-p2123k-a-recheck}
SUB="$1"; LABEL="$2"; TARGET="$3"; EXPECT="$4"; DRVS="$5"; PROBES="$6"; cd $W
OUT=$EVD/$SUB; mkdir -p $OUT; export PROBE_JSON_DIR=$W/$OUT/json; mkdir -p $PROBE_JSON_DIR
SUM=$OUT/BATCH-SUMMARY.txt; echo "# batch $(date '+%F %T %Z') label=$LABEL target=$(git -C $TARGET rev-parse --short HEAD) expect=$EXPECT" >> $SUM
for d in $DRVS; do for t in $PROBES; do
  f=$t; [ -f tests/security/$t.test.mts ] && P=tests/security/$t.test.mts || { [ -f tests/security/p2-125s5/$t.test.mts ] && P=tests/security/p2-125s5/$t.test.mts || { [ -f tests/security/p2-125s4/$t.test.mts ] && P=tests/security/p2-125s4/$t.test.mts || { [ -f tests/security/p2-125s2/$t.test.mts ] && P=tests/security/p2-125s2/$t.test.mts || P=tests/security/p2-125s3/$t.test.mts; }; }; }
  tests/security/p2-125s5/tools/run-leg.sh $P $d $OUT/$t-$LABEL-$d.log $EXPECT $TARGET > /tmp/leg-s5.out 2>&1; rc=$?
  echo "$d $t exit=$rc $(grep -aE '^ℹ (tests|pass|fail) ' $OUT/$t-$LABEL-$d.log | tr '\n' ' ')" >> $SUM
done; done
echo "# done $(date '+%F %T %Z')" >> $SUM
