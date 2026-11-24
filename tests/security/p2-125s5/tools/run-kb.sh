#!/usr/bin/env bash
# P2-125s5 k-b: every a6827d11 leg, SEQUENTIAL. fixed = /workspace/rideguard-wt-security-p2125s5-kb (detached a6827d11, no product edits);
# control = this worktree (product == 6de37649). Throwaway pg /tmp/pg-p2125s5-kb (55896). Commits after each milestone via commit.sh.
set -u; W=/workspace/rideguard-wt-security-p2125s5; KB=/workspace/rideguard-wt-security-p2125s5-kb; cd $W; T=$W/tests/security/p2-125s5/tools
unset RG_QA_PG_DB_PREFIX RG_QA_TASK RG_TEST_TCP_PG CLOUD_DATABASE_URL RG_QA_PG_ADMIN_URL CLOUD_DB_DRIVER
export EVD=evidence/test-runs/2026-11-20-p2-125s5-security-p2123k-b-recheck EV_GUARD_DIR=$W/evidence/test-runs/2026-11-20-p2-125s5-security-p2123k-b-recheck PG_BASE=/tmp/pg-p2125s5-kb
[ "$(git -C $KB rev-parse --short HEAD)" = a6827d11 ] && [ -z "$(git -C $KB status --porcelain -- services packages database apps | grep -v tsbuildinfo)" ] || { echo "KB not clean a6827d11"; exit 9; }
[ "$(git -C $KB diff --stat a6827d11 -- services packages database | wc -l)" = 0 ] || { echo "KB product diff"; exit 9; }
STEP=${1:-all}
c(){ $T/commit.sh "$1" >> $W/$EVD/COMMITS.txt 2>&1 || { echo "COMMIT FAILED: $1" >> $W/$EVD/COMMITS.txt; exit 7; }; }
if [ $STEP = all ] || [ $STEP = fixed ]; then
  export PROBE_AUDIT_DUMP_DIR=$W/$EVD/fixed/audit-dump
  $T/run-batch.sh fixed kb-a6827d11 $KB fixed "pg pglite sqljs" "p2-125s5-c10 p2-125s5-au3 p2-125s5-rawrow"
  c "P2-125s5 k-b: C10 / AU-3 / raw-row probes on a6827d11 x3 drivers"
  $T/run-batch.sh fixed regr-a6827d11 $KB fixed "pg pglite sqljs" "p2-125s5-ar p2-125s2-authz-revision p2-125s5-c11 p2-125s5-obs10 p2-125s5-inv-ar-terminal p2-125s-r2-nf14 regr-p2115s-nf18-oracle-VERBATIM p2-125s-r2-races p2-125s-r2-nf20-delegate p2-125s3-lockstress p2-125s-r2-nf21-repro p2-125s3-nf21-consistency p2-125s-r2-samekey p2-125s-r2-p2123e-races p2-125s-recheck p2-125s4-nf22 p2-125s4-nf23 p2-125s4-audit p2-125s4-elines-p2123j p2-125s2-lazy-expiry-claims"
  c "P2-125s5 k-b: regression batch on a6827d11 x3 drivers"
  $T/run-batch.sh fixed nf-a6827d11 $KB fixed "pg pglite sqljs" "p2-125s3-nf19-sweep p2-125s3-nf19-body"
  $T/run-batch.sh fixed nf-a6827d11 $KB fixed "pg" "p2-125s3-cisites"
  unset PROBE_AUDIT_DUMP_DIR
  c "P2-125s5 k-b: NF-19 sweep x3 + NF-24 cisites pg on a6827d11"
fi
if [ $STEP = all ] || [ $STEP = control ]; then
  $T/run-batch.sh control ctl-6de37649 $W baseline "pg pglite sqljs" "p2-125s5-au3 p2-125s5-rawrow p2-125s3-nf19-sweep p2-125s3-nf19-body"
  $T/run-batch.sh control ctl-6de37649 $W baseline "pg" "p2-125s3-cisites"
  c "P2-125s5 k-b: control 6de37649 (AU-3, raw-row, NF-19 x3, NF-24 cisites pg)"
fi
if [ $STEP = all ] || [ $STEP = oracles ]; then
  ORACLES="au3-audit-p2-123k c10-forbidden-payload-p2-123k nf19-residual-p2-123k nf24-idempotent-p2-123k invitation-decide-atomic-p2-107 invitation-expiry-p2-104 invitation-import-iso-p2-104 audit-coverage-p2-123j ar-au-obs-p2-123k consumed-verification-p2-123e" \
    $T/run-oracles.sh $KB $W/$EVD/suites/oracles
  c "P2-125s5 k-b: Backend oracles (k-b 4 new + p2-107/p2-104/123j/123k/123e) on a6827d11, sqljs+PGlite+pg"
fi
if [ $STEP = all ] || [ $STEP = mig ]; then
  ( set -a; . $PG_BASE/env; set +a; node $W/tests/security/tools/mig0019-probe.mjs $KB ) > $W/$EVD/migration/mig0019-a6827d11.log 2>&1; echo "exit=$?" >> $W/$EVD/migration/mig0019-a6827d11.log
  sed -E 's#(postgresql://[^:]+:)[^@]+@#\1***@#g' -i $W/$EVD/migration/mig0019-a6827d11.log
  { echo "# $(date '+%F %T %Z')"; echo "## git diff --stat 6de37649 a6827d11 -- database/ (empty = unchanged)"; git -C $KB diff --stat 6de37649 a6827d11 -- database/; echo "## migrations list"; ls $KB/database/migrations; echo "## 0019 sha256 at 6de37649 / a6827d11"; git -C $KB show 6de37649:database/migrations/0019_p2_123d_session_release_recovery.sql | sha256sum; sha256sum < $KB/database/migrations/0019_p2_123d_session_release_recovery.sql; } > $W/$EVD/migration/static-0019.txt
  c "P2-125s5 k-b: migration 0019 static + throwaway pg pre-check/apply/rollback on a6827d11"
fi
if [ $STEP = all ] || [ $STEP = suites ]; then
  $T/run-suites.sh $KB $W/$EVD/suites
  c "P2-125s5 k-b: full suites on a6827d11 (sequential)"
fi
echo "RUN-KB-DONE $STEP $(date '+%F %T %Z')" >> $W/$EVD/COMMITS.txt
