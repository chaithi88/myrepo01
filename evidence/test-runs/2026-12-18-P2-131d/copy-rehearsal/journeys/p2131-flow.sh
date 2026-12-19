#!/bin/bash
# P2-131d COPY rehearsal: P2-131 dispositions / reconciliation / close on a NEW synthetic session date.
# Runs ONLY against the disposable copy (API 127.0.0.1:14000, PG 127.0.0.1:55433). Never live.
set -uo pipefail
B=/workspace/rideguard-backups/2026-12-18-p2-131d
J=$B/rehearsal/journeys
export W=/workspace/rideguard-wt-devops-p2131d-serve API=http://127.0.0.1:14000 SEC=$B/secrets PROBES=$J/probes
DATE=${DATE:-2026-12-21}
SCHOOL=22222222-2222-4222-8222-222222222201
RCC=33333333-3333-4333-8333-333333333301
ADM=33333333-3333-4333-8333-333333333304
AVERY=33333333-3333-4333-8333-333333333306
STAFF=33333333-3333-4333-8333-3333333333a6
ALICE=44444444-4444-4444-8444-444444444401
BOB=44444444-4444-4444-8444-444444444402
JORDAN=44444444-4444-4444-8444-444444444404
RILEY=44444444-4444-4444-8444-444444444405
RES=$J/results-p2131.tsv; : > "$RES"
T=$(date +%s)
log() { printf '%s\t%s\t%s\t%s\n' "$(TZ=America/Chicago date '+%F %T %Z')" "$1" "$2" "$3" | tee -a "$RES"; }
req() { node "$J/scripts/rgreq.mjs" "$@" >/dev/null 2>&1; }
pj() { jq -r "$2" "$PROBES/$1.json" 2>/dev/null; }
ro() { PGOPTIONS='-c default_transaction_read_only=on' psql -h 127.0.0.1 -p 55433 -U rideguard -X -At -v ON_ERROR_STOP=1 -d rideguard_cloud -c "$1"; }
st() { pj "$1" '.status'; }
code() { pj "$1" '.body.error.code // .body.code // "-"'; }
det() { pj "$1" '(.body.error.details // .body.details // "-") | tostring' | cut -c1-300; }

echo "=== P2-131 COPY flow start $(TZ=America/Chicago date '+%F %T %Z') date=$DATE ==="

req s-create $RCC POST /v1/sessions "{\"schoolId\":\"$SCHOOL\",\"schoolDate\":\"$DATE\",\"mode\":\"STANDARD\",\"policyRevision\":1}" p2131d-create-$T
SID=$(pj s-create '.body.sessionId // .body.session.sessionId')
log "create session $DATE" "$([ "$(st s-create)" = 201 ] && echo PASS || echo FAIL)" "status $(st s-create) $(code s-create) session $SID"
req s-start $RCC POST "/v1/sessions/$SID/start" '{"expectedVersion":1}' p2131d-start-$T
log "start session (roster provisioning)" "$([ "$(st s-start)" = 200 ] && echo PASS || echo FAIL)" "status $(st s-start) $(code s-start) provisioned=$(pj s-start '.body.rosterRowsProvisioned // .body.session.rosterRowsProvisioned')"
req d-list $ADM GET "/v1/dismissals?sessionId=$SID"
pj d-list '.body.dismissals[] | [.studentId,.state,.version,(.visitId//"-"),(.otherMethod//"-")] | @tsv' | tee "$J/dismissals-after-start.tsv"
did() { pj d-list ".body.dismissals[] | select(.studentId==\"$1\") | .dismissalId"; }
ver() { ro "select version from student_dismissal where id='$1'"; }

