#!/bin/bash
# P2-101s sequential: probes on sqljs, pglite, pg (one file at a time), Backend's P2-101 tests on pg, then cloud-api tsc + npm tests, then web/contract tests.
W=/workspace/rideguard-wt-security-p2101s; E=$W/evidence/test-runs/2026-10-25-p2-101s-security-recheck; cd $E
bash run-probes.sh sqljs; bash run-probes.sh pglite
( source pg-env.sh > pg-preconnect-guard.log 2>&1 && cat pg-preconnect-guard.log && bash run-probes.sh pg )
