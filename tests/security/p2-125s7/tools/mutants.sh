#!/usr/bin/env bash
# P2-125s7 R-RAW-2 + idempotency mutants. One mutant at a time in a scratch detached worktree, restored with git checkout after each. Never committed.
# usage: mutants.sh target|control   (target = rideguard-wt-security-p2125s7-mutant @17ba855d ; control = rideguard-wt-security-p2125s7-control @276e8fbd)
# R-mutants (RA..RI from P2-125s6 + RJ new): Backend p2-123m-s6-followup --test-name-pattern R-RAW-2 (target only), Backend p2-123l-s5-hardening R-RAW|NF-27,
#   Security p2-125s6-rraw + p2-125s6-nf27 (sql.js). Backend files run on their default TEST_DRIVERS (sql.js + PGlite).
# I-mutants (idempotency.ts, target only): Backend p2-123m NF-24c|NF-29 on throwaway TCP pg + Security p2-125s7-nf24c on pg (N=24, M=12) and sql.js (E non-masking).
set -u; MODE=${1:-target}; W=/workspace/rideguard-wt-security-p2125s7
if [ $MODE = target ]; then M=/workspace/rideguard-wt-security-p2125s7-mutant; BASE=17ba855d; else M=/workspace/rideguard-wt-security-p2125s7-control; BASE=276e8fbd; fi
OUT=$W/evidence/test-runs/2026-11-23-p2-125s7-security-p2123m-recheck/mutants-$MODE; mkdir -p $OUT; S=$OUT/MUTANTS-SUMMARY.txt
unset RG_QA_PG_DB_PREFIX RG_QA_TASK RG_TEST_TCP_PG CLOUD_DATABASE_URL RG_QA_PG_ADMIN_URL CLOUD_DB_DRIVER
[ "$(git -C $M rev-parse --short HEAD)" = $BASE ] || { echo "mutant worktree not at $BASE"; exit 9; }
[ -z "$(git -C $M status --porcelain -- services)" ] || { echo "mutant worktree dirty"; exit 8; }
SV=services/cloud-api/src/services; DS=$SV/dismissalService.ts; VIS=$SV/visitService.ts; RA=services/cloud-api/src/util/rawAudit.ts; ID=$SV/idempotency.ts
ins_after(){ python3 - "$M/$1" "$2" "$3" <<'PY'
import sys; p,a,l=sys.argv[1:]; s=open(p).read(); assert s.count(a)==1, (p,a,s.count(a)); s=s.replace(a,a+"\n"+l,1); open(p,'w').write(s)
PY
}
ins_before(){ python3 - "$M/$1" "$2" "$3" <<'PY'
import sys; p,a,l=sys.argv[1:]; s=open(p).read(); assert s.count(a)==1, (p,a,s.count(a)); s=s.replace(a,l+"\n"+a,1); open(p,'w').write(s)
PY
}
rep(){ python3 - "$M/$1" "$2" "$3" <<'PY'
import sys; p,a,b=sys.argv[1:]; s=open(p).read(); assert s.count(a)==1, (p,a,s.count(a)); s=s.replace(a,b,1); open(p,'w').write(s)
PY
}
ANCH='    await invalidatePriorPresentations(db, grantId, nowIso);'
fails(){ grep -aE '^ℹ fail ' "$1" | awk '{print $3}'; }
LIST_T="R0_none RA_unpinned_key_rtc_after RB_guard_noop RC_no_recursion RD_bypass_writer RE_rtc_whole_row RF_pin_add_key RG_no_normalize RH_outbox_unguarded RI_no_json_string_walk RJ_commit_pin_drop_releaseCommitId I0_none IA_no_domain_conflict IB_long_poll_on_unique IC_no_unique_map ID_mask_all_errors"
LIST_C="R0_none RA_unpinned_key_rtc_after RB_guard_noop RC_no_recursion RD_bypass_writer RE_rtc_whole_row RF_pin_add_key RG_no_normalize RH_outbox_unguarded RI_no_json_string_walk"
[ $MODE = target ] && LIST=${MUTANTS:-$LIST_T} || LIST=${MUTANTS:-$LIST_C}
echo "# mutants $(date '+%F %T %Z') mode=$MODE base=$(git -C $M rev-parse --short HEAD)" >> $S
pgenv(){ set -a; . /tmp/pg-p2125s7/env; set +a; export RG_TEST_TCP_PG=1 RG_QA_PG_DB_PREFIX=rg_sec_p2125s7m RG_QA_TASK=P2-125s7 RG_QA_PG_GUARD_LOG=$W/evidence/test-runs/2026-11-23-p2-125s7-security-p2123m-recheck/pg-guard.jsonl; }
mask(){ sed -E 's#(postgresql://[^:]+:)[^@]+@#\1***@#g' -i "$1"; }
for name in $LIST; do
  git -C $M checkout -q -- services/cloud-api/src
  case $name in
    RA_unpinned_key_rtc_after) rep $DS '      invalidatedVerificationIds,
