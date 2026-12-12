#!/usr/bin/env bash
# P2-131s-d07 sequential batch. usage: run-batch.sh <label> "<drivers>" "<probe basenames>" [target-worktree]
# Target runtime defaults to this worktree (d07af09b). Strictly sequential (OOM lesson).
set -u; W=/workspace/rideguard-wt-security-p131s-d07; M="$W"; [ $# -ge 4 ] && M="$4"; cd $W; LABEL=$1; DRVS=$2; PROBES=$3
OUT=evidence/test-runs/2026-12-12-p2-131s-security-recheck-d07af09b/$LABEL; mkdir -p $OUT; SUM=$OUT/BATCH-SUMMARY.txt; echo "# batch $(date '+%F %T %Z') target=$(git -C $M rev-parse --short HEAD) probes-from=$(git -C $W rev-parse --short HEAD) drivers=$DRVS" >> $SUM
for d in $DRVS; do for t in $PROBES; do
  P=""; for dir in p2-131s-d07 p2-131bc p2-125s7 p2-125s6 p2-125s5 p2-125s4 p2-125s3 p2-125s2 .; do [ -f tests/security/$dir/$t.test.mts ] && { P=tests/security/$dir/$t.test.mts; break; }; done
  [ -n "$P" ] || { echo "$d $t exit=NOTFOUND" >> $SUM; continue; }
  tests/security/p2-131s-d07/tools/run-leg.sh $P $d $W/$OUT/$t-$d.log fixed $M > /tmp/leg-p2131s-d07.out 2>&1; rc=$?
  nf=$(grep -ac '=> FAIL' $OUT/$t-$d.log); echo "$d $t exit=$rc FAILlines=$nf $(grep -aE '^ℹ (tests|pass|fail) ' $OUT/$t-$d.log | tr '\n' ' ') $(grep -aoE '(BAD|FINDINGS)\([0-9]+\)' $OUT/$t-$d.log | sort -u | tr '\n' ' ')" >> $SUM
done; done
echo "# done $(date '+%F %T %Z')" >> $SUM
