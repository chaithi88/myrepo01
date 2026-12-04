#!/usr/bin/env bash
# P2-131bc mutants + negative control + fix-validation. Mutates ONLY the temp detached worktree /workspace/rideguard-wt-security-p2131bc-mutant (211b90bc); reverts after each; never touches Backend's branch.
# Each row: id | probe | driver | python-mutation | expectation (DETECT = probe must exit non-zero; PASS = probe must exit 0 or 3)
set -u; W=/workspace/rideguard-wt-security-p2131bc; M=/workspace/rideguard-wt-security-p2131bc-mutant; T=$W/tests/security/p2-131bc/tools; E=$W/evidence/test-runs/2026-12-03-p2-131bc-security-probe-ruling/mutants; mkdir -p $E
S=services/cloud-api/src; SUM=$E/SUMMARY.txt; : > $SUM
mut(){ # id file old new
  python3 - "$M/$2" "$3" "$4" <<'PY' || return 9
import sys
p,old,new=sys.argv[1:4]; s=open(p).read()
assert s.count(old)>=1, f"mutation anchor not found in {p}: {old[:60]}"
open(p,'w').write(s.replace(old,new,1))
PY
}
run(){ # id probe driver expect [extra env]
  local id=$1 probe=$2 drv=$3 exp=$4; $T/run-leg.sh $probe $drv $E/$id-$drv.log fixed $M "${@:5}" > /dev/null; local rc=$?
  # node --test turns exit 3 (known findings) into exit 1, so classify by the probe's own verdict lines: FAIL lines or missing BAD(0) = regression caught
  local nfail=$(grep -ac '=> FAIL' $E/$id-$drv.log); local bad0=$(grep -ac 'BAD(0)=\[\]' $E/$id-$drv.log); local caught=0; { [ "$nfail" -gt 0 ] || [ "$bad0" -eq 0 ]; } && caught=1
  local verdict; if [ "$exp" = DETECT ]; then [ $caught = 1 ] && verdict="DETECTED (exit $rc, FAIL lines $nfail)" || verdict="MISSED (exit $rc)  <== PROBE GAP"; else [ $caught = 0 ] && verdict="CLEAN (exit $rc, FAIL lines 0)" || verdict="UNEXPECTED FAIL (exit $rc, FAIL lines $nfail)"; fi
  echo "$id [$drv] $(echo $probe | sed 's#.*/##') -> $verdict | $(grep -aE '^ℹ (pass|fail) ' $E/$id-$drv.log | tr '\n' ' ') | $(grep -aE '=> FAIL|=> FINDING' $E/$id-$drv.log | head -3 | cut -c1-170 | tr '\n' ' ')" | tee -a $SUM
  git -C $M checkout -q -- .
}
AU=tests/security/p2-125s5/p2-125s5-au3.test.mts; NF=tests/security/p2-125s6/p2-125s6-nf24.test.mts; RR=tests/security/p2-125s6/p2-125s6-rraw.test.mts; NW=tests/security/p2-131bc/p2-131bc-new-writers.test.mts
echo "# mutants run $(date '+%F %T %Z') on 211b90bc (mutant worktree), probes from $(git -C $W rev-parse --short HEAD)" | tee -a $SUM
# negative control: unmutated 211b90bc must be clean with the UPDATED probes
run CTL-au3 $AU sqljs PASS; run CTL-rraw $RR sqljs PASS; run CTL-nf24 $NF sqljs PASS; run CTL-nw $NW sqljs PASS
# R-RAW-1/2 mutants
mut x $S/services/sessionService.ts "  const nextVersion = Number(row.version) + 1;
  // P2-073 + AU-3" "  await db.run(\`INSERT INTO audit_event (id, tenant_id, school_id, actor_id, action, entity_type, entity_id, state_version) VALUES (?, ?, ?, ?, 'mutant', 'x', 'x', 1)\`, [randomUUID(), actor.tenantId, actor.schoolId, actor.actorId]);
  const nextVersion = Number(row.version) + 1;
  // P2-073 + AU-3" && run MUT-rraw-bypass-insert $RR sqljs DETECT
mut x $S/services/batchService.ts "      const written = await getBatchScoped(db, actor, batchId);
      return await toDto(db, written);" "      await insertRawAuditEvent(db, { tenantId: actor.tenantId, schoolId: actor.schoolId, actorId: actor.actorId, action: 'batch.mutant_extra', entityType: 'batch', entityId: batchId, stateVersion: 1 });
      const written = await getBatchScoped(db, actor, batchId);
      return await toDto(db, written);" && run MUT-rraw-new-unpinned-writer $RR sqljs DETECT
mut x $S/util/rawAudit.ts "  assertNoCoreForbiddenAuditPayload(input.payload);
  const payloadJson" "  const payloadJson" && run MUT-rraw-outbox-skips-denylist $RR sqljs DETECT
mut x $S/services/dismissalService.ts "          otherMethod: method,
          reasonCode: reason," "          otherMethod: method,
          note: 'free text',
          reasonCode: reason," && run MUT-rraw-newwriter-forbidden-key-live $NW sqljs DETECT
# AU-3 mutants
mut x $S/services/sessionService.ts "        rosterRowsProvisioned,
      }," "      }," && run MUT-au3-drop-rosterRowsProvisioned $AU sqljs DETECT
