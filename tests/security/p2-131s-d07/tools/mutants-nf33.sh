#!/usr/bin/env bash
# P2-131s-d07 NF-33 guard mutants + NF-33-STD fix candidate. Temp detached worktree (now 7908990b); one mutant at a time; restored after each; never committed.
set -u; W=/workspace/rideguard-wt-security-p131s-d07; M=/workspace/rideguard-wt-security-p131s-d07-mutant; T=$W/tests/security/p2-131s-d07/tools
E=$W/evidence/test-runs/2026-12-12-p2-131s-security-recheck-95074a29/mutants; mkdir -p $E; SUM=$E/SUMMARY.txt
S=services/cloud-api/src/services; P=${PROBE_FILE:-tests/security/p2-131s-d07/p2-131s-d07-nf33.test.mts}
DRV=$1; shift
mut(){ python3 - "$M" "$@" <<'PY' || return 9
import sys
root=sys.argv[1]; args=sys.argv[2:]
for i in range(0,len(args),3):
    p,old,new=root+'/'+args[i],args[i+1],args[i+2]; s=open(p).read()
    assert s.count(old)>=1, "anchor not found in %s: %s" % (p, old[:80])
    s=s.replace(old,new) if new.startswith('ALL:') is False else s
    open(p,'w').write(s)
PY
}
run(){ local id=$1 exp=$2; if [ -n "${ONLY:-}" ] && ! echo "$id" | grep -qE "$ONLY"; then git -C $M checkout -q -- .; return; fi; $T/run-leg.sh $P $DRV $E/$id-$DRV.log fixed $M > /dev/null; local rc=$?
  local bad=$(grep -aoE 'BAD\([0-9]+\)' $E/$id-$DRV.log | tail -1); local fails=$(grep -a '=> FAIL' $E/$id-$DRV.log | cut -c1-160 | head -3 | tr '\n' ' '); local std=$(grep -aoE 'NF-33-STD-EXITED .*=> (PASS|FINDING)' $E/$id-$DRV.log | grep -oE '(PASS|FINDING)$'); local stdc=$(grep -aoE 'STD-MATRIX-CODE .*=> (PASS|FINDING)' $E/$id-$DRV.log | grep -oE '(PASS|FINDING)$')
  local v; case $exp in DETECT) [ "$bad" != "BAD(0)" ] && v="DETECTED" || v="MISSED <== probe gap";; CLEAN) [ "$bad" = "BAD(0)" ] && v="CLEAN" || v="UNEXPECTED FAIL";; FIX) [ "$bad" = "BAD(0)" ] && [ "$std" = PASS ] && v="FIX VALIDATED (NF-33-STD-EXITED PASS, STD-MATRIX-CODE $stdc, BAD(0))" || v="FIX NOT SUFFICIENT ($bad std=$std)";; EQUIV) [ "$bad" = "BAD(0)" ] && v="CLEAN (equivalent: another layer holds)" || v="DETECTED";; esac
  echo "$id [$DRV] exp=$exp -> $v | exit=$rc $bad | $fails" | tee -a $SUM; git -C $M checkout -q -- .; }
echo "# mutants $(date '+%F %T %Z') target=$(git -C $M rev-parse --short HEAD) probe-from=$(git -C $W rev-parse --short HEAD) driver=$DRV" | tee -a $SUM
SCOPE_OLD="  // VISIT_DISASSOCIATED / VISIT_MISMATCH and any student-level check. Also re-run in the write tx.
  assertVisitStateNotTerminal(visit.state);"
