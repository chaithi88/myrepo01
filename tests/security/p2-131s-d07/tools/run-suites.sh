#!/usr/bin/env bash
# P2-131s-d07: product suites on 95074a29 product code (my branch adds tests/evidence only), strictly sequential.
set -u; W=/workspace/rideguard-wt-security-p131s-d07; cd $W; S=$W/evidence/test-runs/2026-12-12-p2-131s-security-recheck-95074a29/suites; mkdir -p $S; L=$S/SUITES-LOG.txt
for v in $(env | grep -oE '^(RG_|DB_|CLOUD_)[A-Z_]*'); do unset $v; done
ts(){ date '+%F %T %Z'; }; run(){ n=$1; shift; echo "[$(ts)] START $n" >> $L; "$@" > $S/$n.log 2>&1; rc=$?; echo "[$(ts)] END $n exit=$rc $(grep -aE '(ℹ|#) (tests|pass|fail|skipped|cancelled) [0-9]+' $S/$n.log | tail -5 | tr '\n' ' ')" >> $L; }
echo "[$(ts)] runtime=$(git rev-parse --short HEAD) product-diff-vs-95074a29=$(git diff --stat 95074a29 HEAD -- services packages database apps | wc -l)" >> $L
run tsc-cloud-api node_modules/.bin/tsc -p services/cloud-api/tsconfig.json --noEmit
run cloud-api-tests-sqljs bash -c 'cd services/cloud-api && node --import tsx --test --test-concurrency=1 test/*.test.ts'
run cloud-api-tests-pglite bash -c 'cd services/cloud-api && CLOUD_DB_DRIVER=pglite node --import tsx --test --test-concurrency=1 test/*.test.ts'
run backend-c5-c4-c3-tcp-pg bash -c 'set -a; . /tmp/pg-p2131s-d07/env; set +a; export RG_TEST_TCP_PG=1 RG_QA_PG_DB_PREFIX=rg_sec_p2131s_d07 RG_QA_TASK=P2-131s-d07 RG_QA_PG_GUARD_LOG='$S'/pg-guard-suite.jsonl; cd services/cloud-api && node --import tsx --test --test-concurrency=1 test/p2-131c5-confirm-physical-terminal.test.ts test/p2-131c4-terminal-all-modes-nf30.test.ts test/p2-131c3-nf33-nf30-nf31.test.ts test/p2-131c2-cancel-discard-revert.test.ts test/p2-131bc-dispositions-exit-close.test.ts test/au3-audit-p2-123k.test.ts test/p2-123m-s6-followup.test.ts'
run contracts-tests bash -c 'cd packages/contracts && npm run test'
for f in $S/*.log $S/*.jsonl; do [ -f "$f" ] && sed -E 's#(postgresql://[^:]+:)[^@]+@#\1***@#g' -i $f; done
echo "ALLDONE $(ts)" >> $L
