#!/usr/bin/env bash
# P2-125s6 sequential run (one process at a time; parallel runs once caused an OOM kill). Commits after each milestone.
# Target = /workspace/rideguard-wt-security-p2125s6 (a6b68304 = runtime c5874ffa). Control = /workspace/rideguard-wt-security-p2125s5-kb (c8e0662e = runtime a6827d11).
set -u; W=/workspace/rideguard-wt-security-p2125s6; C=/workspace/rideguard-wt-security-p2125s5-kb; T=$W/tests/security/p2-125s6/tools; cd $W
EVD=evidence/test-runs/2026-11-23-p2-125s6-security-p2123l-recheck; L=$W/$EVD/RUN-LOG.txt; ts(){ date '+%F %T %Z'; }
unset RG_QA_PG_DB_PREFIX RG_QA_TASK RG_TEST_TCP_PG CLOUD_DATABASE_URL RG_QA_PG_ADMIN_URL CLOUD_DB_DRIVER PROBE_R2 PROBE_N PROBE_STRESS
[ "$(git -C $C rev-parse --short HEAD)" = c8e0662e ] || { echo "control not at c8e0662e" | tee -a $L; exit 9; }
S6="p2-125s6-nf24 p2-125s6-nf26 p2-125s6-nf27 p2-125s6-nf25 p2-125s6-c11 p2-125s6-rraw"
step(){ echo "[$(ts)] $*" >> $L; }
STEPS=${STEPS:-items control regr backend mig suites}
for s in $STEPS; do case $s in
items) step "START items (target, fixed, 3 drivers)"
  $T/run-batch.sh fixed s6-c5874ffa $W fixed "sqljs pglite pg" "$S6"
  PROBE_N=120 $T/run-batch.sh fixed s6-c5874ffa-N120 $W fixed "pg" "p2-125s6-nf25"
  step "END items"; $T/commit.sh "P2-125s6: items 1-5,7 on c5874ffa (3 drivers, NF-25 race x120 on pg)";;
control) step "START control (c8e0662e, baseline, 3 drivers)"
  $T/run-batch.sh control s6-ctl-c8e0662e $C baseline "sqljs pglite pg" "$S6"
  PROBE_N=120 $T/run-batch.sh control s6-ctl-c8e0662e-N120 $C baseline "pg" "p2-125s6-nf25"
  $T/run-batch.sh control s3cis-ctl-c8e0662e $C fixed "pg" "p2-125s3-cisites"
  step "END control"; $T/commit.sh "P2-125s6: control c8e0662e legs (gaps reproduced)";;
regr) step "START regression (target, fixed, 3 drivers)"
  $T/run-batch.sh regr regr-c5874ffa $W fixed "pg pglite sqljs" "p2-125s-r2-nf14 regr-p2115s-nf18-oracle-VERBATIM p2-125s-r2-races p2-125s-r2-nf20-delegate p2-125s3-lockstress p2-125s-r2-nf21-repro p2-125s3-nf21-consistency p2-125s-r2-samekey p2-125s-r2-p2123e-races p2-125s-recheck p2-125s4-nf22 p2-125s4-nf23 p2-125s4-audit p2-125s4-elines-p2123j p2-125s-e18-matrix p2-125s2-lazy-expiry-claims p2-125s2-authz-revision p2-125s3-nf19-sweep p2-125s3-nf19-body p2-125s5-ar p2-125s5-au3 p2-125s5-c10 p2-125s5-c11 p2-125s5-rawrow p2-125s5-obs10 p2-125s5-inv-ar-terminal"
  $T/run-batch.sh regr regr-c5874ffa $W fixed "pg" "p2-125s3-cisites"
  step "END regression"; $T/commit.sh "P2-125s6: regression legs on c5874ffa (3 drivers, lockstress 180, cisites 35 sites on pg)";;
