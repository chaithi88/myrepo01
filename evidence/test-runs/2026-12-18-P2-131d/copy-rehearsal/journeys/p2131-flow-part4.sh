#!/bin/bash
# P2-131d COPY rehearsal, part 4: reconciliation probes + close. COPY ONLY (API :14000, PG :55433).
set -uo pipefail
B=/workspace/rideguard-backups/2026-12-18-p2-131d
J=$B/rehearsal/journeys
export W=/workspace/rideguard-wt-devops-p2131d-serve API=http://127.0.0.1:14000 SEC=$B/secrets PROBES=$J/probes
SID=82a64d4d-e184-4783-86cb-ac677ae0399b
VID=7e213a14-a53e-4112-9b7a-f3bf15357b8e
BID=78249376-3b4e-4a96-8630-47faf1cfc348
RCC=33333333-3333-4333-8333-333333333301
ADM=33333333-3333-4333-8333-333333333304
RES=$J/results-p2131-part4.tsv; : > "$RES"
T=$(date +%s)
log() { printf '%s\t%s\t%s\t%s\n' "$(TZ=America/Chicago date '+%F %T %Z')" "$1" "$2" "$3" | tee -a "$RES"; }
req() { node "$J/scripts/rgreq.mjs" "$@" >/dev/null 2>&1; }
pj() { jq -r "$2" "$PROBES/$1.json" 2>/dev/null; }
ro() { PGOPTIONS='-c default_transaction_read_only=on' psql -h 127.0.0.1 -p 55433 -U rideguard -X -At -v ON_ERROR_STOP=1 -d rideguard_cloud -c "$1"; }
st() { pj "$1" '.status'; }
code() { pj "$1" '.body.error.code // .body.code // "-"'; }
msg() { pj "$1" '.body.error.message // .body.message // "-"'; }
det() { pj "$1" '(.body.error.details // .body.details // "-") | tostring' | cut -c1-500; }
sv() { ro "select version from dismissal_session where id='$SID'"; }
echo "=== part4 start $(TZ=America/Chicago date '+%F %T %Z') ==="
req n-close1 $ADM POST "/v1/sessions/$SID/close" "{\"expectedVersion\":$(sv),\"reconciliationReportId\":\"$(cat /proc/sys/kernel/random/uuid)\"}" p2131d-n-close1-$T
log "reconciliation: close with batch staging + visit open" INFO "status $(st n-close1) $(code n-close1) $(msg n-close1) details=$(det n-close1)"
req n-snap $RCC GET "/v1/sessions/$SID/snapshot"
log "RCC snapshot (reconciliation view)" "$([ "$(st n-snap)" = 200 ] && echo PASS || echo FAIL)" "status $(st n-snap) visits=$(pj n-snap '[.body.visits[]|.state]|tostring') batches=$(pj n-snap '[.body.batches[]|.state]|tostring')"
echo "visit $(ro "select state||' v'||version from vehicle_visit where id='$VID'") batch $(ro "select state||' v'||version from batch where id='$BID'")"
echo "--- rows"
ro "select id, school_date, status, version from dismissal_session order by school_date"
ro "select id, state, version, visit_id from student_dismissal where id='bbbb2222-2222-4222-8222-222222222221'"
echo "=== end $(TZ=America/Chicago date '+%F %T %Z') ==="
