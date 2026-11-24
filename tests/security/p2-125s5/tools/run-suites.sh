#!/usr/bin/env bash
# P2-125s5 suites. Args: [worktree] [suites-dir] [cloud-only]. Default worktree = s4 (product 23f16cb2); control = ...-control (86c7b76f). Sequential. No pg env (unset), PGlite in-memory via test helpers.
set -u; W=${1:-/workspace/rideguard-wt-security-p2125s5}; S=${2:-/workspace/rideguard-wt-security-p2125s5/evidence/test-runs/2026-11-20-p2-125s5-security-p2123k-a-recheck/suites}; ONLY=${3:-}; mkdir -p $S; cd $W
echo "[$(date '+%F %T %Z')] worktree=$W head=$(git rev-parse --short HEAD)" >> $S/SUITES-LOG.txt
unset RG_QA_PG_ADMIN_URL CLOUD_DATABASE_URL RG_TEST_TCP_PG CLOUD_DB_DRIVER
L=$S/SUITES-LOG.txt; ts(){ date '+%F %T %Z'; }
run(){ n=$1; shift; echo "[$(ts)] START $n :: $*" >> $L; "$@" > $S/$n.log 2>&1; rc=$?; echo "[$(ts)] END $n exit=$rc" >> $L; }
PGD=$W/infra/pglite/data; echo "[$(ts)] pglite default data dir before: $(ls -la --time-style=full-iso $PGD 2>&1 | head -3 | tr '\n' ' ')" >> $L
run build-ui-api-client bash -c 'npm run build -w @rideguard/ui && npm run build -w @rideguard/api-client'
run tsc-cloud-api npm run typecheck -w @rideguard/cloud-api
run cloud-api-tests-sqljs-default bash -c 'cd services/cloud-api && node --import tsx --test --test-concurrency=3 test/*.test.ts'
run cloud-api-tests-pglite bash -c 'cd services/cloud-api && CLOUD_DB_DRIVER=pglite node --import tsx --test --test-concurrency=3 test/*.test.ts'
[ "$ONLY" = cloud-only ] && { echo ALLDONE >> $L; exit 0; }
run rcc-typecheck npm run typecheck -w @rideguard/rcc
run rcc-tests npm run test -w @rideguard/rcc
run teacher-web-typecheck npm run typecheck -w @rideguard/teacher-web
run teacher-web-tests-tap bash -c 'cd apps/teacher-web && node --import tsx --test --test-reporter=tap test/api-client.test.ts test/enhanced-verification.test.ts test/freshness.test.ts test/dismissal-outcome.test.ts test/classroom-filter.test.ts test/hold-reason.test.ts test/hold-retain-gate.test.ts test/pickup-hold-visibility.test.ts test/guardian-arrival.test.ts test/pickup-school-scope.test.ts test/live-test-guard.test.ts test/seed-guard.test.ts test/guardian-pickup.test.ts test/ready-card-split.test.ts test/qr-token-field.test.tsx test/cross-school-copy.test.ts test/guardian-panel-party.test.tsx test/validate-reason-p2112t.test.ts test/driver-verification-p2127t.test.ts test/live-school-date-p2127u.test.ts test/revision-fallback-p2120g.test.ts'
run parent-web-typecheck npm run typecheck -w @rideguard/parent-web
run parent-web-tests npm run test -w @rideguard/parent-web
run contracts-tests npm run test -w @rideguard/contracts
echo "[$(ts)] pglite default data dir after: $(ls -la --time-style=full-iso $PGD 2>&1 | head -3 | tr '\n' ' ')" >> $L
echo ALLDONE >> $L
