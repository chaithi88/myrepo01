#!/usr/bin/env bash
# Runs the regression + E-matrix legs against the INTEGRATED SHA worktree (default d0d25eb5) sequentially. usage: run-final-batch.sh <outdir> [target-root]
set -u
W=/workspace/rideguard-wt-security-p2125s; OUT="$1"; TARGET="${2:-/workspace/rideguard-wt-security-p2125s-final}"; cd $W
export PROBE_JSON_DIR=$W/$OUT/json; mkdir -p $PROBE_JSON_DIR
SUM=$W/$OUT/BATCH-SUMMARY.txt; echo "# batch $(date '+%F %T %Z') target=$(git -C $TARGET rev-parse --short HEAD)" > $SUM
for d in sqljs pglite pg; do
 for t in p2-125s-recheck p2-125s-r2-elines regr-probe-p2101s-nf10 regr-probe-p2101s-nf11 regr-probe-p2108s-nf16 regr-probe-p2111s-nf17 regr-probe-p2112s regr-probe-p2112s-case regr-probe-p2113s-uuidcase; do
  tests/security/tools/run-leg.sh tests/security/$t.test.mts $d $OUT/$t-fixed-$(git -C $TARGET rev-parse --short HEAD)-$d.log fixed $TARGET > /tmp/leg.out 2>&1; rc=$?
  echo "$d $t exit=$rc $(grep -aE '^ℹ (tests|pass|fail) ' $OUT/$t-fixed-*-$d.log | tr '\n' ' ')" >> $SUM
 done
done
echo "# done $(date '+%F %T %Z')" >> $SUM
