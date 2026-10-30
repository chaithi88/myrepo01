#!/bin/bash
# sequential: e87e7be9 full suites, then 44cab34b npm ci + build + affected suites
D=/workspace/rideguard-wt-security-p2112s/evidence/test-runs/2026-10-30-p2-112s-security-recheck
bash $D/e87e7be9/run-regression-e87e7be9.sh
W=/workspace/rideguard-wt-security-p2112s-44c; TAG=44cab34b
(cd $W && echo "# W=$W HEAD=$(git rev-parse HEAD)" && npm ci --no-audit --no-fund 2>&1 | tail -5; echo "npm ci exit=${PIPESTATUS[0]}") > $D/44cab34b/npm-ci-$TAG.log 2>&1
W=$W TAG=$TAG bash $D/build-all.sh > $D/44cab34b/build-all-$TAG.log 2>&1
echo "44c build ok=$(grep -c '^BUILD @.*exit=0' $D/44cab34b/build-all-$TAG.log)"
bash $D/44cab34b/run-suites-44cab34b.sh
echo CHAINDONE
