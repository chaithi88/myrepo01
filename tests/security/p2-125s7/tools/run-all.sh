#!/usr/bin/env bash
# P2-125s7 sequential run (one process at a time; parallel runs once caused an OOM kill). Commits after each milestone.
# Target = /workspace/rideguard-wt-security-p2125s7 (17ba855d = runtime a826b8c1). Control = /workspace/rideguard-wt-security-p2125s7-control (276e8fbd = runtime c5874ffa).
set -u; W=/workspace/rideguard-wt-security-p2125s7; C=/workspace/rideguard-wt-security-p2125s7-control; T=$W/tests/security/p2-125s7/tools; cd $W
EVD=evidence/test-runs/2026-11-23-p2-125s7-security-p2123m-recheck; L=$W/$EVD/RUN-LOG.txt; ts(){ date '+%F %T %Z'; }
unset RG_QA_PG_DB_PREFIX RG_QA_TASK RG_TEST_TCP_PG CLOUD_DATABASE_URL RG_QA_PG_ADMIN_URL CLOUD_DB_DRIVER PROBE_R2 PROBE_M PROBE_N PROBE_STRESS PROBE_AUDIT_DUMP_DIR
[ "$(git -C $C rev-parse --short HEAD)" = 276e8fbd ] || { echo "control not at 276e8fbd" | tee -a $L; exit 9; }
S6="p2-125s6-nf24 p2-125s6-nf26 p2-125s6-nf27 p2-125s6-nf25 p2-125s6-c11 p2-125s6-rraw"
step(){ echo "[$(ts)] $*" >> $L; }
STEPS=${STEPS:-items control backend regr pin mutants mig suites}
for s in $STEPS; do case $s in
items) step "START items (target 17ba855d, fixed, 3 drivers; pg N=48 M=24)"
  $T/run-batch.sh items s7-a826b8c1 $W fixed "sqljs pglite pg" "p2-125s7-nf24c"
  $T/run-batch.sh items s6probes-a826b8c1 $W fixed "sqljs pglite pg" "$S6"
  step "END items"; $T/commit.sh "P2-125s7: items NF-24c / NF-29 / non-masking on a826b8c1 (3 drivers, pg N=48 M=24) + s6 probes";;
control) step "START control (276e8fbd, baseline, 3 drivers)"
  $T/run-batch.sh control s7-ctl-276e8fbd $C baseline "sqljs pglite pg" "p2-125s7-nf24c"
  $T/run-batch.sh control s6probes-ctl-276e8fbd $C baseline "pg" "p2-125s6-nf24 p2-125s6-rraw"
  step "END control"; $T/commit.sh "P2-125s7: control 276e8fbd legs (NF-24c / NF-29 reproduced)";;
backend) step "START backend oracles (sql.js + PGlite + throwaway pg) target + control p2-123l on pg"; B=$W/$EVD/backend-oracles; mkdir -p $B
  for spec in "$W:p2-123m-s6-followup:t" "$W:p2-123l-s5-hardening:t" "$W:ar-au-obs-p2-123k:t" "$W:c10-forbidden-payload-p2-123k:t" "$W:au3-audit-p2-123k:t" "$C:p2-123l-s5-hardening:ctl"; do
    R=${spec%%:*}; rest=${spec#*:}; f=${rest%%:*}; tag=${rest#*:}
    if [ $tag = t ]; then ( cd $R/services/cloud-api && timeout 900 node --import tsx --test test/$f.test.ts ) > $B/$f-$tag-sqljs-pglite.log 2>&1; echo "$tag $f sqljs+pglite exit=$? $(grep -aE '^ℹ (tests|pass|fail) ' $B/$f-$tag-sqljs-pglite.log | tr '\n' ' ')" >> $B/SUMMARY.txt; fi
    ( set -a; . /tmp/pg-p2125s7/env; set +a; export RG_TEST_TCP_PG=1 RG_QA_PG_DB_PREFIX=rg_sec_p2125s7 RG_QA_TASK=P2-125s7 RG_QA_PG_GUARD_LOG=$W/$EVD/pg-guard.jsonl; cd $R/services/cloud-api && timeout 900 node --import tsx --test --test-name-pattern='\(pg\)' test/$f.test.ts ) > $B/$f-$tag-pg.log 2>&1; echo "$tag $f pg exit=$? $(grep -aE '^ℹ (tests|pass|fail) ' $B/$f-$tag-pg.log | tr '\n' ' ')" >> $B/SUMMARY.txt
    sed -E 's#(postgresql://[^:]+:)[^@]+@#\1***@#g' -i $B/$f-$tag-pg.log
  done
  step "END backend"; $T/commit.sh "P2-125s7: Backend oracles (P2-123m, P2-123l, AR/AU/OBS, C10, AU-3) on 3 drivers; control p2-123l on pg";;
regr) step "START regression (target, fixed, 3 drivers; sql.js leg dumps audit key paths for the pin check)"
  R="p2-125s-r2-nf14 regr-p2115s-nf18-oracle-VERBATIM p2-125s-r2-races p2-125s-r2-nf20-delegate p2-125s3-lockstress p2-125s-r2-nf21-repro p2-125s3-nf21-consistency p2-125s-r2-samekey p2-125s-r2-p2123e-races p2-125s-recheck p2-125s4-nf22 p2-125s4-nf23 p2-125s4-audit p2-125s4-elines-p2123j p2-125s-e18-matrix p2-125s2-lazy-expiry-claims p2-125s2-authz-revision p2-125s3-nf19-sweep p2-125s3-nf19-body p2-125s5-ar p2-125s5-au3 p2-125s5-c10 p2-125s5-c11 p2-125s5-rawrow p2-125s5-obs10 p2-125s5-inv-ar-terminal"
  $T/run-batch.sh regr regr-a826b8c1 $W fixed "pg pglite" "$R"
  PROBE_AUDIT_DUMP_DIR=$W/$EVD/regr/audit-dump $T/run-batch.sh regr regr-a826b8c1 $W fixed "sqljs" "$R $S6 p2-125s7-nf24c"
  $T/run-batch.sh regr regr-a826b8c1 $W fixed "pg" "p2-125s3-cisites"
  step "END regression"; $T/commit.sh "P2-125s7: regression legs on a826b8c1 (3 drivers, lockstress 180, cisites on pg)";;
