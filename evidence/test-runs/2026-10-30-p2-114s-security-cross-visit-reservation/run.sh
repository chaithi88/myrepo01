#!/bin/bash
# P2-114s runner. Usage: [PROBES="..."] bash run.sh <sqljs|pglite|pg> [suffix]. Product tree = e87e7be9 detached worktree. Sequential.
D=$1; S=${2:-}; E=$(dirname $(readlink -f $0)); T=e87e7be9; W=/workspace/rideguard-wt-security-p2112s-e87
H=$(git -C $W rev-parse HEAD); PD=$(git -C $W diff --name-only $T HEAD -- . | wc -l)
for p in ${PROBES:-p2114s}; do
  f=$E/probe-$p.test.mts; L=$E/probe-$p-$T$S-$D.log
  echo "# product=$T (worktree HEAD=$H, diff vs $T: $PD files) tree=$W driver=$D probe=$(basename $f)" > $L
  (cd $W/services/cloud-api && PROBE_ROOT=$W/services/cloud-api PROBE_DRIVER=$D node --import tsx --test --test-concurrency=1 $f >> $L 2>&1); x=$?
  echo "$p $T$S $D exit=$x $(grep -E '^# (pass|fail) ' $L | tr '\n' ' ')"
done