req p-riley-walker $AVERY POST "/v1/pickup-plans/$RILEY/change-requests" "{\"schoolDate\":\"$DATE\",\"toMethod\":\"walker\",\"reason\":\"P2-131d copy rehearsal\"}" p2131d-plan-riley-$T
log "plan Riley -> walker ($DATE)" "$([ "$(pj p-riley-walker '.body.changeRequest.disposition')" = applied ] && echo PASS || echo INFO)" "status $(st p-riley-walker) $(code p-riley-walker) disposition=$(pj p-riley-walker '.body.changeRequest.disposition')"
req p-riley-get $AVERY GET "/v1/pickup-plans/$RILEY?schoolDate=$DATE"
log "Riley plan on $DATE" INFO "method=$(pj p-riley-get '.body.plan.method')"

DR=$(did $RILEY); DA=$(did $ALICE); DJ=$(did $JORDAN); DB=$(did $BOB)
req x-riley-walker $ADM POST "/v1/dismissals/$DR/dismiss-other-method" "{\"expectedVersion\":$(ver $DR),\"method\":\"walker\",\"reasonCode\":\"school_record\"}" p2131d-riley-walker-$T
log "Riley dismiss-other-method walker" "$([ "$(st x-riley-walker)" = 200 ] && echo PASS || echo FAIL)" "status $(st x-riley-walker) $(code x-riley-walker) state=$(pj x-riley-walker '.body.state') otherMethod=$(pj x-riley-walker '.body.otherMethod')"
req x-riley-bus-mismatch $ADM POST "/v1/dismissals/$DR/dismiss-other-method" "{\"expectedVersion\":$(ver $DR),\"method\":\"bus\",\"reasonCode\":\"school_record\"}" p2131d-riley-bus-$T
log "negative: Riley bus after walker recorded" INFO "status $(st x-riley-bus-mismatch) $(code x-riley-bus-mismatch)"
req x-alice-absent $ADM POST "/v1/dismissals/$DA/mark-absent" "{\"expectedVersion\":$(ver $DA),\"reasonCode\":\"school_record\"}" p2131d-alice-absent-$T
log "Alice mark-absent" "$([ "$(st x-alice-absent)" = 200 ] && echo PASS || echo FAIL)" "status $(st x-alice-absent) $(code x-alice-absent) state=$(pj x-alice-absent '.body.state')"
req x-bob-bus-noplan $ADM POST "/v1/dismissals/$DB/dismiss-other-method" "{\"expectedVersion\":$(ver $DB),\"method\":\"bus\",\"reasonCode\":\"school_record\"}" p2131d-bob-bus-$T
log "negative: Bob bus with no plan on $DATE" INFO "status $(st x-bob-bus-noplan) $(code x-bob-bus-noplan)"
req x-jordan-walker-mismatch $ADM POST "/v1/dismissals/$DJ/dismiss-other-method" "{\"expectedVersion\":$(ver $DJ),\"method\":\"walker\",\"reasonCode\":\"school_record\"}" p2131d-jordan-walker-$T
log "negative: Jordan walker (no walker plan)" INFO "status $(st x-jordan-walker-mismatch) $(code x-jordan-walker-mismatch)"

req x-alice-revert $ADM POST "/v1/dismissals/$DA/revert" "{\"expectedVersion\":$(ver $DA),\"reasonCode\":\"recorded_in_error\"}" p2131d-alice-revert-$T
log "Alice revert (recorded_in_error)" "$([ "$(st x-alice-revert)" = 200 ] && echo PASS || echo FAIL)" "status $(st x-alice-revert) $(code x-alice-revert) state=$(pj x-alice-revert '.body.state')"
req x-alice-absent2 $ADM POST "/v1/dismissals/$DA/mark-absent" "{\"expectedVersion\":$(ver $DA),\"reasonCode\":\"school_record\"}" p2131d-alice-absent2-$T
log "Alice mark-absent again" "$([ "$(st x-alice-absent2)" = 200 ] && echo PASS || echo FAIL)" "status $(st x-alice-absent2) $(code x-alice-absent2) state=$(pj x-alice-absent2 '.body.state')"
req x-bob-absent $ADM POST "/v1/dismissals/$DB/mark-absent" "{\"expectedVersion\":$(ver $DB),\"reasonCode\":\"school_record\"}" p2131d-bob-absent-$T
log "Bob mark-absent" "$([ "$(st x-bob-absent)" = 200 ] && echo PASS || echo FAIL)" "status $(st x-bob-absent) $(code x-bob-absent)"

