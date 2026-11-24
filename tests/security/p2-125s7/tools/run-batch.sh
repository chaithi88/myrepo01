#!/usr/bin/env bash
# P2-125s7. usage: run-batch.sh <subdir> <label> <target-root> <expect fixed|baseline> "<drivers>" "<probe basenames>"
# Sequential. One summary line per leg in <subdir>/BATCH-SUMMARY.txt. Never aborts on a failing leg (exit codes recorded).
W=/workspace/rideguard-wt-security-p2125s7; EVD=${EVD:-evidence/test-runs/2026-11-23-p2-125s7-security-p2123m-recheck}
SUB="$1"; LABEL="$2"; TARGET="$3"; EXPECT="$4"; DRVS="$5"; PROBES="$6"; cd $W
OUT=$EVD/$SUB; mkdir -p $OUT; export PROBE_JSON_DIR=$W/$OUT/json; mkdir -p $PROBE_JSON_DIR
SUM=$OUT/BATCH-SUMMARY.txt; echo "# batch $(date '+%F %T %Z') label=$LABEL target=$(git -C $TARGET rev-parse --short HEAD) expect=$EXPECT drivers=$DRVS" >> $SUM
for d in $DRVS; do for t in $PROBES; do
  P=""; for dir in p2-125s7 p2-125s6 p2-125s5 p2-125s4 p2-125s3 p2-125s2 .; do [ -f tests/security/$dir/$t.test.mts ] && { P=tests/security/$dir/$t.test.mts; break; }; done
  [ -n "$P" ] || { echo "$d $t exit=NOTFOUND" >> $SUM; continue; }
  tests/security/p2-125s7/tools/run-leg.sh $P $d $OUT/$t-$LABEL-$d.log $EXPECT $TARGET > /tmp/leg-s7.out 2>&1; rc=$?
  echo "$d $t exit=$rc $(grep -aE '^ℹ (tests|pass|fail) ' $OUT/$t-$LABEL-$d.log | tr '\n' ' ') $(grep -aoE '(BAD|FINDINGS)\([0-9]+\)' $OUT/$t-$LABEL-$d.log | sort -u | tr '\n' ' ')" >> $SUM
done; done
echo "# done $(date '+%F %T %Z')" >> $SUM