backend) step "START backend oracles (sql.js + PGlite + throwaway pg)"; B=$W/$EVD/backend-oracles; mkdir -p $B
  for f in p2-123l-s5-hardening ar-au-obs-p2-123k invitation-decide-atomic-p2-107 invitation-expiry-p2-104 c10-forbidden-payload-p2-123k au3-audit-p2-123k; do
    ( cd services/cloud-api && timeout 900 node --import tsx --test test/$f.test.ts ) > $B/$f-sqljs-pglite.log 2>&1; echo "$f sqljs+pglite exit=$? $(grep -aE '^ℹ (tests|pass|fail) ' $B/$f-sqljs-pglite.log | tr '\n' ' ')" >> $B/SUMMARY.txt
    ( set -a; . /tmp/pg-p2125s6/env; set +a; export RG_TEST_TCP_PG=1 RG_QA_PG_DB_PREFIX=rg_sec_p2125s6 RG_QA_TASK=P2-125s6 RG_QA_PG_GUARD_LOG=$W/$EVD/pg-guard.jsonl; cd services/cloud-api && timeout 900 node --import tsx --test --test-name-pattern='\(pg\)' test/$f.test.ts ) > $B/$f-pg.log 2>&1; echo "$f pg exit=$? $(grep -aE '^ℹ (tests|pass|fail) ' $B/$f-pg.log | tr '\n' ' ')" >> $B/SUMMARY.txt
    sed -E 's#(postgresql://[^:]+:)[^@]+@#\1***@#g' -i $B/$f-pg.log
  done
  { echo "# edited-test oracle diff c8e0662e..c5874ffa (p2-107 / p2-104 untouched by P2-123l?)"; git diff --stat c8e0662e c5874ffa -- services/cloud-api/test/invitation-decide-atomic-p2-107.test.ts services/cloud-api/test/invitation-expiry-p2-104.test.ts; echo "# full test-dir delta"; git diff --stat c8e0662e c5874ffa -- services/cloud-api/test; echo "# ar-au-obs-p2-123k.test.ts assertion lines removed (- assert):"; git diff c8e0662e c5874ffa -- services/cloud-api/test/ar-au-obs-p2-123k.test.ts | grep -E '^-\s*assert' ; } > $B/test-diff.txt
  step "END backend"; $T/commit.sh "P2-125s6: Backend oracles (P2-123l, AR/AU/OBS, p2-107, p2-104, C10, AU-3) on 3 drivers";;
mig) step "START migration 0019 static + throwaway apply"; MG=$W/$EVD/migration; mkdir -p $MG
  ( set -a; . /tmp/pg-p2125s6/env; set +a; export RG_QA_PG_DB_PREFIX=rg_sec_p2125s6; node $W/tests/security/tools/mig0019-probe.mjs $W ) > $MG/mig0019-c5874ffa.log 2>&1; echo "exit=$?" >> $MG/mig0019-c5874ffa.log
  sed -E 's#(postgresql://[^:]+:)[^@]+@#\1***@#g' -i $MG/mig0019-c5874ffa.log
  { echo "# $(ts)"; echo "## git diff --stat c8e0662e a6b68304 -- database/ (empty = unchanged)"; git diff --stat c8e0662e a6b68304 -- database/; echo "## git diff --stat a6827d11 a6b68304 -- database/ docs/architecture/*openapi* packages/contracts (empty = unchanged)"; git diff --stat a6827d11 a6b68304 -- database/ packages/contracts; git diff --stat a6827d11 a6b68304 -- 'docs/**/*openapi*' '**/openapi*'; echo "## 0019 sha256 a6827d11 / c8e0662e / c5874ffa / worktree"; for r in a6827d11 c8e0662e c5874ffa; do git show $r:database/migrations/0019_p2_123d_session_release_recovery.sql | sha256sum; done; sha256sum < database/migrations/0019_p2_123d_session_release_recovery.sql; echo "## migrations count"; ls database/migrations | wc -l; echo "## route / role diff c8e0662e..c5874ffa (register.ts hunks + roles grep)"; git diff c8e0662e c5874ffa -- services/cloud-api/src/routes/register.ts | grep -E "^[-+].*(app\.(get|post|put|patch|delete)|requireRole|ROLES)" || echo "no route/role line changed"; git diff --stat c8e0662e c5874ffa -- services/cloud-api/src/auth; echo "## NF-28 verificationService evidenceReference lines"; git diff c8e0662e c5874ffa -- services/cloud-api/src/services/verificationService.ts | grep -n "evidenceReference"; grep -n "evidenceReference" services/cloud-api/src/services/verificationService.ts; echo "## auditEvent.ts (AU 26-key guard) diff c8e0662e..c5874ffa"; git diff --stat c8e0662e c5874ffa -- services/cloud-api/src/util/auditEvent.ts; } > $MG/static-scope.txt 2>&1
  step "END mig"; $T/commit.sh "P2-125s6: migration 0019 unchanged + clean throwaway apply/refuse/rollback; scope static checks";;
suites) step "START suites (sequential)"; $T/run-suites.sh; step "END suites"; $T/commit.sh "P2-125s6: full suites on a6b68304 (tsc, cloud-api sql.js, cloud-api PGlite, rcc, teacher-web TAP, parent-web, contracts)";;
esac; done
step "ALLDONE"
