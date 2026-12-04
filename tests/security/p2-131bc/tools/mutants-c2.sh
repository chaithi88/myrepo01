#!/usr/bin/env bash
# P2-131bc tip 2: mutants + negative control on the temp detached worktree at the c2 merge candidate (3f1c8781; code identical to 7c1920f9 in services/domain/database) (task/P2-131c2-cancel-discard). Never touches Backend's branch.
set -u; W=/workspace/rideguard-wt-security-p2131bc; M=/workspace/rideguard-wt-security-p2131bc-mutant; T=$W/tests/security/p2-131bc/tools; E=$W/evidence/test-runs/2026-12-03-p2-131bc-security-probe-ruling/mutants-c2; mkdir -p $E
S=services/cloud-api/src; SUM=$E/SUMMARY.txt; : > $SUM
mut(){ python3 - "$M/$2" "$3" "$4" <<'PY' || return 9
import sys
p,old,new=sys.argv[1:4]; s=open(p).read()
assert s.count(old)>=1, f"mutation anchor not found in {p}: {old[:70]}"
open(p,'w').write(s.replace(old,new,1))
PY
}
run(){ local id=$1 probe=$2 drv=$3 exp=$4; $T/run-leg.sh $probe $drv $E/$id-$drv.log fixed $M "${@:5}" > /dev/null; local rc=$?
  local nfail=$(( $(grep -ac '=> FAIL' $E/$id-$drv.log) + $(grep -ac '^  ✖ ' $E/$id-$drv.log) )); local bad0=$(grep -ac 'BAD(0)=\[\]' $E/$id-$drv.log); local caught=0; { [ "$nfail" -gt 0 ] || [ "$bad0" -eq 0 ]; } && caught=1
  local verdict; if [ "$exp" = DETECT ]; then [ $caught = 1 ] && verdict="DETECTED (exit $rc, FAIL lines $nfail)" || verdict="MISSED (exit $rc)  <== PROBE GAP"; else [ $caught = 0 ] && verdict="CLEAN (exit $rc, FAIL lines 0)" || verdict="UNEXPECTED FAIL (exit $rc, FAIL lines $nfail)"; fi
  echo "$id [$drv] $(echo $probe | sed 's#.*/##') -> $verdict | $(grep -aE '^ℹ (pass|fail) ' $E/$id-$drv.log | tr '\n' ' ') | $(grep -aE '=> FAIL' $E/$id-$drv.log | head -2 | cut -c1-200 | tr '\n' ' ')" | tee -a $SUM
  git -C $M checkout -q -- .; }
RR=tests/security/p2-125s6/p2-125s6-rraw.test.mts; C2=tests/security/p2-131bc/p2-131bc-c2-writers.test.mts
echo "# c2 mutants run $(date '+%F %T %Z') on $(git -C $M rev-parse --short HEAD) (mutant worktree), probes from $(git -C $W rev-parse --short HEAD)" | tee -a $SUM
run CTL-rraw $RR sqljs PASS; run CTL-c2w $C2 sqljs PASS
mut x $S/services/visitService.ts "      await insertRawAuditEvent(db, {
        id: auditId,
        tenantId: actor.tenantId,
        schoolId: actor.schoolId,
        actorId: actor.actorId,
        action: 'visit.cancelled'," "      if (false) await insertRawAuditEvent(db, {
        id: auditId,
        tenantId: actor.tenantId,
        schoolId: actor.schoolId,
        actorId: actor.actorId,
        action: 'visit.cancelled'," && run MUT-cancel-lost-audit $C2 sqljs DETECT
mut x $S/services/batchService.ts "        eventType: 'batch.discarded'," "        eventType: 'batch.discarded_x'," && run MUT-discard-outbox-repointed $RR sqljs DETECT
mut x $S/services/batchService.ts "          visitCount,
          actorRole: 'rcc_operator',
        }," "          visitCount,
          note: 'free text',
          actorRole: 'rcc_operator',
        }," && run MUT-discard-forbidden-key $C2 sqljs DETECT
mut x $S/services/dismissalService.ts "          visitBindingKept: false,
          actorRole: 'school_admin',
        }," "          visitBindingKept: false,
          studentName: 'x',
          actorRole: 'school_admin',
        }," && run MUT-revert-extra-key $C2 sqljs DETECT
mut x $S/services/dismissalService.ts "        action: 'dismissal.disposition_reverted'," "        action: 'dismissal.disposition_reverted',
        // mutant: refusal-ish extra" && run MUT-noop-comment-control $C2 sqljs PASS
mut x $S/services/visitService.ts "    if (reason === 'false_detection' && state !== 'expected') {
      blockers.push({ code: 'student_not_expected', studentId });
    }" "" && run MUT-cancel-fd-skips-student-not-expected $C2 sqljs DETECT
mut x $S/services/dismissalService.ts "    if (!visit || (state !== 'cancelled' && state !== 'exited')) {
      blockers.push({ code: 'visit_binding_live', studentId });
    }" "" && run MUT-revert-skips-visit-binding-live $C2 sqljs DETECT
mut x $S/policy/p2-131-disposition-policy.ts "    if (role === 'school_admin') {
      throw new ApiError(422, 'VALIDATION', 'reasonCode is required for school_admin');
    }" "" && run MUT-admin-reason-optional $C2 sqljs DETECT
mut x $S/services/batchService.ts "    const allMemberVisitsCancelled = await memberVisitsCancelled(db, actor, batchId);
    const result = transitionBatch(
      row.state as BatchState,
      'discard'," "    const allMemberVisitsCancelled = true;
    const result = transitionBatch(
      row.state as BatchState,
      'discard'," && run MUT-discard-skips-member-recheck $C2 sqljs DETECT
mut x $S/services/dismissalService.ts "      await lockStudentRelease(db, actor.schoolId, String(pre.student_id));
      const { row, session, tr } = await preflight();" "      const { row, session, tr } = await preflight();" && run MUT-revert-no-lock-pg $C2 pg PASS
mut x $S/services/batchService.ts "      await insertRawOutboxEvent(db, {
        eventId: uuidv4(),
        tenantId: actor.tenantId,
        schoolId: actor.schoolId,
        sessionId: String(row.session_id),
        aggregateId: batchId,
        aggregateVersion: result.version,
        eventType: 'batch.discarded'," "      await db.run(\`INSERT INTO outbox_event (event_id, tenant_id, school_id, session_id, aggregate_id, aggregate_version, event_type, payload) VALUES (?,?,?,?,?,?,?,?)\`, [uuidv4(), actor.tenantId, actor.schoolId, String(row.session_id), batchId, result.version, 'batch.discarded', '{}']);
      if (false) await insertRawOutboxEvent(db, {
        eventId: uuidv4(),
        tenantId: actor.tenantId,
        schoolId: actor.schoolId,
        sessionId: String(row.session_id),
        aggregateId: batchId,
        aggregateVersion: result.version,
        eventType: 'batch.discarded'," && run MUT-discard-outbox-bypass-rawaudit $RR sqljs DETECT
echo "# done $(date '+%F %T %Z')" | tee -a $SUM
