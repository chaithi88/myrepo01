#!/bin/bash
# Sequential probe runner: run-probes.sh <driver>. One file at a time, --test-concurrency=1.
D=$1; W=/workspace/rideguard-wt-security-p2088s4; E=$W/evidence/test-runs/2026-10-16-p2-088s4-security-recheck; H=$(git -C $W rev-parse HEAD)
cd $W/services/cloud-api
for p in ${PROBES:-p2088s4}; do
  L=$E/probe-$p-$D.log; echo "# reviewed=$H driver=$D" > $L
  PROBE_DRIVER=$D timeout 1200 node --import tsx --test --test-concurrency=1 $E/probe-$p.test.mts >> $L 2>&1
  echo "$p $D exit=$? $(grep -E '^# (pass|fail) ' $L | tr '\n' ' ')"
done
