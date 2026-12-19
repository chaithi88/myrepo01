#!/bin/bash
# P2-131d COPY rehearsal continuation on session 82a64d4d (2026-12-21, STANDARD) created by p2131-flow.sh.
# Correct actors: staging/ready = classroom_staff ...02; handoff/confirm = pickup_staff ...a6; visit exit = rcc_operator ...01; close = school_admin ...04.
# COPY ONLY (API 127.0.0.1:14000, PG 127.0.0.1:55433).
set -uo pipefail
B=/workspace/rideguard-backups/2026-12-18-p2-131d
J=$B/rehearsal/journeys
export W=/workspace/rideguard-wt-devops-p2131d-serve API=http://127.0.0.1:14000 SEC=$B/secrets PROBES=$J/probes
SID=82a64d4d-e184-4783-86cb-ac677ae0399b
VID=7e213a14-a53e-4112-9b7a-f3bf15357b8e
RCC=33333333-3333-4333-8333-333333333301
TEACH=33333333-3333-4333-8333-333333333302
ADM=33333333-3333-4333-8333-333333333304
STAFF=33333333-3333-4333-8333-3333333333a6
JORDAN=44444444-4444-4444-8444-444444444404
RES=$J/results-p2131-cont.tsv; : > "$RES"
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
echo "=== continuation start $(TZ=America/Chicago date '+%F %T %Z') dismissal=$DJ visit state=$(ro "select state from vehicle_visit where id='$VID'") ==="
for step in acknowledge-staging ready; do
  req "k-$step" $TEACH POST "/v1/dismissals/$DJ/$step" "{\"expectedVersion\":$(ro "select version from student_dismissal where id='$DJ'")}" p2131d-k-$step-$T
  log "Jordan $step (classroom_staff)" "$([ "$(st k-$step)" = 200 ] && echo PASS || echo FAIL)" "status $(st k-$step) $(code k-$step) $(msg k-$step) state=$(pj k-$step '.body.state')"
done
req k-handoff $STAFF POST "/v1/dismissals/$DJ/handoff" "{\"expectedVersion\":$(ro "select version from student_dismissal where id='$DJ'"),\"visitId\":\"$VID\"}" p2131d-k-handoff-$T
log "Jordan handoff (pickup_staff)" "$([ "$(st k-handoff)" = 200 ] && echo PASS || echo FAIL)" "status $(st k-handoff) $(code k-handoff) $(msg k-handoff) state=$(pj k-handoff '.body.state')"
RC=$(pj k-handoff '.body.releaseCommitId')
req k-confirm $STAFF POST "/v1/dismissals/$DJ/confirm-physical-handoff" "{\"expectedVersion\":$(ro "select version from student_dismissal where id='$DJ'"),\"releaseCommitId\":\"$RC\"}" p2131d-k-confirm-$T
log "Jordan confirm-physical-handoff" "$([ "$(st k-confirm)" = 200 ] && echo PASS || echo FAIL)" "status $(st k-confirm) $(code k-confirm) $(msg k-confirm) state=$(pj k-confirm '.body.state')"

SV=$(ro "select version from dismissal_session where id='$SID'")
req k-close-early $ADM POST "/v1/sessions/$SID/close" "{\"expectedVersion\":$SV}" p2131d-k-close-early-$T
log "reconciliation: close (school_admin) while visit open" INFO "status $(st k-close-early) $(code k-close-early) $(msg k-close-early) details=$(det k-close-early)"
echo "visit state now: $(ro "select state||' v'||version from vehicle_visit where id='$VID'")"
VV=$(ro "select version from vehicle_visit where id='$VID'")
req k-exit $RCC POST "/v1/visits/$VID/exit" "{\"expectedVersion\":$VV,\"physicalExitConfirmed\":true}" p2131d-k-exit-$T
log "visit exit (rcc_operator, physicalExitConfirmed)" "$([ "$(st k-exit)" = 200 ] && echo PASS || echo FAIL)" "status $(st k-exit) $(code k-exit) $(msg k-exit) state=$(pj k-exit '.body.state // .body.visit.state')"
SV=$(ro "select version from dismissal_session where id='$SID'")
req k-close $ADM POST "/v1/sessions/$SID/close" "{\"expectedVersion\":$SV}" p2131d-k-close-$T
log "session close (school_admin)" "$([ "$(st k-close)" = 200 ] && echo PASS || echo FAIL)" "status $(st k-close) $(code k-close) $(msg k-close) details=$(det k-close)"

echo "--- final rows on COPY"
ro "select s.id, s.school_date, s.mode, s.status, s.version from dismissal_session s where s.id='$SID'"
ro "select st.display_name, d.state, coalesce(d.other_method,'-'), d.version, coalesce(d.visit_id::text,'-') from student_dismissal d join student st on st.id=d.student_id where d.session_id='$SID' order by 1"
ro "select id, state, version from vehicle_visit where id='$VID'"
ro "select id, school_date, status, version from dismissal_session where id='bbbb2222-2222-4222-8222-222222222201'"
ro "select id, state, version, visit_id from student_dismissal where id='bbbb2222-2222-4222-8222-222222222221'"
ro "select action, count(*) from audit_event group by action order by 1"
echo "=== end $(TZ=America/Chicago date '+%F %T %Z') ==="
