#!/bin/bash
set -uo pipefail
E=${E:-/workspace/rideguard-wt-devops-p2129b/evidence/test-runs/2026-11-24-P2-129b}
RUN=$E/journeys
PROBES=$RUN/probes
SEC=/workspace/rideguard-backups/2026-11-24-p2-129b/secrets
W=/workspace/rideguard-wt-devops-p2129b-serve
API=http://127.0.0.1:4900
SCHOOL=22222222-2222-4222-8222-222222222201
CPORT=55432
CDB=rideguard_cloud
RCC=33333333-3333-4333-8333-333333333301
VERIFIER=33333333-3333-4333-8333-333333333305
AVERY=33333333-3333-4333-8333-333333333306
STAFF=33333333-3333-4333-8333-3333333333a6
JORDAN=44444444-4444-4444-8444-444444444404
RILEY=44444444-4444-4444-8444-444444444405
SESSION=bbbb2222-2222-4222-8222-222222222201
VISIT=bbbb2222-2222-4222-8222-222222222211
QUINN_VEHICLE=66666666-6666-4666-8666-666666666601
RESULTS=$RUN/results.tsv
: > "$RESULTS"
logres() { echo -e "$1\t$2\t$3" | tee -a "$RESULTS"; }
stop() { logres "$1" FAIL "$2"; echo "STOP $1: $2"; exit 1; }
req() { node "$E/journeys/scripts/rgreq.mjs" "$@"; }
ro() { PGOPTIONS='-c default_transaction_read_only=on' psql -h 127.0.0.1 -p "$CPORT" -U rideguard -X -At -v ON_ERROR_STOP=1 -d "$1" -c "$2"; }
party11() { ro "$CDB" "select id||'|'||coalesce(guardian_user_id::text,'-')||'|'||coalesce(delegation_id::text,'-')||'|'||recorded_at from visit_party where visit_id='$VISIT' and student_id='$JORDAN'"; }
today() { TZ=America/Chicago date +%F; }

echo "=== journeys start $(TZ=America/Chicago date '+%F %T %Z') API=$API ==="

# 0. seven personas /v1/me + Jordan inventory
for a in 01 02 04 05 06 07 a6; do
  id=33333333-3333-4333-8333-3333333333$a
  if req "me-$a" "$id" GET /v1/me - - 200; then
    logres "GET /v1/me $a" PASS "$(jq -r '.body.displayName // .body.actorId' $PROBES/me-$a.json)"
  else
    logres "GET /v1/me $a" FAIL "status $(jq -r .status $PROBES/me-$a.json 2>/dev/null || echo missing)"
  fi
done
JST=$(ro "$CDB" "select state||' v'||version||' visit='||visit_id from student_dismissal where id='bbbb2222-2222-4222-8222-222222222221'")
echo "Jordan ...221: $JST"
if [ "$JST" = "ready_for_pickup v1 visit=bbbb2222-2222-4222-8222-222222222211" ]; then logres "Jordan inventory" PASS "$JST"; else logres "Jordan inventory" FAIL "$JST"; fi

# k
ro "$CDB" "select coalesce(guardian_user_id::text,'-')||'|'||coalesce(delegation_id::text,'-') from visit_party where visit_id='$VISIT' and student_id='$JORDAN'" | tee "$RUN/k-party-before.txt"
req k-today-avery $AVERY GET "/v1/parent/today?schoolDate=2026-09-25" || stop k "parent today 2026-09-25"
FD=$(TZ=America/Chicago date -d "$( [ $(TZ=America/Chicago date +%u) -ge 5 ] && echo 'next monday' || echo tomorrow )" +%F)
K1=p2129b-k-plan-$(date +%s); K2=p2129b-k-cancel-$(date +%s)
req k-change-request-bus $AVERY POST "/v1/pickup-plans/$JORDAN/change-requests" "{\"schoolDate\":\"$FD\",\"toMethod\":\"bus\",\"reason\":\"P2-129b rehearsal cancel probe\"}" "$K1" 201 || stop k "change request"
CR=$(jq -r '.body.changeRequest.changeRequestId' "$PROBES/k-change-request-bus.json")
[ -n "$CR" ] && [ "$CR" != null ] || stop k "no change request id"
req k-cancel $AVERY POST "/v1/pickup-plan-change-requests/$CR/cancel" '{"expectedVersion":1,"reason":"P2-129b rehearsal cancel probe"}' "$K2" 200 || stop k "cancel"
req k-cancel-replay $AVERY POST "/v1/pickup-plan-change-requests/$CR/cancel" '{"expectedVersion":1,"reason":"P2-129b rehearsal cancel probe"}' "$K2" 200 || stop k "cancel replay"
req k-guardians-staff $STAFF GET "/v1/visits/$VISIT/students/$JORDAN/guardians" || stop k "guardians list"
grep -q "^$AVERY|-$" "$RUN/k-party-before.txt" || stop k "visit party is not Avery"
req k-arrival-staff $STAFF POST "/v1/visits/$VISIT/guardian-arrival" "{\"studentId\":\"$JORDAN\",\"guardianUserId\":\"$AVERY\"}" - 200 || stop k "arrival"
jq -e '.body.created == false' "$PROBES/k-arrival-staff.json" >/dev/null || stop k "arrival created a second row"
party11 > "$RUN/k-party-11-after.txt"
logres k PASS "arrival 200 created:false; plan $CR cancelled"

