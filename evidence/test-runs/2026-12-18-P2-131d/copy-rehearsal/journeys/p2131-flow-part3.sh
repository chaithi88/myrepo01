#!/bin/bash
# P2-131d COPY rehearsal, part 3: Standard car path for Jordan via RCC batch staging (classroom_staff ...02 is
# CLASSROOM_DENIED on this DB: staff_classroom_assignment has 0 rows), then reconciliation + close by school_admin.
# COPY ONLY (API 127.0.0.1:14000, PG 127.0.0.1:55433).
set -uo pipefail
B=/workspace/rideguard-backups/2026-12-18-p2-131d
J=$B/rehearsal/journeys
export W=/workspace/rideguard-wt-devops-p2131d-serve API=http://127.0.0.1:14000 SEC=$B/secrets PROBES=$J/probes
SID=82a64d4d-e184-4783-86cb-ac677ae0399b
VID=7e213a14-a53e-4112-9b7a-f3bf15357b8e
RCC=33333333-3333-4333-8333-333333333301
ADM=33333333-3333-4333-8333-333333333304
STAFF=33333333-3333-4333-8333-3333333333a6
JORDAN=44444444-4444-4444-8444-444444444404
RES=$J/results-p2131-part3.tsv; : > "$RES"
T=$(date +%s)
log() { printf '%s\t%s\t%s\t%s\n' "$(TZ=America/Chicago date '+%F %T %Z')" "$1" "$2" "$3" | tee -a "$RES"; }
req() { node "$J/scripts/rgreq.mjs" "$@" >/dev/null 2>&1; }
pj() { jq -r "$2" "$PROBES/$1.json" 2>/dev/null; }
ro() { PGOPTIONS='-c default_transaction_read_only=on' psql -h 127.0.0.1 -p 55433 -U rideguard -X -At -v ON_ERROR_STOP=1 -d rideguard_cloud -c "$1"; }
st() { pj "$1" '.status'; }
code() { pj "$1" '.body.error.code // .body.code // "-"'; }
msg() { pj "$1" '.body.error.message // .body.message // "-"'; }
det() { pj "$1" '(.body.error.details // .body.details // "-") | tostring' | cut -c1-400; }
DJ=$(ro "select id from student_dismissal where session_id='$SID' and student_id='$JORDAN'")
dv() { ro "select version from student_dismissal where id='$DJ'"; }
bv() { ro "select version from batch where id='$BID'"; }
echo "=== part3 start $(TZ=America/Chicago date '+%F %T %Z') ==="

req m-batch $RCC POST /v1/batches "{\"sessionId\":\"$SID\",\"laneId\":\"L1\",\"visitIds\":[\"$VID\"]}" p2131d-batch-$T
BID=$(pj m-batch '.body.batchId // .body.id // .body.batch.batchId')
log "create batch for Jordan visit" "$([ "$(st m-batch)" = 201 ] && echo PASS || echo FAIL)" "status $(st m-batch) $(code m-batch) $(msg m-batch) batch=$BID state=$(pj m-batch '.body.state')"
req m-lock $RCC POST "/v1/batches/$BID/lock" "{\"expectedVersion\":$(bv),\"physicalOrderConfirmed\":true}" p2131d-lock-$T
log "batch lock" "$([ "$(st m-lock)" = 200 ] && echo PASS || echo FAIL)" "status $(st m-lock) $(code m-lock) $(msg m-lock) state=$(pj m-lock '.body.state')"
req m-stage $RCC POST "/v1/batches/$BID/stage" "{\"expectedVersion\":$(bv),\"studentIds\":[\"$JORDAN\"]}" p2131d-stage-$T
log "batch stage Jordan (RCC request_staging)" "$([ "$(st m-stage)" = 200 ] && echo PASS || echo FAIL)" "status $(st m-stage) $(code m-stage) $(msg m-stage) jordan=$(ro "select state from student_dismissal where id='$DJ'")"
for step in acknowledge-staging ready; do
  req "m-$step" 33333333-3333-4333-8333-333333333302 POST "/v1/dismissals/$DJ/$step" "{\"expectedVersion\":$(dv)}" p2131d-m-$step-$T
  log "Jordan $step (classroom_staff ...02)" INFO "status $(st m-$step) $(code m-$step) $(msg m-$step)"
done
echo "visit state: $(ro "select state||' v'||version from vehicle_visit where id='$VID'")  batch: $(ro "select state||' v'||version from batch where id='$BID'")  jordan: $(ro "select state||' v'||version from student_dismissal where id='$DJ'")"
req m-handoff $STAFF POST "/v1/dismissals/$DJ/handoff" "{\"expectedVersion\":$(dv),\"visitId\":\"$VID\"}" p2131d-m-handoff-$T
log "Jordan handoff (pickup_staff)" INFO "status $(st m-handoff) $(code m-handoff) $(msg m-handoff) state=$(pj m-handoff '.body.state')"

echo "--- rows"
ro "select st.display_name, d.state, coalesce(d.other_method,'-'), d.version from student_dismissal d join student st on st.id=d.student_id where d.session_id='$SID' order by 1"
echo "=== end $(TZ=America/Chicago date '+%F %T %Z') ==="