' "      invalidatedVerificationIds,
      holdReasonCopy: 's7-mutant',
";;
    RB_guard_noop) ins_after $RA 'export function assertNoCoreForbiddenAuditPayload(value: unknown): void {' '  if (Date.now() > 0) return;';;
    RC_no_recursion) rep $RA '      assertNoCoreForbiddenAuditPayload(v);
' '';;
    RD_bypass_writer) rep $VIS "      await insertRawAuditEvent(db, {
        tenantId: actor.tenantId,
        schoolId: actor.schoolId,
        actorId: actor.actorId,
        action: 'visit_disassociate_observation'," "      await db.run(\`INSERT INTO audit_event (id, tenant_id, school_id, actor_id, action, entity_type, entity_id, outcome, state_version) VALUES (?, ?, ?, ?, 'visit_disassociate_observation', 'vehicle_visit', ?, 'success', ?)\`, [uuidv4(), actor.tenantId, actor.schoolId, actor.actorId, visitId, result.version]);
      if (Date.now() < 0) await insertRawAuditEvent(db, {
        tenantId: actor.tenantId,
        schoolId: actor.schoolId,
        actorId: actor.actorId,
        action: 'visit_disassociate_observation',";;
    RE_rtc_whole_row) rep $DS 'beforeState: snapshotReturnToClassBefore(row as unknown as Record<string, unknown>),' 'beforeState: row as unknown as Record<string, unknown>,';;
    RF_pin_add_key) rep $RA "  'release_commit_id',
] as const;" "  'release_commit_id',
  'hold_reason',
] as const;";;
    RG_no_normalize) rep $RA 'CORE_FORBIDDEN_NORMALIZED.has(normalize(k))' 'CORE_FORBIDDEN_NORMALIZED.has(k)';;
    RH_outbox_unguarded) rep $RA '  assertNoCoreForbiddenAuditPayload(input.payload);
' '';;
    RI_no_json_string_walk) rep $RA 'walkState(JSON.parse(s));' 'void s;';;
    RJ_commit_pin_drop_releaseCommitId) rep $RA "'route', 'releaseCommitId', 'delegationVersion'],"  "'route', 'delegationVersion'],";;
    IA_no_domain_conflict) rep $ID ' && !isUniqueViolation(err) && !isDomainConflict(err)) throw err;' ' && !isUniqueViolation(err)) throw err;';;
    IB_long_poll_on_unique) rep $ID ': [0, 10, 25];' ': [0, 10, 25, 50, 80, 120, 200, 300];';;
    IC_no_unique_map) rep $ID '      if (isUniqueViolation(err)) throw conflictFromUnique(err);
' '';;
    ID_mask_all_errors) rep $ID '    if (!(err instanceof IdempotencyKeyTaken) && !isUniqueViolation(err) && !isDomainConflict(err)) throw err;' '    // s7 mutant: no early rethrow' && rep $ID '      if (isUniqueViolation(err)) throw conflictFromUnique(err);
      throw err;' '      if (!isDomainConflict(err)) throw conflictFromUnique(err);
      throw err;';;
  esac
  git -C $M diff > $OUT/$name.patch; git -C $M diff --stat | tail -1 > $OUT/$name.diffstat
  if [[ $name == R* ]]; then
    b1=NA; if [ $MODE = target ]; then ( cd $M/services/cloud-api && timeout 600 node --import tsx --test --test-name-pattern='R-RAW-2' test/p2-123m-s6-followup.test.ts ) > $OUT/$name--backend123m-rraw2.log 2>&1; b1="exit=$? fail=$(fails $OUT/$name--backend123m-rraw2.log)"; fi
    ( cd $M/services/cloud-api && timeout 600 node --import tsx --test --test-name-pattern='R-RAW|NF-27' test/p2-123l-s5-hardening.test.ts ) > $OUT/$name--backend123l-rraw.log 2>&1; b2=$?
    ( cd $W && PROBE_DRIVER=sqljs PROBE_EXPECT=fixed PROBE_ROOT=$M/services/cloud-api timeout 600 node --import tsx --test tests/security/p2-125s6/p2-125s6-rraw.test.mts ) > $OUT/$name--security-rraw-sqljs.log 2>&1; s=$?
    ( cd $W && PROBE_DRIVER=sqljs PROBE_EXPECT=fixed PROBE_ROOT=$M/services/cloud-api timeout 600 node --import tsx --test tests/security/p2-125s6/p2-125s6-nf27.test.mts ) > $OUT/$name--security-nf27-sqljs.log 2>&1; n=$?
    echo "$name backend123m(R-RAW-2) $b1 | backend123l(R-RAW|NF-27) exit=$b2 fail=$(fails $OUT/$name--backend123l-rraw.log) | securityRRAW(sqljs) exit=$s $(grep -aoE '(BAD|FINDINGS)\([0-9]+\)' $OUT/$name--security-rraw-sqljs.log | sort -u | tr '\n' ' ')| securityNF27(sqljs) exit=$n $(grep -aoE 'BAD\([0-9]+\)' $OUT/$name--security-nf27-sqljs.log | head -1)" | tee -a $S
  else
    ( pgenv; cd $M/services/cloud-api && timeout 900 node --import tsx --test --test-name-pattern='NF-24c|NF-29' test/p2-123m-s6-followup.test.ts ) > $OUT/$name--backend123m-nf24c-nf29-allDrivers.log 2>&1; b=$?; mask $OUT/$name--backend123m-nf24c-nf29-allDrivers.log
    ( cd $W && PROBE_R2=24 PROBE_M=12 tests/security/p2-125s7/tools/run-leg.sh tests/security/p2-125s7/p2-125s7-nf24c.test.mts pg $OUT/$name--security-s7nf24c-pg.log fixed $M ) > /dev/null 2>&1; p=$?
    ( cd $W && tests/security/p2-125s7/tools/run-leg.sh tests/security/p2-125s7/p2-125s7-nf24c.test.mts sqljs $OUT/$name--security-s7nf24c-sqljs.log fixed $M ) > /dev/null 2>&1; q=$?
    echo "$name backend123m(NF-24c|NF-29, sqljs+pglite+pg) exit=$b fail=$(fails $OUT/$name--backend123m-nf24c-nf29-allDrivers.log) | securityS7(pg N=24) exit=$p fails: $(grep -aoE '!!! [A-Z]+ [^:]{0,70}' $OUT/$name--security-s7nf24c-pg.log | cut -c5-60 | sort -u | tr '\n' ';') | securityS7(sqljs) exit=$q fails: $(grep -aoE '!!! [A-Z]+ [^:]{0,70}' $OUT/$name--security-s7nf24c-sqljs.log | cut -c5-60 | sort -u | tr '\n' ';')" | tee -a $S
  fi
done
git -C $M checkout -q -- services/cloud-api/src; echo "restored: $(git -C $M status --porcelain -- services | wc -l) changes" | tee -a $S; echo "# done $(date '+%F %T %Z')" >> $S
