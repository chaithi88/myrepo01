#!/bin/bash
# P2-111s setup: npm ci + full build in the efce4fd worktree (sequential). The 66775d3 control worktree (P2-108s) is already built.
D=$(dirname $(readlink -f $0)); W=/workspace/rideguard-wt-security-p2111s; TAG=efce4fd
(cd $W && echo "# $TAG HEAD=$(git rev-parse HEAD)" && npm ci --no-audit --no-fund 2>&1 | tail -5; echo "npm ci exit=${PIPESTATUS[0]}") > $D/npm-ci-$TAG.log 2>&1
W=$W TAG=$TAG bash $D/build-all.sh > $D/build-all-$TAG.log 2>&1
echo "$TAG: $(tail -1 $D/npm-ci-$TAG.log) builds-ok=$(grep -c 'BUILD.*exit=0' $D/build-all-$TAG.log) builds-fail=$(grep '^BUILD' $D/build-all-$TAG.log | grep -vc 'exit=0')"
echo "control 66775d3 worktree HEAD=$(git -C /workspace/rideguard-wt-security-p2108s-66775d3 rev-parse HEAD) dirty=$(git -C /workspace/rideguard-wt-security-p2108s-66775d3 status --porcelain --untracked-files=no | wc -l)"
echo SETUPDONE
