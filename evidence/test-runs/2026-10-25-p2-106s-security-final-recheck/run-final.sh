#!/bin/bash
# P2-106s resumed: after run-resume.sh, NF-16 anatomy probe on 3 drivers (sequential), then pg teardown check is manual, then regression.
E=/workspace/rideguard-wt-security-final/evidence/test-runs/2026-10-25-p2-106s-security-final-recheck; cd $E
while ! grep -q PGDONE runner-pg.out 2>/dev/null; do sleep 15; done
for d in sqljs pglite; do PROBES=p2106s-nf16 bash run-probes.sh $d; done > runner-nf16.out 2>&1
( source pg-env.sh >/dev/null 2>&1 && PROBES=p2106s-nf16 bash run-probes.sh pg ) >> runner-nf16.out 2>&1
echo NF16DONE >> runner-nf16.out
