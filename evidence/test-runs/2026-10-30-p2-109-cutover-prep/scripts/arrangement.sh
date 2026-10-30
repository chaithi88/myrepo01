#!/bin/bash
# P2-109 rev3 rehearsal harness (THROWAWAY ONLY): runs one arrangement against API=:4910 / DB=:55432/<db>, records every
# status. Usage: arrangement.sh <A|B|C> <db>. Never targets :4000/:5432. Tokens stay in $SEC (0600, outside git).
set -uo pipefail
ARR=$1; DB=$2
case "$DB" in p2109_arr*_cloud) ;; *) echo "REFUSE db"; exit 9;; esac
EV=/workspace/rideguard-wt-devops-p2109/evidence/test-runs/2026-10-30-p2-109-cutover-prep
export W=/workspace/rideguard-wt-devops-p2109 API=http://127.0.0.1:4910 SCHOOL=22222222-2222-4222-8222-222222222201
OUT=$EV/rehearsal3-run/arr$ARR; mkdir -p "$OUT/probes"; export PROBES=$OUT/probes
export SEC=/workspace/rideguard-rehearsal/p2109-secrets-rehearsal3-$ARR; mkdir -p -m 700 "$SEC"
unset PGOPTIONS; export PGPASSWORD=rideguard
[ "$(psql -h 127.0.0.1 -p 55432 -U rideguard -X -At -d postgres -c 'show data_directory')" = /workspace/rideguard-rehearsal/p2092f-cluster ] || { echo REFUSE; exit 9; }
curl -sf $API/health | grep -q '"pg"' || { echo "API down"; exit 9; }
ro() { PGOPTIONS='-c default_transaction_read_only=on' psql -h 127.0.0.1 -p 55432 -U rideguard -X -At -d "$DB" -c "$1"; }
RCC=33333333-3333-4333-8333-333333333301 VERIFIER=33333333-3333-4333-8333-333333333305 AVERY=33333333-3333-4333-8333-333333333306 STAFF=33333333-3333-4333-8333-3333333333a6
JORDAN=44444444-4444-4444-8444-444444444404 RILEY=44444444-4444-4444-8444-444444444405
SESSION=bbbb2222-2222-4222-8222-222222222201 VISIT=bbbb2222-2222-4222-8222-222222222211 SDATE=2026-09-25 VEH=66666666-6666-4666-8666-666666666601
R=$OUT/results.tsv; printf 'arr\tjourney\tstep\tmethod path\tstatus\tcode/outcome\n' > "$R"
n=0; key() { n=$((n+1)); echo "p2109-r3-$ARR-$n-$(date +%s%N)"; }
# call <journey> <step> <actor> <METHOD> <path> [body] [idem: y|-]
call() { local j=$1 s=$2 a=$3 m=$4 p=$5 b=${6:--} k=-; [ "${7:-y}" = y ] && [ "$m" = POST ] && [ "$a" != public ] && k=$(key)
  node $EV/scripts/rgreq.mjs "$ARR-$s" "$a" "$m" "$p" "$b" "$k" any >/dev/null 2>&1
  local f=$PROBES/$ARR-$s.json st code; st=$(jq -r .status "$f"); code=$(jq -r '.body.code // .body.reasonCode // .body.outcome // .body.state // (if .body.created!=null then "created:\(.body.created)" else "" end) // ""' "$f")
  printf '%s\t%s\t%s\t%s %s\t%s\t%s\n' "$ARR" "$j" "$s" "$m" "$p" "$st" "$code" | tee -a "$R"; }
party() { ro "select student_id||'|'||id||'|'||coalesce(guardian_user_id::text,'-')||'|'||coalesce(delegation_id::text,'-')||'|'||source||'|'||recorded_at from visit_party where visit_id='$1' order by student_id"; }
dis() { ro "select id||'|'||version||'|'||state from student_dismissal where session_id='$SESSION' and student_id='$1'"; }
counts() { for t in $(ro "select tablename from pg_tables where schemaname='public' order by 1"); do echo "$t=$(ro "select count(*) from \"$t\"")"; done; }
counts > "$OUT/counts-before.txt"; party $VISIT > "$OUT/party-11-before.txt"
ro "select id||'|'||state||'|'||version from vehicle_visit order by created_at" > "$OUT/visits-before.txt"