# k-dv
req k-dv-guardian $VERIFIER POST "/v1/visits/$VISIT/driver-verifications" '{"driverPersonId":"guardian-avery-synthetic","approvedMethod":"staff_visual_id_check","authorizationRevision":1,"evidenceReference":"p2129b-guardian-path"}' p2129b-kdv-$(date +%s) 201 || stop k-dv "guardian driver verification"
ro "$CDB" "select dv.id, dv.recorded_at >= vp.recorded_at from driver_verification dv join visit_party vp on vp.visit_id=dv.visit_id and vp.student_id='$JORDAN' where dv.visit_id='$VISIT' order by dv.recorded_at desc limit 1" | tee "$RUN/k-dv-check.txt"
grep -q '|t$' "$RUN/k-dv-check.txt" || stop k-dv "newest verification not at/after Avery party"
logres k-dv PASS "verification after Avery party"

# k-release
[ "$(ro "$CDB" "select count(*) from release_reservation where visit_id='$VISIT' and student_id='$JORDAN'")" = 0 ] || stop k-release "already has reservation"
req k-reserve $STAFF POST "/v1/visits/$VISIT/students/$JORDAN/reserve-release" "{\"sessionId\":\"$SESSION\",\"edgeEpoch\":1}" p2129b-kres-$(date +%s) 200 || stop k-release "reserve"
jq -e '.body.partyType=="guardian"' "$PROBES/k-reserve.json" >/dev/null || stop k-release "partyType not guardian"
RES=$(jq -r .body.reservationId "$PROBES/k-reserve.json")
req k-commit $STAFF POST "/v1/release-reservations/$RES/commit-consumption" '{}' p2129b-kcom-$(date +%s) 200 || stop k-release "commit"
party11 | diff "$RUN/k-party-11-after.txt" - >/dev/null || stop k-release "party changed"
logres k-release PASS "reservation $RES reserved+committed"

# k-handoff
IFS='|' read -r DISID DISV DISS <<< "$(ro "$CDB" "select id||'|'||version||'|'||state from student_dismissal where session_id='$SESSION' and student_id='$JORDAN'")"
echo "  dismissal $DISID v$DISV $DISS"
[ "$DISS" = ready_for_pickup ] || stop k-handoff "Jordan dismissal is $DISS"
req k-handoff $STAFF POST "/v1/dismissals/$DISID/handoff" "{\"expectedVersion\":$DISV,\"visitId\":\"$VISIT\"}" p2129b-khand-$(date +%s) 200 || stop k-handoff "handoff"
jq -e '.body.state=="release_authorized"' "$PROBES/k-handoff.json" >/dev/null || stop k-handoff "not release_authorized"
party11 | diff "$RUN/k-party-11-after.txt" - >/dev/null || stop k-handoff "party changed"
logres k-handoff PASS "Jordan release_authorized on ...11"

# v create Riley visit on EXISTING session (do not start a new session)
[ "$(ro "$CDB" "select count(*) from student_dismissal where session_id='$SESSION' and student_id='$RILEY'")" = 0 ] || stop v "Riley already has a dismissal"
req v-create-visit $RCC POST /v1/visits "{\"sessionId\":\"$SESSION\",\"laneId\":\"L1\",\"vehicleId\":\"$QUINN_VEHICLE\",\"studentIds\":[\"$RILEY\"],\"queueImmediately\":true}" p2129b-v-visit-$(date +%s) 201 || stop v "create visit"
DVISIT=$(jq -r '.body.visitId // .body.id' "$PROBES/v-create-visit.json")
[ -n "$DVISIT" ] && [ "$DVISIT" != null ] || stop v "no visit id"
[ "$DVISIT" != "$VISIT" ] || stop v "created visit is ...11"
echo "$DVISIT|$RILEY|$SESSION|2026-09-25" > "$RUN/p-pair.txt"
logres v PASS "Riley visit $DVISIT in existing session (no new session start)"

