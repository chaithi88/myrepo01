#!/bin/bash
# P2-106s sequential probe runner: run-probes.sh <driver> [suffix]. One file at a time, --test-concurrency=1.
D=$1; S=${2:-}; W=/workspace/rideguard-wt-security-final; E=$W/evidence/test-runs/2026-10-25-p2-106s-security-final-recheck; H=$(git -C $W rev-parse HEAD)
cd $W/services/cloud-api
for p in ${PROBES:-p2106s-inv p2106s-tokens p2101s p2101s-nf10 p2101s-nf11 p2091s-nf9 p2091s p2099-recheck p2088s4 p2088s3 p2088s2 p2088s p2086s p2084s-release p2084s p2083s p2082s p2081s p2079s}; do
  L=$E/probe-$p$S-$D.log; echo "# reviewed=$H driver=$D PROBE_ROUNDS=${PROBE_ROUNDS:-default} PROBE_N2=${PROBE_N2:-default} PROBE_N3=${PROBE_N3:-default}" > $L
  PROBE_DRIVER=$D timeout 2400 node --import tsx --test --test-concurrency=1 $E/probe-$p.test.mts >> $L 2>&1
  echo "$p $D exit=$? $(grep -E '^# (pass|fail) ' $L | tr '\n' ' ')"
done
