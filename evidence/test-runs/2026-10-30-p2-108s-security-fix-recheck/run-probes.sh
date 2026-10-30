#!/bin/bash
# P2-108s sequential probe runner: run-probes.sh <driver> [suffix]. One file at a time, --test-concurrency=1.
# Fixed-mode env for the ported P2-106s probes: PROBE_NF16=fixed PROBE_NF13=fixed (inv), PROBE_FIXED=1 (p2106s-tokens).
D=$1; S=${2:-}; W=/workspace/rideguard-wt-security-p2108s; E=$W/evidence/test-runs/2026-10-30-p2-108s-security-fix-recheck; H=$(git -C $W rev-parse HEAD)
P=$(git -C $W rev-parse 1db6e61)
cd $W/services/cloud-api
for p in ${PROBES:-p2108s-tokens p2108s-nf16 p2106s-inv p2106s-tokens p2106s-nf16 p2101s p2101s-nf10 p2101s-nf11 p2091s-nf9 p2091s p2099-recheck p2088s4 p2088s3 p2088s2 p2088s p2086s p2084s-release p2084s p2083s p2082s p2081s p2079s}; do
  L=$E/probe-$p$S-$D.log; echo "# product=$P (tree HEAD=$H, evidence-only commits on top) driver=$D PROBE_N2=${PROBE_N2:-default} PROBE_N3=${PROBE_N3:-default} NF16=fixed NF13=fixed FIXED=1" > $L
  PROBE_DRIVER=$D PROBE_NF16=fixed PROBE_NF13=fixed PROBE_FIXED=1 timeout 2400 node --import tsx --test --test-concurrency=1 $E/probe-$p.test.mts >> $L 2>&1
  echo "$p $D exit=$? $(grep -E '^# (pass|fail) ' $L | tr '\n' ' ')"
done
