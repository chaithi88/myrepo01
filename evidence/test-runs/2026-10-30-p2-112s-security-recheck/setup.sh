#!/bin/bash
# P2-112s setup: npm ci + full build in the b2e01c1f worktree (W passed explicitly to build-all.sh), sequential.
D=$(dirname $(readlink -f $0)); W=/workspace/rideguard-wt-security-p2112s; TAG=b2e01c1f
(cd $W && echo "# W=$W HEAD=$(git rev-parse HEAD)" && npm ci --no-audit --no-fund 2>&1 | tail -5; echo "npm ci exit=${PIPESTATUS[0]}") > $D/npm-ci-$TAG.log 2>&1
W=$W TAG=$TAG bash $D/build-all.sh > $D/build-all-$TAG.log 2>&1
echo "$TAG: $(tail -1 $D/npm-ci-$TAG.log) build-tree=$(head -1 $D/build-all-$TAG.log) ok=$(grep -c '^BUILD @.*exit=0' $D/build-all-$TAG.log) fail=$(grep '^BUILD @' $D/build-all-$TAG.log | grep -vc 'exit=0')"
echo SETUPDONE