mkvisit() { # <journey> <student> -> VID
  call "$1" "v-create-visit-$2" $RCC POST /v1/visits "{\"sessionId\":\"$SESSION\",\"laneId\":\"L1\",\"vehicleId\":\"$VEH\",\"studentIds\":[\"$2\"],\"queueImmediately\":true}"
  VID=$(jq -r '.body.visitId // empty' "$PROBES/$ARR-v-create-visit-$2.json"); }
guardian() { # <student> <visit> : arrival -> DV (API) -> reserve -> commit -> handoff
  local st=$1 v=$2 sn; sn=${st: -3}
  call guardian "g-arrival-$sn" $STAFF POST "/v1/visits/$v/guardian-arrival" "{\"studentId\":\"$st\",\"guardianUserId\":\"$AVERY\"}" -
  call guardian "g-driver-verification-$sn" $VERIFIER POST "/v1/visits/$v/driver-verifications" '{"driverPersonId":"guardian-avery-synthetic","approvedMethod":"staff_visual_id_check","authorizationRevision":1,"evidenceReference":"p2109-guardian-path"}'
  call guardian "g-reserve-$sn" $STAFF POST "/v1/visits/$v/students/$st/reserve-release" "{\"sessionId\":\"$SESSION\",\"edgeEpoch\":1}"
  local res; res=$(jq -r '.body.reservationId // "none"' "$PROBES/$ARR-g-reserve-$sn.json")
  call guardian "g-commit-$sn" $STAFF POST "/v1/release-reservations/$res/commit-consumption" '{}'
  IFS='|' read -r did dv ds <<< "$(dis $st)"; echo "  dismissal $st: $did v$dv $ds" | tee -a "$OUT/notes.txt"
  call guardian "g-handoff-$sn" $STAFF POST "/v1/dismissals/$did/handoff" "{\"expectedVersion\":$dv,\"visitId\":\"$v\"}"; }
delegate() { # <student> <visit> : delegation -> pass -> validate -> DV (panel values) -> reserve -> commit -> handoff
  local st=$1 v=$2 sn; sn=${st: -3}; rm -f "$SEC/claimToken" "$SEC/opaqueToken"
  local WS WE; WS=$(date -u -d '-5 min' +%FT%T.000Z); WE=$(date -u -d '+6 hours' +%FT%T.000Z)
  call delegate "d-create-delegation-$sn" $AVERY POST /v1/delegations "{\"studentId\":\"$st\",\"schoolDate\":\"$SDATE\",\"windowStart\":\"$WS\",\"windowEnd\":\"$WE\",\"delegateName\":\"Pat Synthetic\",\"delegateContact\":\"pat.synthetic@example.invalid\",\"consentAcknowledged\":true}"
  local did; did=$(jq -r '.body.delegationId // "none"' "$PROBES/$ARR-d-create-delegation-$sn.json")
  call delegate "d-claim-get-$sn" public GET '/v1/claims/{claimToken}'
  call delegate "d-approve-access-$sn" public POST '/v1/claims/{claimToken}/approve-access'
  call delegate "d-present-$sn" public POST '/v1/claims/{claimToken}/presentations' '{}'
  call delegate "d-validate-$sn" $VERIFIER POST /v1/qr-presentations/validate "{\"opaqueToken\":\"{opaqueToken}\",\"visitId\":\"$v\"}"
  jq -r '"  validate valid=\(.body.valid) reason=\(.body.reasonCode) rev=\(.body.authorizationRevision)"' "$PROBES/$ARR-d-validate-$sn.json" | tee -a "$OUT/notes.txt"
  ro "select action||' '||entity_id from audit_event where action like 'visit_party.qr_validate%' order by recorded_at desc limit 1" | sed 's/^/  last validate audit: /' | tee -a "$OUT/notes.txt"
  call delegate "d-driver-verification-$sn" $VERIFIER POST "/v1/visits/$v/driver-verifications" '{"driverPersonId":"delegate-pat-synthetic","approvedMethod":"staff_visual_id_check","authorizationRevision":1,"evidenceReference":"synth-enhanced-verifier-panel"}'
  call delegate "d-reserve-$sn" $STAFF POST "/v1/delegations/$did/reserve-release" "{\"studentId\":\"$st\",\"sessionId\":\"$SESSION\",\"authorizationRevision\":1,\"edgeEpoch\":1,\"visitId\":\"$v\"}"
  local res; res=$(jq -r '.body.reservationId // "none"' "$PROBES/$ARR-d-reserve-$sn.json")
  call delegate "d-commit-$sn" $STAFF POST "/v1/delegations/$did/commit-consumption" "{\"reservationId\":\"$res\"}"
  IFS='|' read -r dsid dv ds <<< "$(dis $st)"; echo "  dismissal $st: $dsid v$dv $ds" | tee -a "$OUT/notes.txt"
  call delegate "d-handoff-$sn" $STAFF POST "/v1/dismissals/$dsid/handoff" "{\"expectedVersion\":$dv,\"visitId\":\"$v\"}"; }

