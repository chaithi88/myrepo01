#!/usr/bin/env bash
# P2-131bc sequential regression batch of the s2..s7 + top-level security probes on the c2 merge candidate 3f1c8781. usage: run-batch.sh <label> "<drivers>" "<probe basenames>"
set -u; W=/workspace/rideguard-wt-security-p2131bc; M=/workspace/rideguard-wt-security-p2131bc-mutant; cd $W; LABEL=$1; DRVS=$2; PROBES=$3
OUT=evidence/test-runs/2026-12-03-p2-131bc-security-probe-ruling/$LABEL; mkdir -p $OUT; SUM=$OUT/BATCH-SUMMARY.txt; echo "# batch $(date '+%F %T %Z') target=$(git -C $M rev-parse --short HEAD) drivers=$DRVS" >> $SUM
for d in $DRVS; do for t in $PROBES; do
  P=""; for dir in p2-131bc p2-125s7 p2-125s6 p2-125s5 p2-125s4 p2-125s3 p2-125s2 .; do [ -f tests/security/$dir/$t.test.mts ] && { P=tests/security/$dir/$t.test.mts; break; }; done
  [ -n "$P" ] || { echo "$d $t exit=NOTFOUND" >> $SUM; continue; }
  tests/security/p2-131bc/tools/run-leg.sh $P $d $W/$OUT/$t-$d.log fixed $M > /tmp/leg-p2131bc.out 2>&1; rc=$?
  nf=$(grep -ac '=> FAIL' $OUT/$t-$d.log); echo "$d $t exit=$rc FAILlines=$nf $(grep -aE '^ℹ (tests|pass|fail) ' $OUT/$t-$d.log | tr '\n' ' ') $(grep -aoE '(BAD|FINDINGS)\([0-9]+\)' $OUT/$t-$d.log | sort -u | tr '\n' ' ')" >> $SUM
done; done
echo "# done $(date '+%F %T %Z')" >> $SUM
