#!/usr/bin/env bash
# usage: runpasses.sh <prefix> <n> [driver]  — fresh API+data per pass, apps already up.
W=/workspace/rideguard-wt-qa-p2088pm; E=$W/evidence/test-runs/2026-10-25-p2-035-flake-triage; S=$E/scripts
prefix=$1; n=$2; drv=${3:-pglite}
for i in $(seq 1 $n); do
  echo "== $prefix-$i $(date '+%F %T %Z')"; uptime
  $S/stack.sh api $prefix-$i $drv || exit 9
  $S/e2e.sh $prefix-$i tests/e2e/specs/p2-035-delegate-journey.spec.ts
  $S/stack.sh api-down; sleep 2
done