# g
DSTUDENT=$RILEY; DDATE=2026-09-25
[ -e "$SEC/claimToken" ] && rm -f "$SEC/claimToken"  # this is a first run
WS=$(date -u -d '-5 min' +%FT%T.000Z); WE=$(date -u -d '+6 hours' +%FT%T.000Z); KG=p2129b-g-deleg-$(date +%s)
req g-create-delegation $AVERY POST /v1/delegations "{\"studentId\":\"$DSTUDENT\",\"schoolDate\":\"$DDATE\",\"windowStart\":\"$WS\",\"windowEnd\":\"$WE\",\"delegateName\":\"Pat Synthetic\",\"delegateContact\":\"pat.synthetic@example.invalid\",\"consentAcknowledged\":true}" "$KG" 201 || stop g "create delegation"
[ -s "$SEC/claimToken" ] || stop g "claimToken not captured"
jq -r .body.delegationId "$PROBES/g-create-delegation.json" > "$RUN/g-delegation-id.txt"
logres g PASS "delegation $(cat $RUN/g-delegation-id.txt) active"

# h
req h-claim-get public GET '/v1/claims/{claimToken}' || stop h "claim get"
req h-approve-access public POST '/v1/claims/{claimToken}/approve-access' || stop h "approve-access"
req h-present public POST '/v1/claims/{claimToken}/presentations' '{}' || stop h "presentation"
logres h PASS "claim approved and presentation minted"

# i QR validate on Riley visit, never ...11
req i-present-fresh public POST '/v1/claims/{claimToken}/presentations' '{}' || stop i "re-mint"
req i-validate $VERIFIER POST /v1/qr-presentations/validate "{\"opaqueToken\":\"{opaqueToken}\",\"visitId\":\"$DVISIT\"}" p2129b-i-validate-$(date +%s) 200 || stop i "validate"
DID=$(cat "$RUN/g-delegation-id.txt")
jq -e --arg d "$DID" --arg s "$DSTUDENT" '.body.valid==true and .body.consumed==false and .body.delegationId==$d and .body.studentId==$s' "$PROBES/i-validate.json" >/dev/null || stop i "validate body unexpected"
ro "$CDB" "select coalesce(guardian_user_id::text,'-')||'|'||coalesce(delegation_id::text,'-') from visit_party where visit_id='$DVISIT' and student_id='$DSTUDENT'" | tee "$RUN/i-party-after.txt"
grep -q "^-|$DID$" "$RUN/i-party-after.txt" || stop i "pair visit_party is not the delegate"
party11 | diff "$RUN/k-party-11-after.txt" - >/dev/null || stop i "...11 party changed"
logres i PASS "QR valid:true consumed:false on Riley visit; ...11 untouched"

# j teacher verify
REV=$(jq -r '.body.authorizationRevision // 1' "$PROBES/i-validate.json")
req j-driver-verification $VERIFIER POST "/v1/visits/$DVISIT/driver-verifications" "{\"driverPersonId\":\"delegate-pat-synthetic\",\"approvedMethod\":\"staff_visual_id_check\",\"authorizationRevision\":$REV,\"evidenceReference\":\"synth-enhanced-verifier-panel\"}" p2129b-j-dv-$(date +%s) 201 || stop j "driver verification"
ro "$CDB" "select dv.id, dv.recorded_at >= vp.recorded_at as after_party from driver_verification dv join visit_party vp on vp.visit_id=dv.visit_id and vp.student_id='$DSTUDENT' where dv.visit_id='$DVISIT' order by dv.recorded_at desc limit 1" | tee "$RUN/j-dv-check.txt"
grep -q '|t$' "$RUN/j-dv-check.txt" || stop j "verification not after party"
party11 | diff "$RUN/k-party-11-after.txt" - >/dev/null || stop j "...11 party changed"
logres j PASS "driver verification on Riley visit after party; journey ends here"

# skips
logres x SKIP "delegate reserve/commit/handoff not run; known 403 AUTHORIZATION_INVALID (Riley has no authorized_driver; seed-only)"
logres s2 SKIP "second same-date session not created (never start a session on a date that already has one); known 409 ALREADY_CONSUMED for Jordan after k-handoff"

# RCC read of existing session (no start)
if req rcc-snapshot $RCC GET "/v1/sessions/$SESSION/snapshot" - - 200; then
  logres "RCC snapshot existing session" PASS "200 (no session start)"
else
  logres "RCC snapshot existing session" FAIL "not 200"
fi

echo "=== journeys done $(TZ=America/Chicago date '+%F %T %Z') ==="
cat "$RESULTS"
