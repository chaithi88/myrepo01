#!/bin/bash
# P2-058s re-run on 9d518a9 (sql.js + PGlite)
W=/workspace/rideguard-wt-security-p2058s; S=/workspace/scratch-p2058s; O=$S/run2
cd $W/services/cloud-api
H=$(git rev-parse HEAD)
hdr(){ echo "# reviewed=$H driver=$1 started=$(date -Is)"; }
for d in sqljs pglite; do
  { hdr $d; CLOUD_DB_DRIVER=$d npm test 2>&1; echo exit=$?; } > $O/npm-test-$d.log
  { hdr $d; CLOUD_DB_DRIVER=$d node --import tsx --test test/dismissal-row-count-p2-058.test.ts 2>&1; echo exit=$?; } > $O/focused-p2058-$d.log
  for p in p2058s p2042f-regress p2054s-regress p2055s-regress p2057s-regress; do
    { hdr $d; PROBE_DRIVER=$d PROBE_ROUNDS=12 node --import tsx --test $S/probe-$p.test.mts 2>&1; echo exit=$?; } > $O/probe-$p-$d.log
  done
done
{ hdr tsc; npx tsc --noEmit -p . 2>&1; echo exit=$?; } > $O/tsc-cloud-api.log
echo ALLDONE > $O/DONE
