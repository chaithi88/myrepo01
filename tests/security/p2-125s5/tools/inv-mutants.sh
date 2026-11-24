#!/usr/bin/env bash
# P2-125s5 item 5: INV-AR-TERMINAL mutants in the scratch worktree (detached 6de37649), restored after each run. sql.js + PGlite (no pg).
set -u; M=/workspace/rideguard-wt-security-p2125s5-mutant; W=/workspace/rideguard-wt-security-p2125s5
OUT=$W/evidence/test-runs/2026-11-20-p2-125s5-security-p2123k-a-recheck/mutants; mkdir -p $OUT; S=$OUT/INV-MUTANTS-SUMMARY.txt
unset RG_QA_PG_DB_PREFIX RG_QA_TASK RG_TEST_TCP_PG CLOUD_DATABASE_URL RG_QA_PG_ADMIN_URL CLOUD_DB_DRIVER
CPS=services/cloud-api/src/services/claimPresentationService.ts; VS=services/cloud-api/src/services/verificationService.ts
ANCHOR='    await invalidatePriorPresentations(db, grantId, nowIso);'
declare -A MUT FILE
MUT[MA_plain_mint]='    await db.run(`UPDATE delegation SET authorization_revision = authorization_revision + 1 WHERE id = ?`, [grantId]);'; FILE[MA_plain_mint]=$CPS
MUT[MB_alias_mint]='    await db.run(`UPDATE delegation AS d SET authorization_revision = authorization_revision + 1 WHERE d.id = ?`, [grantId]);'; FILE[MB_alias_mint]=$CPS
MUT[MC_quoted_mint]='    await db.run(`UPDATE "delegation" SET authorization_revision = authorization_revision + 1 WHERE id = ?`, [grantId]);'; FILE[MC_quoted_mint]=$CPS
MUT[MG_concat_mint]='    await db.run(`UPDATE delegation SET ${"authorization" + "_revision"} = ${"authorization" + "_revision"} + 1 WHERE id = ?`, [grantId]);'; FILE[MG_concat_mint]=$CPS
MUT[MF_plain_verify]='  if (bound.delegationId) await db.run(`UPDATE delegation SET authorization_revision = authorization_revision + 1 WHERE id = ?`, [bound.delegationId]);'; FILE[MF_plain_verify]=$VS
echo "# INV-AR-TERMINAL mutants $(date '+%F %T %Z') base=$(git -C $M rev-parse --short HEAD)" >> $S
for name in M0_none MA_plain_mint MB_alias_mint MC_quoted_mint MG_concat_mint MF_plain_verify; do
  git -C $M checkout -q -- services/cloud-api/src
  if [ $name != M0_none ]; then
    f=${FILE[$name]}; line="${MUT[$name]}"
    if [ "$f" = "$CPS" ]; then python3 - "$M/$f" "$ANCHOR" "$line" <<'PY'
import sys; p,a,l=sys.argv[1:]; s=open(p).read(); assert a in s; s=s.replace(a,a+"\n"+l,1); open(p,'w').write(s)
PY
    else python3 - "$M/$f" "  const id = uuidv4();" "$line" <<'PY'
import sys; p,a,l=sys.argv[1:]; s=open(p).read(); assert a in s; s=s.replace(a,l+"\n"+a,1); open(p,'w').write(s)
PY
    fi
  fi
  git -C $M diff --stat | tail -1 > $OUT/$name.diffstat; git -C $M diff > $OUT/$name.patch
  ( cd $M/services/cloud-api && timeout 600 node --import tsx --test --test-name-pattern='INV-AR-TERMINAL' test/ar-au-obs-p2-123k.test.ts ) > $OUT/$name--backend-C3.log 2>&1; b=$?
  for d in sqljs pglite; do ( cd $W && PROBE_DRIVER=$d PROBE_EXPECT=fixed PROBE_ROOT=$M/services/cloud-api timeout 600 node --import tsx --test tests/security/p2-125s5/p2-125s5-inv-ar-terminal.test.mts ) > $OUT/$name--security-inv-$d.log 2>&1; eval "s_$d=$?"; done
  bf=$(grep -aE '^ℹ fail ' $OUT/$name--backend-C3.log | awk '{print $3}'); sfs=$(grep -aE '^ℹ fail ' $OUT/$name--security-inv-sqljs.log | awk '{print $3}'); sfp=$(grep -aE '^ℹ fail ' $OUT/$name--security-inv-pglite.log | awk '{print $3}')
  echo "$name backendC3 exit=$b fail=$bf | securityINV sqljs exit=$s_sqljs fail=$sfs pglite exit=$s_pglite fail=$sfp" >> $S
done
git -C $M checkout -q -- services/cloud-api/src; echo "restored: $(git -C $M status --porcelain | grep -v node_modules | wc -l) changes" >> $S; echo "# done $(date '+%F %T %Z')" >> $S