pin) step "START pin coverage"; ( node --import tsx $T/pin-coverage.mts $W/$EVD/regr/audit-dump $W/services/cloud-api ) > $W/$EVD/regr/PIN-COVERAGE.txt 2>&1; echo "exit=$?" >> $W/$EVD/regr/PIN-COVERAGE.txt
  step "END pin"; $T/commit.sh "P2-125s7: R-RAW-2 pin map vs live emitted payloads";;
mutants) step "START mutants target"; $T/mutants.sh target; step "START mutants control"; $T/mutants.sh control; step "END mutants"; $T/commit.sh "P2-125s7: mutant kill tables (target 17ba855d + control 276e8fbd)";;
mig) step "START migration 0019 static + throwaway apply"; MG=$W/$EVD/migration; mkdir -p $MG
  ( set -a; . /tmp/pg-p2125s7/env; set +a; export RG_QA_PG_DB_PREFIX=rg_sec_p2125s7; node $W/tests/security/tools/mig0019-probe.mjs $W ) > $MG/mig0019-a826b8c1.log 2>&1; echo "exit=$?" >> $MG/mig0019-a826b8c1.log
  sed -E 's#(postgresql://[^:]+:)[^@]+@#\1***@#g' -i $MG/mig0019-a826b8c1.log
  { echo "# $(ts)"; echo "## git diff --stat 276e8fbd 17ba855d -- database/ packages/contracts (empty = unchanged)"; git diff --stat 276e8fbd 17ba855d -- database/ packages/contracts; echo "## openapi / contracts files changed (empty = unchanged)"; git diff --stat 276e8fbd 17ba855d -- '*openapi*' 'docs/architecture' ; echo "## product src delta 276e8fbd..a826b8c1"; git diff --stat 276e8fbd a826b8c1 -- services apps packages; echo "## a826b8c1..17ba855d (board only)"; git diff --stat a826b8c1 17ba855d; echo "## c5874ffa..276e8fbd non-evidence/docs/tests-security"; git diff --stat c5874ffa 276e8fbd -- . ':!evidence' ':!docs' ':!tests/security'; echo "## 0019 sha256 c5874ffa / 276e8fbd / a826b8c1 / 17ba855d / worktree"; for r in c5874ffa 276e8fbd a826b8c1 17ba855d; do git show $r:database/migrations/0019_p2_123d_session_release_recovery.sql | sha256sum; done; sha256sum < database/migrations/0019_p2_123d_session_release_recovery.sql; echo "## migrations count"; ls database/migrations | wc -l; echo "## route / role diff 276e8fbd..17ba855d"; git diff 276e8fbd 17ba855d -- services/cloud-api/src/routes services/cloud-api/src/auth | grep -E "^[-+]" | head -5; echo "(empty above = no route/role change)"; echo "## NF-28 verificationService.ts diff 276e8fbd..17ba855d (empty = untouched)"; git diff --stat 276e8fbd 17ba855d -- services/cloud-api/src/services/verificationService.ts; grep -n "evidenceReference" services/cloud-api/src/services/verificationService.ts; echo "## auditEvent.ts (AU 26-key guard) diff (empty = unchanged)"; git diff --stat 276e8fbd 17ba855d -- services/cloud-api/src/util/auditEvent.ts; echo "## tests edited (existing test files modified, not added)"; git diff --diff-filter=M --stat 276e8fbd 17ba855d -- services/cloud-api/test tests apps packages; } > $MG/static-scope.txt 2>&1
  step "END mig"; $T/commit.sh "P2-125s7: migration 0019 unchanged + throwaway apply; scope static checks";;
suites) step "START suites (sequential)"; $T/run-suites.sh; step "END suites"; $T/commit.sh "P2-125s7: full suites on 17ba855d (tsc, cloud-api sql.js, cloud-api PGlite, rcc, teacher-web TAP, parent-web, contracts)";;
esac; done
step "ALLDONE"
