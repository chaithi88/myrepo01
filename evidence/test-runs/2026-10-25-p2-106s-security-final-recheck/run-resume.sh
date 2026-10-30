#!/bin/bash
# P2-106s RESUMED run (Oct 30): remaining probes, strictly sequential (one file at a time, --test-concurrency=1).
# Phase 1 sqljs (rerun p2088s3 + the rest), phase 2 pglite (all), phase 3 pg (all; TCP 127.0.0.1:55882 throwaway, guard first).
E=/workspace/rideguard-wt-security-final/evidence/test-runs/2026-10-25-p2-106s-security-final-recheck; cd $E
ALL="p2106s-inv p2106s-tokens p2101s p2101s-nf10 p2101s-nf11 p2091s-nf9 p2091s p2099-recheck p2088s4 p2088s3 p2088s2 p2088s p2086s p2084s-release p2084s p2083s p2082s p2081s p2079s"
PROBES="p2088s3 p2088s2 p2088s p2086s p2084s-release p2084s p2083s p2082s p2081s p2079s" bash run-probes.sh sqljs > runner-sqljs-resume.out 2>&1; echo SQLJSDONE >> runner-sqljs-resume.out
PROBES="p2106s-tokens ${ALL#p2106s-inv p2106s-tokens }" bash run-probes.sh pglite > runner-pglite.out 2>&1; echo PGLITEDONE >> runner-pglite.out
( source pg-env.sh > pg-preconnect-guard-resume.log 2>&1 && cat pg-preconnect-guard-resume.log && PROBES="p2106s-tokens ${ALL#p2106s-inv p2106s-tokens }" bash run-probes.sh pg && PROBES=p2106s-inv bash run-probes.sh pg -run2 ) > runner-pg.out 2>&1
echo PGDONE >> runner-pg.out
