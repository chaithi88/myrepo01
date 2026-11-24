#!/usr/bin/env bash
# P2-125s6 items 6 + 7: C3 / INV-AR-TERMINAL mutants (Security set MA/MB/MC/MG/MF + extras MH/MJ/MK) and R-RAW mutants, applied one at a
# time in the scratch worktree rideguard-wt-security-p2125s5-mutant (detached c5874ffa), restored with git checkout after each. Never committed.
# Backend tests: C3 = ar-au-obs-p2-123k.test.ts --test-name-pattern INV-AR-TERMINAL ; R-RAW = p2-123l-s5-hardening.test.ts (R-RAW|NF-27) ; sql.js + PGlite.
# Security probes (sql.js): p2-125s5-inv-ar-terminal (C3), p2-125s6-rraw + p2-125s6-nf27 (R-RAW).
set -u; M=/workspace/rideguard-wt-security-p2125s5-mutant; W=/workspace/rideguard-wt-security-p2125s6
OUT=$W/evidence/test-runs/2026-11-23-p2-125s6-security-p2123l-recheck/mutants; mkdir -p $OUT; S=$OUT/MUTANTS-SUMMARY.txt
unset RG_QA_PG_DB_PREFIX RG_QA_TASK RG_TEST_TCP_PG CLOUD_DATABASE_URL RG_QA_PG_ADMIN_URL CLOUD_DB_DRIVER
[ "$(git -C $M rev-parse --short HEAD)" = c5874ffa ] || { echo "mutant worktree not at c5874ffa"; exit 9; }
[ -z "$(git -C $M status --porcelain -- services)" ] || { echo "mutant worktree dirty"; exit 8; }
SV=services/cloud-api/src/services; CPS=$SV/claimPresentationService.ts; VS=$SV/verificationService.ts; DS=$SV/dismissalService.ts; VIS=$SV/visitService.ts; RA=services/cloud-api/src/util/rawAudit.ts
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
echo "# mutants $(date '+%F %T %Z') base=$(git -C $M rev-parse --short HEAD)" >> $S
for name in ${MUTANTS:-M0_none MA_plain_mint MB_alias_mint MC_quoted_mint MG_concat_mint MF_plain_verify MH_where_state MJ_second_terminal_writer MK_var_column R0_none RA_unpinned_key_rtc_after RB_guard_noop RC_no_recursion RD_bypass_writer RE_rtc_whole_row RF_pin_add_key RG_no_normalize RH_outbox_unguarded RI_no_json_string_walk}; do
  git -C $M checkout -q -- services/cloud-api/src
  case $name in
    MA_plain_mint) ins_after $CPS "$ANCH" '    await db.run(`UPDATE delegation SET authorization_revision = authorization_revision + 1 WHERE id = ?`, [grantId]);';;
    MB_alias_mint) ins_after $CPS "$ANCH" '    await db.run(`UPDATE delegation AS d SET authorization_revision = authorization_revision + 1 WHERE d.id = ?`, [grantId]);';;
    MC_quoted_mint) ins_after $CPS "$ANCH" '    await db.run(`UPDATE "delegation" SET authorization_revision = authorization_revision + 1 WHERE id = ?`, [grantId]);';;
    MG_concat_mint) ins_after $CPS "$ANCH" '    await db.run(`UPDATE delegation SET ${"authorization" + "_revision"} = ${"authorization" + "_revision"} + 1 WHERE id = ?`, [grantId]);';;
    MF_plain_verify) ins_before $VS '  const id = uuidv4();' '  if (bound.delegationId) await db.run(`UPDATE delegation SET authorization_revision = authorization_revision + 1 WHERE id = ?`, [bound.delegationId]);';;
    MH_where_state) ins_after $CPS "$ANCH" "    await db.run(\`UPDATE delegation SET authorization_revision = authorization_revision + 1 WHERE id = ? AND state <> 'revoked'\`, [grantId]);";;
    MJ_second_terminal_writer) ins_before $VS '  const id = uuidv4();' "  if (bound.delegationId && Date.now() < 0) await db.run(\`UPDATE delegation SET state = 'revoked', authorization_revision = authorization_revision + 1 WHERE id = ?\`, [bound.delegationId]);";;
    MK_var_column) ins_after $CPS "$ANCH" '    { const col = ["authorization", "revision"].join("_"); await db.run(`UPDATE delegation SET ${col} = ${col} + 1 WHERE id = ?`, [grantId]); }';;
    RA_unpinned_key_rtc_after) rep $DS '      invalidatedVerificationIds,
' "      invalidatedVerificationIds,
      holdReasonCopy: 's6-mutant',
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
  esac
  git -C $M diff > $OUT/$name.patch; git -C $M diff --stat | tail -1 > $OUT/$name.diffstat
  if [[ $name == M* ]]; then
    ( cd $M/services/cloud-api && timeout 600 node --import tsx --test --test-name-pattern='INV-AR-TERMINAL' test/ar-au-obs-p2-123k.test.ts ) > $OUT/$name--backend-C3.log 2>&1; b=$?
    ( cd $W && PROBE_DRIVER=sqljs PROBE_EXPECT=fixed PROBE_ROOT=$M/services/cloud-api timeout 600 node --import tsx --test tests/security/p2-125s5/p2-125s5-inv-ar-terminal.test.mts ) > $OUT/$name--security-inv-sqljs.log 2>&1; s=$?
    echo "$name backendC3 exit=$b fail=$(fails $OUT/$name--backend-C3.log) | securityINV(sqljs) exit=$s fail=$(fails $OUT/$name--security-inv-sqljs.log)" | tee -a $S
  else
    ( cd $M/services/cloud-api && timeout 600 node --import tsx --test --test-name-pattern='R-RAW|NF-27' test/p2-123l-s5-hardening.test.ts ) > $OUT/$name--backend-rraw.log 2>&1; b=$?
    ( cd $W && PROBE_DRIVER=sqljs PROBE_EXPECT=fixed PROBE_ROOT=$M/services/cloud-api timeout 600 node --import tsx --test tests/security/p2-125s6/p2-125s6-rraw.test.mts ) > $OUT/$name--security-rraw-sqljs.log 2>&1; s=$?
    ( cd $W && PROBE_DRIVER=sqljs PROBE_EXPECT=fixed PROBE_ROOT=$M/services/cloud-api timeout 600 node --import tsx --test tests/security/p2-125s6/p2-125s6-nf27.test.mts ) > $OUT/$name--security-nf27-sqljs.log 2>&1; n=$?
    bad=$(grep -aoE 'BAD\([0-9]+\)' $OUT/$name--security-rraw-sqljs.log | head -1); fnd=$(grep -aoE 'FINDINGS\([0-9]+\)' $OUT/$name--security-rraw-sqljs.log | head -1)
    echo "$name backendRRAW+NF27 exit=$b fail=$(fails $OUT/$name--backend-rraw.log) | securityRRAW(sqljs) exit=$s $bad ${fnd:-FINDINGS(0)} | securityNF27(sqljs) exit=$n $(grep -aoE 'BAD\([0-9]+\)' $OUT/$name--security-nf27-sqljs.log | head -1)" | tee -a $S
  fi
done
git -C $M checkout -q -- services/cloud-api/src; echo "restored: $(git -C $M status --porcelain -- services | wc -l) changes" | tee -a $S; echo "# done $(date '+%F %T %Z')" >> $S
