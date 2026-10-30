#!/bin/bash
# P2-106s sequential: probes on sqljs, then pglite, then pg (one file at a time, --test-concurrency=1).
W=/workspace/rideguard-wt-security-final; E=$W/evidence/test-runs/2026-10-25-p2-106s-security-final-recheck; cd $E
bash run-probes.sh sqljs > runner-sqljs.out 2>&1; bash run-probes.sh pglite > runner-pglite.out 2>&1
( source pg-env.sh > pg-preconnect-guard.log 2>&1 && cat pg-preconnect-guard.log && bash run-probes.sh pg ) > runner-pg.out 2>&1
echo PGDONE >> runner-pg.out
