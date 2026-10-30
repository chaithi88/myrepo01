#!/bin/bash
# P2-115b: run the UNEDITED P2-114s oracle probe (PROBE_EXPECT=fixed) one case per process (fresh DB each), because the
# probe reuses Riley on one school date across all cases and race rounds with no reset: after the first release every
# later release of Riley that day is (correctly) refused, so I7 "exactly one 200 per round" and the S stale-row case
# are unsatisfiable in one process post-fix. Race cases: 1 round per process, repeated N times (pg 24/12, else 6/4).
# Usage: bash oracle-isolated.sh <sqljs|pglite|pg> <outfile>    (run from services/cloud-api, pg env sourced)
D=$1; OUT=$2; PR=$(readlink -f ../../evidence/test-runs/2026-10-30-p2-114s-security-cross-visit-reservation/probe-p2114s-guardian.test.mts)
if [ "$D" = pg ]; then N2=24; N3=12; else N2=6; N3=4; fi
run() { local pat=$1; local x; PROBE_ROOT=$PWD PROBE_DRIVER=$D PROBE_EXPECT=fixed PROBE_R2=1 PROBE_R3=1 node --import tsx --test --test-concurrency=1 --test-name-pattern="$pat|verdict" $PR > /tmp/p2115b/oi.log 2>&1; x=$?
  local rowl=$(grep -oE "PROBE\[$D\] [A-Z][A-Z0-9 x]* :: .*" /tmp/p2115b/oi.log | head -1 | cut -c1-330); local bad=$(grep -oE "BAD=.*" /tmp/p2115b/oi.log | cut -c1-300)
  echo "[$pat] exit=$x $(grep -E '^# (pass|fail) ' /tmp/p2115b/oi.log | tr '\n' ' ') $bad | $rowl" >> $OUT; return $x; }
echo "# oracle isolated driver=$D probe sha256=$(sha256sum $PR | cut -c1-16) start $(date '+%F %T %Z')" >> $OUT
fails=0
for c in '^G1 ' '^G2 ' '^G3 ' '^STD ' '^S stale'; do run "$c" || fails=$((fails+1)); done
for i in $(seq 1 $N2); do run '^GR race 1x2' || fails=$((fails+1)); run '^D race 1x2' || fails=$((fails+1)); done
for i in $(seq 1 $N3); do run '^GR race 1x3' || fails=$((fails+1)); run '^D race 1x3' || fails=$((fails+1)); done
echo "# driver=$D processes=$((5+2*N2+2*N3)) failing=$fails end $(date '+%F %T %Z')" >> $OUT