case "$ARR" in
  A) guardian $JORDAN $VISIT; mkvisit delegate $RILEY; delegate $RILEY "$VID";;
  B) delegate $JORDAN $VISIT; mkvisit guardian $RILEY; guardian $RILEY "$VID";;
  C) mkvisit delegate $JORDAN; [ -n "$VID" ] && delegate $JORDAN "$VID"; guardian $JORDAN $VISIT
     mkvisit guardian $RILEY; [ -n "$VID" ] && guardian $RILEY "$VID";;
  D) # control: is the fresh guardian-path driver verification actually needed? (seeded eeee…01 predates the party)
     call guardian g-arrival-404 $STAFF POST "/v1/visits/$VISIT/guardian-arrival" "{\"studentId\":\"$JORDAN\",\"guardianUserId\":\"$AVERY\"}" -
     call guardian g-reserve-404 $STAFF POST "/v1/visits/$VISIT/students/$JORDAN/reserve-release" "{\"sessionId\":\"$SESSION\",\"edgeEpoch\":1}"
     res=$(jq -r '.body.reservationId // "none"' "$PROBES/$ARR-g-reserve-404.json")
     call guardian g-commit-404 $STAFF POST "/v1/release-reservations/$res/commit-consumption" '{}'
     IFS='|' read -r did dv ds <<< "$(dis $JORDAN)"
     call guardian g-handoff-404-no-fresh-dv $STAFF POST "/v1/dismissals/$did/handoff" "{\"expectedVersion\":$dv,\"visitId\":\"$VISIT\"}"
     call guardian g-driver-verification-404 $VERIFIER POST "/v1/visits/$VISIT/driver-verifications" '{"driverPersonId":"guardian-avery-synthetic","approvedMethod":"staff_visual_id_check","authorizationRevision":1,"evidenceReference":"p2109-guardian-path"}'
     IFS='|' read -r did dv ds <<< "$(dis $JORDAN)"
     call guardian g-handoff-404-after-dv $STAFF POST "/v1/dismissals/$did/handoff" "{\"expectedVersion\":$dv,\"visitId\":\"$VISIT\"}";;
esac
party $VISIT > "$OUT/party-11-after.txt"; counts > "$OUT/counts-after.txt"
ro "select id||'|'||state||'|'||version from vehicle_visit order by created_at" > "$OUT/visits-after.txt"
ro "select student_id||'|'||state||'|'||version from student_dismissal where session_id='$SESSION' order by student_id" > "$OUT/dismissals-after.txt"
join -t= "$OUT/counts-before.txt" "$OUT/counts-after.txt" | awk -F= '$2!=$3{print $1" +"($3-$2)}' > "$OUT/deltas.txt"
ro "select action, count(*) from audit_event where recorded_at > now() - interval '10 min' group by 1 order by 1" > "$OUT/audit-actions.txt"
echo "--- …11 party before/after"; cat "$OUT/party-11-before.txt"; cat "$OUT/party-11-after.txt"
diff -q "$OUT/party-11-before.txt" "$OUT/party-11-after.txt" >/dev/null && echo "…11 party row UNCHANGED" | tee -a "$OUT/notes.txt" || echo "…11 party row MODIFIED" | tee -a "$OUT/notes.txt"
echo "--- deltas"; cat "$OUT/deltas.txt"; echo "--- audit"; cat "$OUT/audit-actions.txt"
for f in "$SEC"/*; do [ -f "$f" ] && grep -rqF "$(cat "$f")" "$OUT" && echo "LEAK $f"; done; echo "leak-scan done"
