#!/usr/bin/env bash
# regression probes (NF-10/11/16/17, P2-112s, P2-112s case matrix (current contract reject422), P2-113s uuid-case) against <target-root>, 3 drivers, sequential.
set -u
W=/workspace/rideguard-wt-security-p2125s; OUT="$1"; TARGET="$2"; EXPECT="${3:-fixed}"; cd $W
export PROBE_JSON_DIR=$W/$OUT/json PROBE_LEGACY_SESSIONS=1 PROBE_CASE_EXPECT=reject422; mkdir -p $PROBE_JSON_DIR
SHA=$(git -C $TARGET rev-parse --short HEAD); SUM=$W/$OUT/REGR-BATCH-SUMMARY-$SHA.txt; echo "# regr batch $(date '+%F %T %Z') target=$SHA expect=$EXPECT" > $SUM
for d in sqljs pglite pg; do
 for t in regr-probe-p2101s-nf10 regr-probe-p2101s-nf11 regr-probe-p2108s-nf16 regr-probe-p2111s-nf17 regr-probe-p2112s regr-probe-p2112s-case regr-probe-p2113s-uuidcase; do
  tests/security/tools/run-leg.sh tests/security/$t.test.mts $d $OUT/$t-$EXPECT-$SHA-$d.log $EXPECT $TARGET > /tmp/leg.out 2>&1; rc=$?
  echo "$d $t exit=$rc $(grep -aE '^ℹ (tests|pass|fail) ' $OUT/$t-$EXPECT-$SHA-$d.log | tr '\n' ' ')" >> $SUM
 done
done
echo "# done $(date '+%F %T %Z')" >> $SUM
