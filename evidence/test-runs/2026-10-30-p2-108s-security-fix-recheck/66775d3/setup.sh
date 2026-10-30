#!/bin/bash
# P2-108s phase 2 setup: npm ci + full build in the 66775d3 and d8a7a17 (pre-fix control) worktrees, sequential.
D=$(dirname $(readlink -f $0))
for pair in "66775d3:/workspace/rideguard-wt-security-p2108s-66775d3" "d8a7a17:/workspace/rideguard-wt-security-p2108s-demo"; do
  TAG=${pair%%:*}; W=${pair#*:}
  (cd $W && echo "# $TAG HEAD=$(git rev-parse HEAD)" && npm ci --no-audit --no-fund 2>&1 | tail -5; echo "npm ci exit=${PIPESTATUS[0]}") > $D/npm-ci-$TAG.log 2>&1
  W=$W TAG=$TAG bash $D/build-all.sh > $D/build-all-$TAG.log 2>&1
  echo "$TAG: $(tail -1 $D/npm-ci-$TAG.log) builds-ok=$(grep -c 'exit=0' $D/build-all-$TAG.log) builds-fail=$(grep 'BUILD' $D/build-all-$TAG.log | grep -vc 'exit=0')"
done
echo SETUPDONE