SCOPE_NEW="  // VISIT_DISASSOCIATED / VISIT_MISMATCH and any student-level check. Also re-run in the write tx."
EARLY_RSV="  await refuseTerminalVisitInScope(db, actor.schoolId, visitId, { sessionId, requireEnhanced: true });"
LINK="  if (linkVisit) assertVisitStateNotTerminal(linkVisit.state);"; PARTY="  if (partyVisit) assertVisitStateNotTerminal(partyVisit.state);"
COMMIT_EARLY="      await refuseTerminalVisitInScope(db, actor.schoolId, String(reservation.visit_id), { sessionId: String(reservation.session_id) });"
run CTL CLEAN
mut $S/authorizationProtocolService.ts "$EARLY_RSV" "" && run MT1-reserve-early-only EQUIV
mut $S/authorizationProtocolService.ts "$SCOPE_OLD" "$SCOPE_NEW" && run MT2-assertVisitScope-only EQUIV
mut $S/authorizationProtocolService.ts "$EARLY_RSV" "" $S/authorizationProtocolService.ts "$SCOPE_OLD" "$SCOPE_NEW" && run MT3-reserve-early+scope EQUIV
mut $S/authorizationProtocolService.ts "$EARLY_RSV" "" $S/authorizationProtocolService.ts "$SCOPE_OLD" "$SCOPE_NEW" $S/authorizationProtocolService.ts "$LINK" "" $S/authorizationProtocolService.ts "$PARTY" "" && run MT4-reserve-all-layers DETECT
mut $S/authorizationProtocolService.ts "$COMMIT_EARLY" "" $S/authorizationProtocolService.ts "$SCOPE_OLD" "$SCOPE_NEW" $S/authorizationProtocolService.ts "$LINK" "" $S/authorizationProtocolService.ts "$PARTY" "" && run MT5-commit-all-layers DETECT
mut $S/verificationService.ts "  assertVisitStateNotTerminal(visit.state);

  if (body.expectedVersion" "
  if (body.expectedVersion" $S/verificationService.ts "  if (visitNow) assertVisitStateNotTerminal(visitNow.state);" "" && run MT6-verification-both DETECT
mut $S/authorizationProtocolService.ts "  assertVisitStateNotTerminal(visit.state);

  const tokenHash" "
  const tokenHash" && run MT7-qr-validate DETECT
mut $S/guardianArrivalService.ts "  if (TERMINAL_VISIT_STATES.has(String(visit.state))) {
    throw new ApiError(409, 'INVALID_TRANSITION', \`Visit is \${String(visit.state)}\`);
  }" "" $S/guardianArrivalService.ts "      if (visitNow) assertVisitStateNotTerminal(visitNow.state);" "" && run MT8-arrival-takeover DETECT
mut $S/authorizationProtocolService.ts "  assertVisitStateNotTerminal(visit.state);

  const tokenHash" "
  const tokenHash" $S/authorizationProtocolService.ts "$LINK" "" && run MT7b-qr-validate+visitStudentLink DETECT
mut $S/guardianArrivalService.ts "  if (TERMINAL_VISIT_STATES.has(String(visit.state))) {
    throw new ApiError(409, 'INVALID_TRANSITION', \`Visit is \${String(visit.state)}\`);
  }" "" $S/guardianArrivalService.ts "      if (visitNow) assertVisitStateNotTerminal(visitNow.state);" "" $S/authorizationProtocolService.ts "$LINK" "" && run MT8b-arrival-takeover+visitStudentLink DETECT
mut $S/dismissalService.ts "  if (cancelledParties.length > 0) blockers.push({ code: 'visit_party_on_cancelled_visit', studentId });" "" && run MT9-revert-blocker DETECT
# --- c4 (7908990b) mode-independent handoff/confirm guards and NF-30 canonical ids ---
HO_PRE="  await refuseTerminalVisitInScope(db, actor.schoolId, body.visitId, { sessionId: String(row.session_id) });"
HO_TX_OLD="      // P2-131a8: every mode.
      {"
HO_TX_NEW="      if (mode === 'ENHANCED_SECURITY') {"
CF_PRE="    await refuseTerminalVisitInScope(db, actor.schoolId, String(row.visit_id), { sessionId: String(row.session_id) });"
CF_TX="      if (vid) await refuseTerminalVisitInScope(db, actor.schoolId, vid, { sessionId: String(inTx.session_id) });"
enh(){ echo "$1" | sed 's/ });$/, requireEnhanced: true });/'; }
mut $S/dismissalService.ts "$HO_PRE" "$(enh "$HO_PRE")" && run C4-MT1-handoff-precheck-enhanced-only EQUIV
mut $S/dismissalService.ts "$HO_TX_OLD" "$HO_TX_NEW" && run C4-MT2-handoff-tx-enhanced-only EQUIV
mut $S/dismissalService.ts "$HO_PRE" "$(enh "$HO_PRE")" $S/dismissalService.ts "$HO_TX_OLD" "$HO_TX_NEW" && run C4-MT3-handoff-both-enhanced-only DETECT
mut $S/dismissalService.ts "$CF_PRE" "$(enh "$CF_PRE")" && run C4-MT4-confirm-precheck-enhanced-only EQUIV
mut $S/dismissalService.ts "$CF_TX" "$(enh "$CF_TX")" && run C4-MT5-confirm-tx-enhanced-only EQUIV
mut $S/dismissalService.ts "$CF_PRE" "$(enh "$CF_PRE")" $S/dismissalService.ts "$CF_TX" "$(enh "$CF_TX")" && run C4-MT6-confirm-both-enhanced-only DETECT
mut $S/dismissalService.ts "$HO_PRE" "" $S/dismissalService.ts "        if (v) assertVisitStateNotTerminal(v.state);" "" && run C4-MT7-handoff-guards-removed DETECT
CANON="  dismissalId = canonicalUuidPathId(dismissalId); // P2-131a8 NF-30: canonical lower-case idempotency target"
canon1(){ python3 - "$M/$S/dismissalService.ts" "$1" <<'PY'
import sys
p,fn=sys.argv[1],sys.argv[2]; s=open(p).read(); a=s.index('export async function '+fn+'('); line='  dismissalId = canonicalUuidPathId(dismissalId); // P2-131a8 NF-30: canonical lower-case idempotency target\n'; b=s.index(line,a); s=s[:b]+s[b+len(line):]; open(p,'w').write(s)
PY
}
canon1 markAbsent && run C4-MT8-markAbsent-no-canonical DETECT
canon1 dismissOtherMethod && run C4-MT9-dismissOther-no-canonical DETECT
canon1 revertDismissalDisposition && run C4-MT10-revert-no-canonical DETECT
# --- c5 (95074a29) confirm-physical early guard keys on the bound visit (run with PROBE_FILE=.../p2-131s-95-confirm-cancelled.test.mts) ---
C5_NEW="  if (row.visit_id) {
    await refuseTerminalVisitInScope(db, actor.schoolId, String(row.visit_id), { sessionId: String(row.session_id) });"
C5_OLD="  if (row.release_commit_id && String(row.release_commit_id) === body.releaseCommitId && row.visit_id) {
    await refuseTerminalVisitInScope(db, actor.schoolId, String(row.visit_id), { sessionId: String(row.session_id) });"
mut $S/dismissalService.ts "$C5_NEW" "$C5_OLD" && run C5-MT1-confirm-early-guard-back-to-commit-match DETECT
mut $S/dismissalService.ts "$C5_NEW" "  if (false) {
    await refuseTerminalVisitInScope(db, actor.schoolId, String(row.visit_id), { sessionId: String(row.session_id) });" && run C5-MT2-confirm-early-guard-removed DETECT
echo "# done $(date '+%F %T %Z')" | tee -a $SUM