mut x $S/util/auditEvent.ts "  assertNoForbiddenAuditPayload(input.afterState);
  await db.run(" "  assertNoForbiddenAuditPayload(input.afterState);
  if (input.action === 'session.started') return;
  await db.run(" && run MUT-au3-lost-audit-session-started $AU sqljs DETECT
mut x $S/services/visitService.ts "      await insertRawAuditEvent(db, {
        id: auditId,
        tenantId: actor.tenantId,
        schoolId: actor.schoolId,
        actorId: actor.actorId,
        action: 'visit.exited'," "      if (false) await insertRawAuditEvent(db, {
        id: auditId,
        tenantId: actor.tenantId,
        schoolId: actor.schoolId,
        actorId: actor.actorId,
        action: 'visit.exited'," && run MUT-nw-lost-audit-visit-exited $NW sqljs DETECT
mut x $S/services/batchService.ts "      if (run.changes !== 1) {
        throw await batchRaceConflict(db, actor, batchId, String(row.state), 'close'," "      if (false) {
        throw await batchRaceConflict(db, actor, batchId, String(row.state), 'close'," && run MUT-nw-close-no-changes-guard-removed $NW pg DETECT
mut x $S/services/visitService.ts "      if (run.changes !== 1) {
        throw new ApiError(409, 'STALE_VERSION', 'Visit changed before exit');" "      if (false) {
        throw new ApiError(409, 'STALE_VERSION', 'Visit changed before exit');" && run MUT-nw-exit-no-changes-guard-removed $NW pg DETECT
mut x $S/services/dismissalService.ts "      if (run.changes !== 1) {
        throw dismissalRaceConflict(
          actor,
          await getDismissalScoped(db, actor, dismissalId),
          String(row.state),
          'mark_absent'," "      if (false) {
        throw dismissalRaceConflict(
          actor,
          await getDismissalScoped(db, actor, dismissalId),
          String(row.state),
          'mark_absent',"  && run MUT-nw-markabsent-no-changes-guard-removed $NW pg DETECT
# mark-absent: the changes===1 guard alone is shadowed by the advisory lock + in-tx re-check (equivalent mutant above); remove BOTH -> the race must be caught
mut x $S/services/dismissalService.ts "      await lockStudentRelease(db, actor.schoolId, String(pre.student_id));" "      /* lock removed */" && mut x $S/services/dismissalService.ts "      const { session } = await assertDispositionPreconditions(db, actor, row, expectedVersion, 'absent');" "      const session = (await getSessionScoped(db, actor, String(row.session_id)));" && mut x $S/services/dismissalService.ts "      if (run.changes !== 1) {
        throw dismissalRaceConflict(
          actor,
          await getDismissalScoped(db, actor, dismissalId),
          String(row.state),
          'mark_absent'," "      if (false) {
        throw dismissalRaceConflict(
          actor,
          await getDismissalScoped(db, actor, dismissalId),
          String(row.state),
          'mark_absent'," && run MUT-nw-markabsent-lock-recheck-guard-all-removed $NW pg DETECT
# same-transaction mutant: swallow audit-insert failures in startSession (state change survives a failed audit)
mut x $S/util/auditEvent.ts "  assertNoForbiddenAuditPayload(input.afterState);
  await db.run(" "  assertNoForbiddenAuditPayload(input.afterState);
  try { await db.run(" && mut x $S/util/auditEvent.ts "      input.sessionId ?? null,
      input.recordedAt ?? new Date().toISOString(),
    ],
  );
}" "      input.sessionId ?? null,
      input.recordedAt ?? new Date().toISOString(),
    ],
  ); } catch { /* swallowed */ }
}" && run MUT-au3-swallowed-audit-failure $AU sqljs DETECT
# NF-24 mutants (race guard on the start-provisioned row removed -> both different-key creates bind)
mut x $S/services/visitService.ts "WHERE id = ? AND school_id = ? AND state = 'expected' AND visit_id IS NULL" "WHERE id = ? AND school_id = ? AND state = 'expected'" && run MUT-nf24-bind-guard-removed $NF pg DETECT
# canonical-id FIX validation: lower-case path ids at the route (the fix I will recommend) -> NW-CANON must go clean on pg
mut x $S/routes/register.ts "return visits.exitVisit(db, actor, req.params.visitId, req.body, requireIdempotencyKey(req));" "return visits.exitVisit(db, actor, String(req.params.visitId).toLowerCase(), req.body, requireIdempotencyKey(req));" && \
mut x $S/routes/register.ts "return batches.beginBatchClearing(db, actor, req.params.batchId, req.body, requireIdempotencyKey(req));" "return batches.beginBatchClearing(db, actor, String(req.params.batchId).toLowerCase(), req.body, requireIdempotencyKey(req));" && \
mut x $S/routes/register.ts "return batches.closeBatch(db, actor, req.params.batchId, req.body, requireIdempotencyKey(req));" "return batches.closeBatch(db, actor, String(req.params.batchId).toLowerCase(), req.body, requireIdempotencyKey(req));" && \
mut x $S/routes/register.ts "return dismissals.markAbsent(db, actor, req.params.dismissalId, req.body, requireIdempotencyKey(req));" "return dismissals.markAbsent(db, actor, String(req.params.dismissalId).toLowerCase(), req.body, requireIdempotencyKey(req));" && \
mut x $S/routes/register.ts "return dismissals.dismissOtherMethod(db, actor, req.params.dismissalId, req.body, requireIdempotencyKey(req));" "return dismissals.dismissOtherMethod(db, actor, String(req.params.dismissalId).toLowerCase(), req.body, requireIdempotencyKey(req));" && run FIX-canonical-ids-lowercase-at-route $NW pg PASS && grep -a "NW-CANON" $E/FIX-canonical-ids-lowercase-at-route-pg.log | grep -a "=> PASS" >/dev/null && echo "FIX-canonical: NW-CANON => PASS (finding cleared by the route-level lower-casing fix)" | tee -a $SUM || echo "FIX-canonical: NW-CANON still FINDING" | tee -a $SUM
echo "# done $(date '+%F %T %Z')" | tee -a $SUM
