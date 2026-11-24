#!/usr/bin/env bash
# P2-125s5 (k-b): C10 runtime-denylist mutants in the scratch worktree (detached a6827d11), restored after each. Backend c10 test (sqljs+PGlite) + Security c10 probe.
set -u; M=/workspace/rideguard-wt-security-p2125s5-mutant; W=/workspace/rideguard-wt-security-p2125s5
OUT=$W/evidence/test-runs/2026-11-20-p2-125s5-security-p2123k-b-recheck/mutants; mkdir -p $OUT; S=$OUT/C10-MUTANTS-SUMMARY.txt
unset RG_QA_PG_DB_PREFIX RG_QA_TASK RG_TEST_TCP_PG CLOUD_DATABASE_URL RG_QA_PG_ADMIN_URL CLOUD_DB_DRIVER
AE=services/cloud-api/src/util/auditEvent.ts; SS=services/cloud-api/src/services/sessionService.ts
[ "$(git -C $M rev-parse --short HEAD)" = a6827d11 ] || { echo "mutant worktree not at a6827d11"; exit 9; }
echo "# C10 mutants $(date '+%F %T %Z') base=$(git -C $M rev-parse --short HEAD)" >> $S
mut(){ python3 - "$M/$1" "$2" "$3" <<'PY'
import sys; p,a,b=sys.argv[1:]; s=open(p).read(); assert a in s, a; s=s.replace(a,b); open(p,'w').write(s)
PY
}
for name in K0_none K1_guard_return K2_no_normalize K3_no_recursion K4_not_called KL_leak_email_session_started; do
  git -C $M checkout -q -- services/cloud-api/src
  case $name in
    K1_guard_return) mut $AE 'export function assertNoForbiddenAuditPayload(value: unknown): void {' 'export function assertNoForbiddenAuditPayload(value: unknown): void {
  return;';;
    K2_no_normalize) mut $AE 'FORBIDDEN_NORMALIZED.has(normalize(k))' 'FORBIDDEN_NORMALIZED.has(k)';;
    K3_no_recursion) mut $AE '      assertNoForbiddenAuditPayload(v);
' '';;
    K4_not_called) mut $AE '  assertNoForbiddenAuditPayload(input.beforeState);
  assertNoForbiddenAuditPayload(input.afterState);
' '';;
    KL_leak_email_session_started) mut $SS "        policyRevision: Number(updated.policy_revision)," "        policyRevision: Number(updated.policy_revision),
        email: 'leak.s5@synthetic.invalid',";;
  esac
  git -C $M diff > $OUT/$name.patch; git -C $M diff --stat | tail -1 > $OUT/$name.diffstat
  ( cd $M/services/cloud-api && timeout 600 node --import tsx --test test/c10-forbidden-payload-p2-123k.test.ts ) > $OUT/$name--backend-c10.log 2>&1; b=$?
  ( cd $W && PROBE_DRIVER=sqljs PROBE_EXPECT=fixed PROBE_ROOT=$M/services/cloud-api timeout 600 node --import tsx --test tests/security/p2-125s5/p2-125s5-c10.test.mts ) > $OUT/$name--security-c10-sqljs.log 2>&1; s=$?
  sU=$(grep -ac "^R2.* U .*=> FAIL" $OUT/$name--security-c10-sqljs.log)
  line="$name backend-c10 exit=$b fail=$(grep -aE '^ℹ fail ' $OUT/$name--backend-c10.log | awk '{print $3}') | security-c10 U-fails=$sU exit=$s"
  if [ $name = KL_leak_email_session_started ]; then
    for d in sqljs pglite pg; do PROBE_C10_LEAK=1 $W/tests/security/p2-125s5/tools/run-leg.sh tests/security/p2-125s5/p2-125s5-c10.test.mts $d $OUT/$name--security-c10-E-$d.log fixed $M >/dev/null 2>&1; done
    line="$line | E(sqljs,pglite,pg)=$(for d in sqljs pglite pg; do grep -aqE '^R2.* E leaked.*=> PASS' $OUT/$name--security-c10-E-$d.log && printf PASS, || printf FAIL,; done)"
    ( cd $M/services/cloud-api && timeout 600 node --import tsx --test --test-name-pattern='session.started' test/au3-audit-p2-123k.test.ts ) > $OUT/$name--backend-au3-session.log 2>&1; line="$line | backend-au3 session.started exit=$? fail=$(grep -aE '^ℹ fail ' $OUT/$name--backend-au3-session.log | awk '{print $3}')"
  fi
  echo "$line" | tee -a $S
done
git -C $M checkout -q -- services/cloud-api/src; echo "restored: $(git -C $M status --porcelain | grep -v node_modules | wc -l) changes" >> $S; echo "# done $(date '+%F %T %Z')" >> $S
