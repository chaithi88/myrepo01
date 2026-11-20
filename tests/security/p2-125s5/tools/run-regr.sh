#!/usr/bin/env bash
# P2-125s5 item 8/9 + C14: regression on 6de37649, 3 drivers, sequential (full lockstress 180, NF-22 144 races on pg)
cd /workspace/rideguard-wt-security-p2125s5; T=tests/security/p2-125s5/tools; W=$PWD
unset RG_QA_PG_DB_PREFIX RG_QA_TASK RG_TEST_TCP_PG CLOUD_DATABASE_URL
$T/run-batch.sh fixed regr6de37649 $W fixed "pg pglite sqljs" "p2-125s-r2-nf14 regr-p2115s-nf18-oracle-VERBATIM p2-125s-r2-races p2-125s-r2-nf20-delegate p2-125s3-lockstress p2-125s-r2-nf21-repro p2-125s3-nf21-consistency p2-125s-r2-samekey p2-125s-r2-p2123e-races p2-125s-recheck p2-125s4-nf22 p2-125s4-nf23 p2-125s4-audit p2-125s4-elines-p2123j p2-125s2-lazy-expiry-claims"
$T/run-batch.sh fixed recheck6de37649 $W fixed "pg pglite sqljs" "p2-125s3-nf19-sweep p2-125s3-nf19-body"
$T/run-batch.sh fixed recheck6de37649 $W fixed "pg" "p2-125s3-cisites"
echo REGR-ALLDONE >> evidence/test-runs/2026-11-20-p2-125s5-security-p2123k-a-recheck/fixed/BATCH-SUMMARY.txt