req v-jordan $RCC POST /v1/visits "{\"sessionId\":\"$SID\",\"laneId\":\"L1\",\"vehicleId\":\"66666666-6666-4666-8666-666666666601\",\"studentIds\":[\"$JORDAN\"],\"queueImmediately\":true}" p2131d-visit-$T
VID=$(pj v-jordan '.body.visitId // .body.id')
log "create Jordan car visit" "$([ "$(st v-jordan)" = 201 ] && echo PASS || echo FAIL)" "status $(st v-jordan) $(code v-jordan) visit=$VID state=$(pj v-jordan '.body.state')"
for step in acknowledge-staging ready; do
  req "j-$step" $STAFF POST "/v1/dismissals/$DJ/$step" "{\"expectedVersion\":$(ver $DJ)}" p2131d-j-$step-$T
  log "Jordan $step" "$([ "$(st j-$step)" = 200 ] && echo PASS || echo FAIL)" "status $(st j-$step) $(code j-$step) state=$(pj j-$step '.body.state')"
done
req j-handoff $STAFF POST "/v1/dismissals/$DJ/handoff" "{\"expectedVersion\":$(ver $DJ),\"visitId\":\"$VID\"}" p2131d-j-handoff-$T
log "Jordan handoff" "$([ "$(st j-handoff)" = 200 ] && echo PASS || echo FAIL)" "status $(st j-handoff) $(code j-handoff) state=$(pj j-handoff '.body.state')"
RC=$(pj j-handoff '.body.releaseCommitId')
req j-confirm $STAFF POST "/v1/dismissals/$DJ/confirm-physical-handoff" "{\"expectedVersion\":$(ver $DJ),\"releaseCommitId\":\"$RC\"}" p2131d-j-confirm-$T
log "Jordan confirm-physical-handoff" "$([ "$(st j-confirm)" = 200 ] && echo PASS || echo FAIL)" "status $(st j-confirm) $(code j-confirm) state=$(pj j-confirm '.body.state')"

SV=$(ro "select version from dismissal_session where id='$SID'")
req c-early $RCC POST "/v1/sessions/$SID/close" "{\"expectedVersion\":$SV}" p2131d-close-early-$T
log "reconciliation: close while visit open" INFO "status $(st c-early) $(code c-early) details=$(det c-early)"
VV=$(ro "select version from vehicle_visit where id='$VID'")
req v-exit $RCC POST "/v1/visits/$VID/exit" "{\"expectedVersion\":$VV,\"physicalExitConfirmed\":true}" p2131d-visit-exit-$T
log "visit exit (physicalExitConfirmed)" "$([ "$(st v-exit)" = 200 ] && echo PASS || echo FAIL)" "status $(st v-exit) $(code v-exit) state=$(pj v-exit '.body.state // .body.visit.state')"

SV=$(ro "select version from dismissal_session where id='$SID'")
req c-close $RCC POST "/v1/sessions/$SID/close" "{\"expectedVersion\":$SV}" p2131d-close-$T
log "session close" "$([ "$(st c-close)" = 200 ] && echo PASS || echo FAIL)" "status $(st c-close) $(code c-close) details=$(det c-close)"

echo "--- final rows on COPY for $DATE"
ro "select s.id, s.school_date, s.mode, s.status, s.version from dismissal_session s where s.id='$SID'"
ro "select st.display_name, d.state, d.other_method, d.version, coalesce(d.visit_id::text,'-') from student_dismissal d join student st on st.id=d.student_id where d.session_id='$SID' order by 1"
ro "select id, school_date, status, version from dismissal_session where id='bbbb2222-2222-4222-8222-222222222201'"
ro "select id, state, version, visit_id from student_dismissal where id='bbbb2222-2222-4222-8222-222222222221'"
echo "=== end $(TZ=America/Chicago date '+%F %T %Z') ==="
