#!/bin/bash
# P2-109 RideGuard demo cutover: e453dc0 (p2089 worktree) -> 66775d3 (p2109 worktree, + P2-109 evidence).
# Runs exactly ONE step per invocation, and only the step you name. There is NO default step.
#   LIVE:  ./cutover.sh a | b | b-verify | c | cv | d-plan | d | e | f | probe | l | n   (m = service rollback, m-db = print only)
#   COPY ONLY (refused on live; :55432/:4910 only, run by cv): k k-dv k-release k-handoff p v g h i j x
# Read CUTOVER.md first. Every step prints PASS or "STOP: ..." (non-zero exit). On STOP do not continue.
# Coordinator go is required before b..m. Item 13 apply and any DB restore require Chandra's approval
# and are NOT implemented here (m-db and n only print / dry-run).
set -uo pipefail
STEP=${1:-}
case "$STEP" in cv|k|k-dv|k-release|k-handoff|p|v|g|h|i|j|x|l|n|s2) ;; *)
  echo "usage: $0 <a|b|b-verify|c|cv|d-plan|d|e|f|probe|k|k-dv|k-release|k-handoff|p|v|g|h|i|j|x|l|m|m-db|n>   (no default; one step per run; see CUTOVER.md)"; exit 64;; esac
[ $# -eq 1 ] || { echo "STOP: exactly one argument (the step) is accepted"; exit 64; }

# ---------- fixed targets ----------
W=/workspace/rideguard-wt-devops-p2109e-serve    # P2-109e: f5a52e12 code (detached); used only to run the :4910 copy API
OLD=/workspace/rideguard-wt-devops-p2089         # current serving worktree (e453dc0)
EV=/workspace/rideguard-wt-devops-p2109e/evidence/test-runs/2026-10-30-p2-109e-code-restart/cv
SEC=/workspace/rideguard-rehearsal/p2109e-secrets # claimToken/opaqueToken plaintext, 0600, outside git
BK=/workspace/rideguard-backups/2026-10-30-p2-109e-restart
DEMO_DATADIR=/workspace/rideguard-wt-devops/infra/tcp-postgres/data/cluster
PG_PID_EXPECTED=38233
EDGE_DATA=/workspace/rideguard-wt-devops-p2038/services/edge/data
SCHOOL=22222222-2222-4222-8222-222222222201
# actors / fixtures (runbook §6, verified read-only on the live DB)
RCC=33333333-3333-4333-8333-333333333301   # Oak RCC Operator {rcc_operator,pickup_staff}
VERIFIER=33333333-3333-4333-8333-333333333305 # Oak Enhanced Verifier {enhanced_verifier}
AVERY=33333333-3333-4333-8333-333333333306 # guardian of Jordan
STAFF=33333333-3333-4333-8333-3333333333a6 # Oak Pickup Staff {pickup_staff}
JORDAN=44444444-4444-4444-8444-444444444404
SESSION=bbbb2222-2222-4222-8222-222222222201  # ENHANCED_SECURITY
VISIT=bbbb2222-2222-4222-8222-222222222211    # k's visit (guardian journey). The delegate journey must NOT use it.
RILEY=44444444-4444-4444-8444-444444444405    # only other Avery-linked, create_delegation, unrestricted Oak student (no visit today)
QUINN_VEHICLE=66666666-6666-4666-8666-666666666601  # Quinn Family vehicle (Oak)
JOURNEY_STEPS=" k k-dv k-release k-handoff p v g h i j x s2 "
LPORT=5432; LAPI=http://127.0.0.1:4000
# P2-109e: this copy of cutover.sh is for copy verification only. On live only `cv` (read-only pg_dump of live) is allowed.
if [ "${RG_CUTOVER_REHEARSAL:-}" != 1 ] && [ "$STEP" != cv ]; then echo "STOP: P2-109e cv harness: on live only step cv is allowed"; exit 65; fi
[ "${RG_CUTOVER_STANDIN:-}" = 1 ] && { echo "STOP: no stand-in mode in P2-109e"; exit 65; }
if [ "${RG_CUTOVER_STANDIN:-}" = 1 ]; then
  # STAND-IN for live (dry run): a separate throwaway "live" cluster on :55433 (scripts/standin-env.sh) + an API on :4911.
  . "$EV/scripts/standin-env.sh"; LPORT=$SPORT; LAPI=http://127.0.0.1:$SAPI_PORT; DEMO_DATADIR=$SD
  PG_PID_EXPECTED=$(head -1 "$SD/postmaster.pid" 2>/dev/null || echo none)
  BK=/workspace/rideguard-backups/2026-10-30-p2-109-standin
  case "$STEP" in b|b-verify|c|cv|probe|l|n|k|k-dv|k-release|k-handoff|p|v|g|h|i|j|x) ;; *) echo "STOP: stand-in mode allows b b-verify c cv probe l n (+ journey refusal tests)"; exit 65;; esac
fi
if [ "${RG_CUTOVER_REHEARSAL:-}" = 1 ]; then
  # COPY mode: journey steps against the throwaway cluster :55432 + API :4910 ONLY (enforced below), never :5432/:4000.
  case "$STEP" in k|k-dv|k-release|k-handoff|p|v|g|h|i|j|x|l|n|s2) ;; *) echo "STOP: copy mode allows only k k-dv k-release k-handoff p v g h i j x l n s2"; exit 65;; esac
  [ "${CPORT:-}" = 55432 ] || { echo "STOP: copy mode requires CPORT=55432 (got ${CPORT:-unset}); never :5432"; exit 65; }
  [ "${API:-}" = http://127.0.0.1:4910 ] || { echo "STOP: copy mode requires API=http://127.0.0.1:4910 (got ${API:-unset}); never :4000"; exit 65; }
  case "${CDB:-}" in p2109_*) ;; *) echo "STOP: copy mode requires CDB=p2109_* (got ${CDB:-unset})"; exit 65;; esac
  case "${EDB:-rideguard_edge}" in rideguard_edge|p2109_*) ;; *) echo "STOP: bad EDB"; exit 65;; esac
  T=${RG_REHEARSAL_TAG:-rehearsal}; case "$T" in rehearsal*) ;; *) echo "STOP: RG_REHEARSAL_TAG must start with rehearsal"; exit 65;; esac
  . "$EV/scripts/throwaway-env.sh"
  [ "$(PGPASSWORD=rideguard PGOPTIONS= psql -h 127.0.0.1 -p 55432 -U rideguard -X -At -d postgres -c 'show data_directory' 2>/dev/null)" = "$TD" ] || { echo "STOP: :55432 is not the throwaway cluster $TD"; exit 65; }
  p4910=$(ss -ltnpH "sport = :4910" | grep -o 'pid=[0-9]*' | head -1 | cut -d= -f2)
  [ -n "$p4910" ] || { echo "STOP: nothing listening on :4910"; exit 65; }
  tr '\0' '\n' < /proc/$p4910/environ | grep -qx "CLOUD_DATABASE_URL=postgresql://rideguard:rideguard@127.0.0.1:55432/$CDB" || { echo "STOP: :4910 is not serving :55432/$CDB"; exit 65; }
  RUN=$EV/$T-run; SEC=$SEC-$T
else
  case "$JOURNEY_STEPS" in *" $STEP "*) echo "STOP: step $STEP writes journey data and is REFUSED on live (:$LPORT/$LAPI). It runs only on the copy (:55432/:4910) via step cv."; exit 65;; esac
  API=$LAPI; CPORT=$LPORT; CDB=rideguard_cloud; RUN=$EV/cutover-run
  [ "${RG_CUTOVER_STANDIN:-}" = 1 ] && RUN=$EV/standin-run
fi
LOGS=$RUN/logs   # app logs for the new processes; step evidence in $RUN (commit with git add -f)
EPORT=$CPORT; EDB=${EDB:-rideguard_edge}
export W API SCHOOL SEC PROBES=$RUN/probes
mkdir -p "$RUN" "$LOGS" "$RUN/probes"
OUT=$RUN/step-$STEP.log
exec > >(tee -a "$OUT") 2>&1
echo "=== cutover step $STEP  $(date '+%F %T %Z')  W=$W @ $(git -C $W rev-parse --short HEAD)  API=$API db=:$CPORT/$CDB ==="
unset PGOPTIONS PGHOST PGHOSTADDR PGPORT PGSERVICE RG_PG_PORT RG_PG_HOST PGDATABASE
export PGPASSWORD=rideguard
stop() { echo "STOP: $*"; exit 1; }
pass() { echo "PASS: step $STEP — $*"; exit 0; }
# read-only psql (session forced read-only) and read-write psql (only steps b/c use rw, via pg_dump/migrate)
ro()  { PGOPTIONS='-c default_transaction_read_only=on' psql -h 127.0.0.1 -p "$CPORT" -U rideguard -X -At -v ON_ERROR_STOP=1 -d "$1" -c "$2"; }
req() { node "$EV/scripts/rgreq.mjs" "$@"; }
today() { TZ=America/Chicago date +%F; }
APP_PORTS='4000 4100 5173 3002 3003'
listener_pid() { ss -ltnpH "sport = :$1" | grep -o 'pid=[0-9]*' | head -1 | cut -d= -f2; }
counts() { # <db> <file> : read-only count(*) per public table
  local db=$1 f=$2 t; : > "$f"
  for t in $(ro "$db" "select tablename from pg_tables where schemaname='public' order by 1"); do
    echo "$t=$(ro "$db" "select count(*) from \"$t\"")" >> "$f"; done; }
guard_demo_pg() { # the server on :5432 must be the demo cluster (pid + data dir)
  local dd pidf; dd=$(ro rideguard_cloud "show data_directory") || stop "cannot reach :5432"
  [ "$dd" = "$DEMO_DATADIR" ] || stop ":5432 data_directory is $dd, expected $DEMO_DATADIR"
  pidf=$(head -1 "$DEMO_DATADIR/postmaster.pid"); [ "$pidf" = "$PG_PID_EXPECTED" ] || stop "postmaster pid $pidf != $PG_PID_EXPECTED"
  kill -0 "$PG_PID_EXPECTED" || stop "postgres $PG_PID_EXPECTED not alive"; }
health_all() { local bad=0
  for u in http://127.0.0.1:4000/health http://127.0.0.1:4100/health http://127.0.0.1:5173/ http://127.0.0.1:3002/ http://127.0.0.1:3003/ ${1:-}; do
    c=$(curl -s -o /dev/null -w '%{http_code}' --max-time 60 "$u"); echo "  $c $u"; [ "$c" = 200 ] || bad=1; done; return $bad; }
binds_ok() { # every listener on the app ports (+3004 when given) bound to 127.0.0.1 only
  local bad=0; for p in $APP_PORTS ${1:-}; do
    local l; l=$(ss -ltnH "sport = :$p" | awk '{print $4}'); echo "  :$p -> ${l:-NOT LISTENING}"
    [ -n "$l" ] || bad=1; echo "$l" | grep -qvE "^127\.0\.0\.1:$p$" && bad=1; done; return $bad; }
killset() { # <must-be-under-dir> <outfile> <ports...> : sets KILL=(listener + npm/sh/tsx/next ancestors + descendants)
  local under=$1 out=$2; shift 2; KILL=(); : > "$out"
  descend() { local p=$1; echo $p; for c in $(ps -o pid= --ppid $p); do descend $c; done; }
  for p in "$@"; do local pid root pp pc tree; pid=$(listener_pid $p); [ -n "$pid" ] || stop ":$p not listening"
    root=$pid; while :; do pp=$(ps -o ppid= -p $root | tr -d ' '); [ -n "$pp" ] && [ "$pp" -gt 1 ] || break
      pc=$(ps -o args= -p $pp); case "$pc" in npm\ *|sh\ -c\ *|*/node_modules/.bin/*) root=$pp;; *) break;; esac; done
    tree=$(descend $root | tr '\n' ' '); echo ":$p listener=$pid root=$root tree=$tree" | tee -a "$out"
    for t in $tree; do [ "$t" = "$PG_PID_EXPECTED" ] && stop "postgres in kill set"
      case "$(readlink /proc/$t/cwd)" in $under*) KILL+=($t);; *) stop "pid $t cwd $(readlink /proc/$t/cwd) not under $under";; esac; done; done
  ps -o pid,ppid,args -p "$(IFS=,; echo "${KILL[*]}")" | cut -c1-160 >> "$out"; }
party11() { ro "$CDB" "select id||'|'||coalesce(guardian_user_id::text,'-')||'|'||coalesce(delegation_id::text,'-')||'|'||recorded_at from visit_party where visit_id='$VISIT' and student_id='$JORDAN'"; }
pair_check() { # read-only; writes $RUN/p-pair.txt "visit|student|session|school_date" or STOPs with what is missing
  PGOPTIONS='-c default_transaction_read_only=on' psql -h 127.0.0.1 -p "$CPORT" -U rideguard -X -v ON_ERROR_STOP=1 -d "$CDB" -f "$EV/scripts/second-pair.sql" > "$RUN/p-second-pair.txt" || { echo "STOP: pair query failed"; return 1; }
  local row; row=$(PGOPTIONS='-c default_transaction_read_only=on' psql -h 127.0.0.1 -p "$CPORT" -U rideguard -X -At -F'|' -v ON_ERROR_STOP=1 -d "$CDB" -c "$(sed -n '/^select v.id as visit_id/,/^order by v.created_at;/p' "$EV/scripts/second-pair.sql" | sed 's/^select v.id as visit_id, vs.student_id, st.display_name, g.guardian_user_id, s.id as session_id, s.school_date, s.mode, v.state, v.version/select v.id, vs.student_id, s.id, s.school_date/')" | head -1)
  if [ -z "$row" ]; then
    echo "STOP: no second eligible visit/student for the delegate journey (k's visit …11 is excluded to avoid the Q3 overwrite)."
    echo "  Missing: a visit in the active session ($SESSION, ENHANCED_SECURITY) with a student who is linked to a guardian with"
    echo "  create_delegation, unrestricted, same school as the Oak Enhanced Verifier, and with no visit_party row yet."
    echo "  Found read-only on the live demo 2026-10-30 ~14:25 CDT (and on this DB :$CPORT/$CDB now, see query output below): the active session has exactly 1 visit (…11, Jordan, party = Avery)."
    echo "  Riley Quinn (…405, Avery, create_delegation, unrestricted) is eligible but has NO visit in the active session."
    echo "  Next: run step v (APPROVED by RG Coordinator 2:32 PM CT Oct 30): RG_P2109_VISIT_OPTION_APPROVED=1 ./cutover.sh v"
    cat "$RUN/p-second-pair.txt"; rm -f "$RUN/p-pair.txt"; return 1; fi
  echo "$row" > "$RUN/p-pair.txt"; echo "  pair: $row"; }
schema_fp() { # <db> <file> : read-only schema fingerprint (columns, constraints, indexes) of the public schema
  ro "$1" "select 'col '||table_name||'.'||column_name||' '||data_type||' null='||is_nullable from information_schema.columns where table_schema='public'
    union all select 'con '||conrelid::regclass||' '||conname||' '||contype::text||' valid='||convalidated from pg_constraint where connamespace='public'::regnamespace
    union all select 'idx '||tablename||' '||indexname from pg_indexes where schemaname='public' order by 1" > "$2"; }
stop_4910() { # stop ONLY the throwaway cloud-api on :4910 (its setsid process group), guarded by cwd + DB URL
  local pid pg; pid=$(listener_pid 4910); [ -z "$pid" ] && return 0
  case "$(readlink /proc/$pid/cwd)" in $W/services/cloud-api) ;; *) stop ":4910 pid $pid cwd is not $W/services/cloud-api";; esac
  tr '\0' '\n' < /proc/$pid/environ | grep -q '^CLOUD_DATABASE_URL=postgresql://rideguard:rideguard@127.0.0.1:55432/p2109_' || stop ":4910 pid $pid is not on the throwaway"
  pg=$(ps -o pgid= -p $pid | tr -d ' '); [ "$pg" -gt 1 ] && [ "$pg" != "$PG_PID_EXPECTED" ] || stop "bad pgid $pg"
  kill -TERM -- -$pg; for i in $(seq 1 20); do [ -z "$(listener_pid 4910)" ] && return 0; sleep 0.5; done; stop ":4910 did not stop"; }
o18() { ro "$1" "select (select count(*) from pg_constraint where conname='release_reservation_exactly_one_party' and convalidated)
  + (select count(*) from pg_indexes where indexname='release_reservation_one_commit_per_visit_student')
  + (select count(*) from information_schema.columns where table_schema='public' and table_name='release_reservation' and column_name in ('guardian_user_id','visit_party_id'))"; }

case "$STEP" in
# ------------------------------------------------------------------------------------------------
a) # PRE-FLIGHT (read-only)
  guard_demo_pg
  ss -ltnp | grep -E ':(5432|4000|4100|5173|3002|3003|3004|55432)\b' | tee "$RUN/a-listeners.txt"
  for p in $APP_PORTS; do pid=$(listener_pid $p); [ -n "$pid" ] || stop ":$p not listening"
    cwd=$(readlink /proc/$pid/cwd); echo "  :$p pid=$pid cwd=$cwd"
    case "$cwd" in $OLD*) ;; *) stop ":$p pid $pid cwd $cwd is not under $OLD (already cut over?)";; esac
    if tr '\0' '\n' < /proc/$pid/environ | grep -q '^NEXT_PUBLIC_RIDEGUARD_DEMO_HELPERS='; then stop ":$p has demo helpers env"; fi
  done | tee "$RUN/a-pids.txt"; [ ${PIPESTATUS[0]} = 0 ] || exit 1
  ss -ltn | grep -qE ':3004\b' && stop ":3004 already in use"
  binds_ok || stop "a listener is not 127.0.0.1-only"
  health_all || stop "health not 200 on all five"
  counts rideguard_cloud "$RUN/counts-pre-rideguard_cloud.txt"; counts rideguard_edge "$RUN/counts-pre-rideguard_edge.txt"
  nc=$(wc -l < "$RUN/counts-pre-rideguard_cloud.txt"); ne=$(wc -l < "$RUN/counts-pre-rideguard_edge.txt"); echo "  tables cloud=$nc edge=$ne"
  [ "$nc" = 49 ] && [ "$ne" = 47 ] || stop "table counts $nc/$ne, expected 49/47"
  for d in cloud edge; do diff "$EV/counts-demo-before-rideguard_$d.txt" "$RUN/counts-pre-rideguard_$d.txt" \
    && echo "  rideguard_$d rows identical to the prep baseline" || stop "rideguard_$d rows changed since prep (see diff); Coordinator must accept before continuing"; done
  [ "$(o18 rideguard_cloud)" = 0 ] || stop "0018 objects already present on rideguard_cloud"
  echo "  0018 absent on rideguard_cloud (expected)"
  pass "old apps from $OLD, 127.0.0.1-only, 5/5 health 200, 49/47 tables, rows = baseline, 0018 absent" ;;
# ------------------------------------------------------------------------------------------------
b) # BACKUP both DBs (pg_dump -Fc, PGDG 18.6 client) + SHA256SUMS + pg_restore --list
  guard_demo_pg
  pg_dump --version | grep -q ' 18\.' || stop "pg_dump is not 18.x"
  if [ -e "$BK" ] && [ -n "$(ls -A "$BK")" ]; then stop "$BK exists and is not empty (never overwrite a backup)"; fi
  mkdir -p "$BK" && chmod 700 "$BK"
  for db in rideguard_cloud rideguard_edge; do
    pg_dump -h 127.0.0.1 -p $LPORT -U rideguard -Fc -f "$BK/$db.dump" "$db" || stop "pg_dump $db failed"; done
  ( cd "$BK" && sha256sum rideguard_cloud.dump rideguard_edge.dump > SHA256SUMS && sha256sum -c SHA256SUMS ) || stop "sha256 check failed"
  for db in rideguard_cloud rideguard_edge; do
    pg_restore --list "$BK/$db.dump" > "$BK/$db.list" || stop "pg_restore --list $db failed"
    n=$(grep -c ' TABLE DATA public ' "$BK/$db.list"); echo "  $db: $(stat -c %s "$BK/$db.dump") bytes, TABLE DATA entries=$n"
    exp=$([ $db = rideguard_cloud ] && echo 49 || echo 47); [ "$n" = "$exp" ] || stop "$db TABLE DATA $n != $exp"; done
  counts rideguard_cloud "$RUN/b-counts-rideguard_cloud.txt"; counts rideguard_edge "$RUN/b-counts-rideguard_edge.txt"
  cp "$BK/SHA256SUMS" "$RUN/b-SHA256SUMS"; ls -l "$BK" | tee "$RUN/b-backup-ls.txt"
  pass "dumps + SHA256SUMS in $BK" ;;
b-verify) # OPTIONAL: restore both dumps into NEW DBs on the :55432 throwaway (never :5432), compare counts, stop it
  . "$EV/scripts/throwaway-env.sh"
  [ -s "$BK/SHA256SUMS" ] || stop "run step b first"; ( cd "$BK" && sha256sum -c SHA256SUMS ) || stop "sha mismatch"
  ss -ltn | grep -qE ':55432\b' && stop ":55432 busy"; [ -e "$TD/postmaster.pid" ] && stop "throwaway postmaster.pid present"
  "$TB/pg_ctl" -D "$TD" -l "$TLOG" -o "-p $TPORT -h 127.0.0.1 -k $TSOCK" -w start || stop "throwaway start failed"
  trap '"$TB/pg_ctl" -D "$TD" -m fast -w stop' EXIT
  [ "$(psql -h 127.0.0.1 -p 55432 -U rideguard -X -At -d postgres -c 'show data_directory')" = "$TD" ] || stop "55432 is not the throwaway"
  VTS=$(date +%Y%m%d%H%M%S); for db in cloud edge; do t=p2109_verify_${VTS}_$db
    psql -h 127.0.0.1 -p 55432 -U rideguard -X -At -d postgres -c "select 1 from pg_database where datname='$t'" | grep -q 1 && stop "$t already exists on throwaway"
    psql -h 127.0.0.1 -p 55432 -U rideguard -X -d postgres -c "create database $t" || stop "createdb $t"
    pg_restore -h 127.0.0.1 -p 55432 -U rideguard --no-owner -d $t "$BK/rideguard_$db.dump" || stop "pg_restore into $t failed"
    CPORT=55432 counts $t "$RUN/b-verify-counts-$t.txt"
    diff "$RUN/b-counts-rideguard_$db.txt" "$RUN/b-verify-counts-$t.txt" && echo "  $t == counts at backup time" || stop "$t counts differ"; done
  pass "both dumps restore cleanly into new DBs on the throwaway (left there for inspection; throwaway stopped)" ;;
# ------------------------------------------------------------------------------------------------
c) # MIGRATE 0018 on rideguard_cloud ONLY (migrate.mjs, explicit CLOUD_DATABASE_URL; never `npm run migrate`)
  guard_demo_pg; [ -s "$BK/SHA256SUMS" ] || stop "no backup in $BK (step b first)"
  [ "$(o18 rideguard_cloud)" = 0 ] || stop "0018 already present"
  counts rideguard_cloud "$RUN/c-counts-before-cloud.txt"; counts rideguard_edge "$RUN/c-counts-before-edge.txt"
  schema_fp rideguard_cloud "$RUN/c-schema-before-cloud.txt"; schema_fp rideguard_edge "$RUN/c-schema-before-edge.txt"
  ( unset EDGE_DATABASE_URL PGOPTIONS PGPORT RG_PG_PORT PGHOST RG_PG_HOST PGHOSTADDR PGSERVICE
    export CLOUD_DATABASE_URL=postgresql://rideguard:rideguard@127.0.0.1:$LPORT/rideguard_cloud
    cd "$W/infra/tcp-postgres" && node migrate.mjs ) | tee "$RUN/c-migrate.log"; rc=${PIPESTATUS[0]}
  [ "$rc" = 0 ] || stop "migrate.mjs exit $rc (0018 runs in one transaction: DB stays at 0017; old apps still serving; do NOT retry blindly)"
  grep -q "target: postgresql://rideguard:\*\*\*@127.0.0.1:$LPORT/rideguard_cloud" "$RUN/c-migrate.log" || stop "unexpected target line"
  [ "$(grep -c 'target:' "$RUN/c-migrate.log")" = 1 ] || stop "migrate targeted more than one DB"
  [ "$(o18 rideguard_cloud)" = 4 ] || stop "0018 objects not all present/validated on rideguard_cloud"
  [ "$(o18 rideguard_edge)" = 0 ] || stop "0018 objects appeared on rideguard_edge"
  counts rideguard_cloud "$RUN/c-counts-after-cloud.txt"; counts rideguard_edge "$RUN/c-counts-after-edge.txt"
  diff "$RUN/c-counts-before-cloud.txt" "$RUN/c-counts-after-cloud.txt" || stop "cloud row counts changed"
  diff "$RUN/c-counts-before-edge.txt" "$RUN/c-counts-after-edge.txt" || stop "edge row counts changed"
  schema_fp rideguard_cloud "$RUN/c-schema-after-cloud.txt"; schema_fp rideguard_edge "$RUN/c-schema-after-edge.txt"
  diff "$RUN/c-schema-before-cloud.txt" "$RUN/c-schema-after-cloud.txt" | grep '^[<>]' > "$RUN/c-schema-delta-cloud.txt"; cat "$RUN/c-schema-delta-cloud.txt"
  diff -q "$RUN/c-schema-before-edge.txt" "$RUN/c-schema-after-edge.txt" >/dev/null || stop "edge schema changed"
  ro rideguard_cloud "select count(*), count(delegation_id) from release_reservation" | tee -a "$RUN/c-0018-objects.txt"
  pass "0018 on rideguard_cloud only; 4/4 objects; 49/47 counts unchanged" ;;
# ------------------------------------------------------------------------------------------------
cv) # COPY VERIFICATION (right after c): read-only pg_dump of the post-0018 live cloud DB -> NEW db on the :55432 throwaway
    # -> 66775d3 cloud-api on :4910 against it -> full arrangement A there -> stop :4910 + the throwaway.
    # Results are labelled "verified on an identical post-migration copy, not live". Nothing here writes to :$LPORT.
  guard_demo_pg; [ "$(o18 rideguard_cloud)" = 4 ] || stop "0018 not on rideguard_cloud (unexpected)"
  . "$EV/scripts/throwaway-env.sh"
  [ -n "$(listener_pid 4910)" ] && stop ":4910 busy"; ss -ltn | grep -qE ':55432\b' && stop ":55432 already running (stop it deliberately first)"
  TS=$(date +%Y%m%d%H%M%S); CVDB=p2109_cv_${TS}_cloud; CVTAG=rehearsal-cv-$( [ "${RG_CUTOVER_STANDIN:-}" = 1 ] && echo standin || echo live )-$TS
  DUMP=$BK/rideguard_cloud-postrestart-$TS.dump; [ -d "$BK" ] || stop "no $BK (step b first)"
  counts rideguard_cloud "$RUN/cv-source-counts.txt"
  PGOPTIONS='-c default_transaction_read_only=on' pg_dump -h 127.0.0.1 -p $LPORT -U rideguard -Fc -f "$DUMP" rideguard_cloud || stop "pg_dump failed"
  ( cd "$BK" && sha256sum "$(basename "$DUMP")" > "$(basename "$DUMP").sha256" && sha256sum -c "$(basename "$DUMP").sha256" ) | tee "$RUN/cv-dump-sha.txt" || stop "sha"
  "$TB/pg_ctl" -D "$TD" -l "$TLOG" -o "-p $TPORT -h 127.0.0.1 -k $TSOCK" -w start >/dev/null || stop "throwaway start failed"
  trap 'stop_4910 2>/dev/null; "$TB/pg_ctl" -D "$TD" -m fast -w stop >/dev/null 2>&1' EXIT
  [ "$(PGOPTIONS= psql -h 127.0.0.1 -p 55432 -U rideguard -X -At -d postgres -c 'show data_directory')" = "$TD" ] || stop ":55432 is not the throwaway"
  PGOPTIONS= psql -h 127.0.0.1 -p 55432 -U rideguard -X -q -d postgres -c "create database $CVDB" || stop "createdb $CVDB"
  PGOPTIONS= pg_restore -h 127.0.0.1 -p 55432 -U rideguard --no-owner --exit-on-error -d $CVDB "$DUMP" || stop "pg_restore into $CVDB failed"
  CPORT=55432 counts $CVDB "$RUN/cv-copy-counts.txt"; diff "$RUN/cv-source-counts.txt" "$RUN/cv-copy-counts.txt" && echo "  copy $CVDB row counts identical to live" || stop "copy differs"
  [ "$(CPORT=55432 o18 $CVDB)" = 4 ] || stop "0018 not on copy"
  ( cd "$W/services/cloud-api" && export HOST=127.0.0.1 PORT=4910 CLOUD_DB_DRIVER=pg SIGNAL_ACTUATION_ENABLED=false \
      CLOUD_DATABASE_URL=postgresql://rideguard:rideguard@127.0.0.1:55432/$CVDB && unset EDGE_DATABASE_URL PGOPTIONS && \
      setsid nohup npm start > "$LOGS/cv-cloud-api-4910.log" 2>&1 & )
  for i in $(seq 1 60); do curl -sf -o /dev/null http://127.0.0.1:4910/health && break; sleep 1; done
  curl -s http://127.0.0.1:4910/health | grep -q '"pg"' || stop ":4910 not healthy"
  CVRUN=$EV/$CVTAG-run; mkdir -p "$CVRUN"
  CPORT=55432 counts $CVDB "$CVRUN/base-counts-cloud.txt"; CPORT=55432 counts rideguard_edge "$CVRUN/base-counts-edge.txt"
  echo "verified on an identical post-restart copy, not live — copy of :$LPORT/rideguard_cloud after the P2-109e restart ($DUMP), restored as :55432/$CVDB, API f5a52e12 ($(git -C $W rev-parse --short=8 HEAD)) on 127.0.0.1:4910, $(date '+%F %T %Z')" | tee "$CVRUN/LABEL.txt" > "$RUN/cv-LABEL.txt"
  : > "$RUN/cv-results.txt"; rc=0
  for st in k k-dv k-release k-handoff v g h i j l s2; do
    env RG_CUTOVER_STANDIN= RG_CUTOVER_REHEARSAL=1 RG_REHEARSAL_TAG=$CVTAG API=http://127.0.0.1:4910 CPORT=55432 CDB=$CVDB EDB=rideguard_edge \
      RG_P2109_VISIT_OPTION_APPROVED=1 BASE_C="$CVRUN/base-counts-cloud.txt" BASE_E="$CVRUN/base-counts-edge.txt" "$EV/cutover.sh" $st > "$RUN/cv-step-$st.out" 2>&1; r=$?
    line=$(grep -E '^(PASS|STOP)' "$RUN/cv-step-$st.out" | tail -1); echo "  [copy] $st: $line" | tee -a "$RUN/cv-results.txt"
    [ $r = 0 ] || { rc=1; break; }; done
  stop_4910; "$TB/pg_ctl" -D "$TD" -m fast -w stop >/dev/null; trap - EXIT
  ss -ltn | grep -qE ':(4910|55432)\b' && stop ":4910/:55432 still listening"
  echo "  :4910 and the :55432 throwaway stopped (copy DB $CVDB kept in the stopped cluster)"
  [ $rc = 0 ] || stop "copy verification failed (see $RUN/cv-step-*.out) — verified on an identical post-restart copy, not live"
  pass "arrangement A k k-dv k-release k-handoff v g h i j l + s2 all PASS — verified on an identical post-restart copy, not live" ;;
probe) # READ-ONLY post-cutover probe: app pages, GET /v1/me per demo persona, Jordan's dismissal, delegate-web
  guard_demo_pg; bad=0
  if [ "${RG_CUTOVER_STANDIN:-}" = 1 ]; then echo "  app pages: N/A in stand-in (apps run only on the demo ports)"; else
    for u in http://127.0.0.1:5173/ http://127.0.0.1:3002/ http://127.0.0.1:3003/ http://127.0.0.1:3004/; do
      c=$(curl -s -o "$RUN/probe-page-$(echo $u | cut -d: -f3 | tr -d /).html" -w '%{http_code}' --max-time 60 "$u"); echo "  $c $u"; [ "$c" = 200 ] || bad=1; done
  fi
  for a in $RCC 33333333-3333-4333-8333-333333333302 33333333-3333-4333-8333-333333333304 $VERIFIER $AVERY 33333333-3333-4333-8333-333333333307 $STAFF; do
    node "$EV/scripts/rgreq.mjs" probe-me-${a: -4} $a GET /v1/me - - 200 >/dev/null 2>&1 || bad=1
    jq -r '"  /v1/me \(.status) \(.body.userId // .body.user.id // "?") \(.body.displayName // .body.user.displayName // "") roles=\([.body.memberships[]?.roles[]?] // [] | join(","))"' "$RUN/probes/probe-me-${a: -4}.json"; done
  st=$(ro rideguard_cloud "select state||' v'||version||' visit='||visit_id from student_dismissal where id='bbbb2222-2222-4222-8222-222222222221'"); echo "  Jordan dismissal …221: $st"
  case "$st" in "ready_for_pickup v"*" visit=$VISIT") ;; *) bad=1;; esac
  [ $bad = 0 ] || stop "probe failed (see above)"
  pass "pages 200, /v1/me 200 for 7 personas, Jordan …221 ready_for_pickup on …11 (read-only)" ;;
d-plan) # READ-ONLY: show exactly which PIDs step d would stop (nothing is killed)
  guard_demo_pg; killset "$OLD" "$RUN/d-plan-pids.txt" $APP_PORTS
  echo "  would stop ${#KILL[@]} pids: ${KILL[*]}"; echo "  postgres $PG_PID_EXPECTED not in set"
  pass "kill plan recorded in $RUN/d-plan-pids.txt (no process touched)" ;;
d) # RESTART: stop ONLY the old app process trees (Postgres keeps running), start the five from $W
  guard_demo_pg
  [ "$(o18 rideguard_cloud)" = 4 ] || stop "step c not done (0018 absent)"
  killset "$OLD" "$RUN/d-old-pids.txt" $APP_PORTS
  kill -TERM "${KILL[@]}" 2>/dev/null; for i in $(seq 1 20); do alive=0; for t in "${KILL[@]}"; do kill -0 $t 2>/dev/null && alive=1; done; [ $alive = 0 ] && break; sleep 1; done
  for t in "${KILL[@]}"; do kill -0 $t 2>/dev/null && { echo "  SIGKILL $t"; kill -KILL $t; }; done; sleep 1
  for p in $APP_PORTS; do ss -ltn | grep -qE ":$p\b" && stop ":$p still listening after stop"; done
  guard_demo_pg; echo "  old apps stopped; postgres $PG_PID_EXPECTED still running"
  cd "$W"; export SIGNAL_ACTUATION_ENABLED=false
  unset NEXT_PUBLIC_RIDEGUARD_DEMO_HELPERS NEXT_PUBLIC_SYNTHETIC_BEARER RIDEGUARD_ALLOW_DEMO_SEED CLAIMS_RATE_LIMIT_DISABLED AUTH_MODE EDGE_DATABASE_URL
  ( export HOST=127.0.0.1 PORT=4000 CLOUD_DB_DRIVER=pg CLOUD_DATABASE_URL=postgresql://rideguard:rideguard@127.0.0.1:5432/rideguard_cloud
    setsid nohup npm start -w @rideguard/cloud-api > $LOGS/cloud-api.log 2>&1 & )
  for i in $(seq 1 60); do curl -sf -o /dev/null http://127.0.0.1:4000/health && break; sleep 1; done
  ( export EDGE_HOST=127.0.0.1 EDGE_PORT=4100 CLOUD_API_BASE_URL=http://127.0.0.1:4000 EDGE_SCHOOL_ID=$SCHOOL EDGE_DATA_DIR=$EDGE_DATA
    setsid nohup npm start -w @rideguard/edge > $LOGS/edge.log 2>&1 & )
  ( setsid nohup npm run dev -w @rideguard/rcc -- --host 127.0.0.1 --port 5173 --strictPort > $LOGS/rcc.log 2>&1 & )
  ( setsid nohup npm run dev -w @rideguard/teacher-web -- --hostname 127.0.0.1 --port 3002 > $LOGS/teacher.log 2>&1 & )
  ( export NEXT_PUBLIC_CLOUD_API_URL=http://127.0.0.1:4000 NEXT_PUBLIC_API_MODE=cloud
    setsid nohup npm run dev -w @rideguard/parent-web -- --hostname 127.0.0.1 > $LOGS/parent.log 2>&1 & )
  for i in $(seq 1 90); do n=0; for p in $APP_PORTS; do ss -ltn | grep -qE "127\.0\.0\.1:$p\b" && n=$((n+1)); done; [ $n = 5 ] && break; sleep 1; done
  [ $n = 5 ] || stop "only $n/5 new listeners after 90s (see $LOGS)"
  for p in $APP_PORTS; do pid=$(listener_pid $p); echo "  :$p pid=$pid cwd=$(readlink /proc/$pid/cwd)"; done | tee "$RUN/d-new-pids.txt"
  pass "new processes listening (run f next)" ;;
# ------------------------------------------------------------------------------------------------
e) # delegate-web on 127.0.0.1:3004 via the start script
  curl -sf -o /dev/null http://127.0.0.1:4000/health || stop "cloud-api not healthy"
  LOGS=$LOGS "$EV/scripts/start-delegate-web.sh" "$W" || stop "start-delegate-web.sh failed"
  for i in $(seq 1 90); do c=$(curl -s -o /dev/null -w '%{http_code}' --max-time 60 http://127.0.0.1:3004/); [ "$c" = 200 ] && break; sleep 1; done
  echo "  GET :3004/ -> $c"; [ "$c" = 200 ] || stop "delegate-web / not 200"
  pid=$(listener_pid 3004); tr '\0' '\n' < /proc/$pid/environ | grep -E '^(SIGNAL_ACTUATION_ENABLED|NEXT_PUBLIC_API_MODE|NEXT_PUBLIC_CLOUD_API_URL|NEXT_PUBLIC_RIDEGUARD_DEMO_HELPERS|NEXT_PUBLIC_SYNTHETIC_BEARER)=' | tee "$RUN/e-delegate-env.txt"
  grep -q '^SIGNAL_ACTUATION_ENABLED=false$' "$RUN/e-delegate-env.txt" || stop "actuation env not false"
  grep -qE 'DEMO_HELPERS|SYNTHETIC_BEARER' "$RUN/e-delegate-env.txt" && stop "demo helper env present"
  pass "delegate-web 127.0.0.1:3004" ;;
# ------------------------------------------------------------------------------------------------
f) # HEALTH + BIND + ENV checks on all six
  guard_demo_pg
  binds_ok 3004 || stop "not 127.0.0.1-only on all six ports"
  health_all http://127.0.0.1:3004/ || stop "health/200 failed"
  curl -s http://127.0.0.1:4000/health | tee "$RUN/f-cloud-health.json"; echo; grep -q '"persistence":"pg"' "$RUN/f-cloud-health.json" || stop "cloud-api not on pg"
  curl -s http://127.0.0.1:4100/health | tee "$RUN/f-edge-health.json"; echo
  for p in $APP_PORTS 3004; do pid=$(listener_pid $p); cwd=$(readlink /proc/$pid/cwd)
    env=$(tr '\0' '\n' < /proc/$pid/environ); act=$(echo "$env" | grep '^SIGNAL_ACTUATION_ENABLED=' || echo 'SIGNAL_ACTUATION_ENABLED=<unset>')
    echo "  :$p pid=$pid cwd=$cwd $act $(echo "$env" | grep -E '^(EDGE_DATA_DIR|CLOUD_DATABASE_URL)=' | sed 's#rideguard:rideguard@#rideguard:***@#' | tr '\n' ' ')"
    case "$cwd" in $W*) ;; *) stop ":$p cwd $cwd not under $W";; esac
    [ "$act" = SIGNAL_ACTUATION_ENABLED=false ] || stop ":$p $act"
    if echo "$env" | grep -qE '^NEXT_PUBLIC_(RIDEGUARD_DEMO_HELPERS|SYNTHETIC_BEARER)='; then stop ":$p demo helper env present"; fi
    if [ $p = 4100 ]; then echo "$env" | grep -q "^EDGE_DATA_DIR=$EDGE_DATA$" || stop "edge data dir wrong"; fi
    true
  done | tee "$RUN/f-serving.txt"; [ ${PIPESTATUS[0]} = 0 ] || exit 1
  ss -ltnp | grep -E ':(5432|4000|4100|5173|3002|3003|3004)\b' >> "$RUN/f-serving.txt"
  req f-me-rcc $RCC GET /v1/me || stop "/v1/me"
  req f-today-avery $AVERY GET "/v1/parent/today?schoolDate=$(today)" || stop "parent today"
  req f-snapshot-rcc $RCC GET /v1/sessions/$SESSION/snapshot || stop "snapshot"
  counts rideguard_cloud "$RUN/f-counts-cloud.txt"; counts rideguard_edge "$RUN/f-counts-edge.txt"
  diff "$RUN/c-counts-after-cloud.txt" "$RUN/f-counts-cloud.txt"; diff "$RUN/c-counts-after-edge.txt" "$RUN/f-counts-edge.txt"
  echo "  (row deltas above, if any, come from app startup or the read probes; see CUTOVER.md §f)"
  pass "six listeners 127.0.0.1-only, health 200, actuation false, cwd under $W" ;;
# ------------------------------------------------------------------------------------------------
k) # GUARDIAN JOURNEY SMOKE + ARRIVAL on the Enhanced visit …11 / Jordan — runs FIRST (before p, g..j)
  ro "$CDB" "select coalesce(guardian_user_id::text,'-')||'|'||coalesce(delegation_id::text,'-') from visit_party where visit_id='$VISIT' and student_id='$JORDAN'" | tee "$RUN/k-party-before.txt"
  req k-today-avery $AVERY GET "/v1/parent/today?schoolDate=$(today)" || stop "parent today"
  FD=$(TZ=America/Chicago date -d "$( [ $(TZ=America/Chicago date +%u) -ge 5 ] && echo 'next monday' || echo tomorrow )" +%F)
  K1=p2109e-k-plan-$(date +%s); K2=p2109e-k-cancel-$(date +%s)
  req k-change-request-bus $AVERY POST "/v1/pickup-plans/$JORDAN/change-requests" "{\"schoolDate\":\"$FD\",\"toMethod\":\"bus\",\"reason\":\"P2-109 cutover smoke (cancel probe)\"}" "$K1" 201 || stop "change request"
  CR=$(jq -r '.body.changeRequest.changeRequestId' "$RUN/probes/k-change-request-bus.json"); [ -n "$CR" ] && [ "$CR" != null ] || stop "no change request id"
  jq -r '.body.changeRequest | "  disposition=\(.disposition) version=\(.version) planDate=\(.planDate)"' "$RUN/probes/k-change-request-bus.json"
  req k-cancel $AVERY POST "/v1/pickup-plan-change-requests/$CR/cancel" '{"expectedVersion":1,"reason":"P2-109 cutover smoke: cancel probe"}' "$K2" 200 || stop "cancel (pending bus request $CR must be cancelled by hand)"
  req k-cancel-replay $AVERY POST "/v1/pickup-plan-change-requests/$CR/cancel" '{"expectedVersion":1,"reason":"P2-109 cutover smoke: cancel probe"}' "$K2" 200 || stop "cancel replay"
  req k-guardians-staff $STAFF GET "/v1/visits/$VISIT/students/$JORDAN/guardians" || stop "guardians list"
  grep -q "^$AVERY|-$" "$RUN/k-party-before.txt" || stop "visit …11/Jordan party is not Avery (was a delegate validated on …11?)"
  req k-arrival-staff $STAFF POST "/v1/visits/$VISIT/guardian-arrival" "{\"studentId\":\"$JORDAN\",\"guardianUserId\":\"$AVERY\"}" - 200 || stop "arrival"
  jq -e '.body.created == false' "$RUN/probes/k-arrival-staff.json" >/dev/null || stop "arrival created a second row"
  party11 > "$RUN/k-party-11-after.txt"; cat "$RUN/k-party-11-after.txt"
  pass "guardian today, bus change-request $CR created+cancelled (+replay), arrival 200 created:false; …11 party snapshot saved" ;;
k-dv) # GUARDIAN-PATH fresh driver verification on …11 (API only: the Teacher EnhancedVerifierPanel enables its button only
      # after a valid QR validate). Needed: the seeded verification eeee…01 (2026-09-25) predates Avery's party (2026-10-16)
      # -> without it the handoff is 403 DRIVER_VERIFICATION_REQUIRED (rehearsal3 arrD).
  [ -s "$RUN/k-party-11-after.txt" ] || stop "run k first"
  party11 | diff "$RUN/k-party-11-after.txt" - >/dev/null || stop "…11 party changed since k"
  req k-dv-guardian $VERIFIER POST "/v1/visits/$VISIT/driver-verifications" '{"driverPersonId":"guardian-avery-synthetic","approvedMethod":"staff_visual_id_check","authorizationRevision":1,"evidenceReference":"p2109e-guardian-path"}' p2109e-kdv-$(date +%s) 201 || stop "guardian driver verification"
  ro "$CDB" "select dv.id, dv.recorded_at >= vp.recorded_at from driver_verification dv join visit_party vp on vp.visit_id=dv.visit_id and vp.student_id='$JORDAN' where dv.visit_id='$VISIT' order by dv.recorded_at desc limit 1" | tee "$RUN/k-dv-check.txt"
  grep -q '|t$' "$RUN/k-dv-check.txt" || stop "newest verification not at/after Avery's party"
  pass "guardian-path driver verification on …11 recorded after Avery's party" ;;
k-release) # GUARDIAN reserve + commit on …11/Jordan, back to back (reservation TTL is short). Teacher GuardianPickupPanel = same calls.
  [ -s "$RUN/probes/k-dv-guardian.json" ] || stop "run k-dv first"
  [ "$(ro "$CDB" "select count(*) from release_reservation where visit_id='$VISIT' and student_id='$JORDAN'")" = 0 ] || stop "…11/Jordan already has a release_reservation"
  req k-reserve $STAFF POST "/v1/visits/$VISIT/students/$JORDAN/reserve-release" "{\"sessionId\":\"$SESSION\",\"edgeEpoch\":1}" p2109e-kres-$(date +%s) 200 || stop "guardian reserve"
  jq -e '.body.partyType=="guardian"' "$RUN/probes/k-reserve.json" >/dev/null || stop "reserve partyType is not guardian"
  RES=$(jq -r .body.reservationId "$RUN/probes/k-reserve.json")
  req k-commit $STAFF POST "/v1/release-reservations/$RES/commit-consumption" '{}' p2109e-kcom-$(date +%s) 200 || stop "guardian commit (reservation $RES left uncommitted; it expires by itself)"
  party11 | diff "$RUN/k-party-11-after.txt" - >/dev/null || stop "…11 party changed"
  pass "guardian reservation $RES reserved + committed; …11 party unchanged" ;;
k-handoff) # GUARDIAN Enhanced handoff (electronic release authorization) for Jordan on …11 — the headline journey
  [ -s "$RUN/probes/k-commit.json" ] || stop "run k-release first"
  IFS='|' read -r DISID DISV DISS <<< "$(ro "$CDB" "select id||'|'||version||'|'||state from student_dismissal where session_id='$SESSION' and student_id='$JORDAN'")"
  echo "  dismissal $DISID v$DISV $DISS"; [ "$DISS" = ready_for_pickup ] || stop "Jordan's dismissal is $DISS, not ready_for_pickup"
  req k-handoff $STAFF POST "/v1/dismissals/$DISID/handoff" "{\"expectedVersion\":$DISV,\"visitId\":\"$VISIT\"}" p2109e-khand-$(date +%s) 200 || stop "guardian handoff"
  jq -e '.body.state=="release_authorized"' "$RUN/probes/k-handoff.json" >/dev/null || stop "handoff did not reach release_authorized"
  party11 | diff "$RUN/k-party-11-after.txt" - >/dev/null || stop "…11 party changed"
  pass "Jordan release_authorized on …11 (guardian Avery); …11 party unchanged" ;;
# ------------------------------------------------------------------------------------------------
p) # READ-ONLY: find the delegate journey's (visit, student) — must NOT be k's visit …11
  pair_check || exit 1
  pass "delegate pair: $(cat "$RUN/p-pair.txt")" ;;
v) # SECOND VISIT for Riley via the normal RCC route POST /v1/visits (rcc_operator 3301; no seed, no direct DB write).
   # APPROVED: RG Coordinator, 2:32 PM CT 2026-10-30, under Chandra's mandate to verify the principal journeys.
   # Run as: RG_P2109_VISIT_OPTION_APPROVED=1 ./cutover.sh v   (the flag records that approval; v refuses without it)
  [ "${RG_P2109_VISIT_OPTION_APPROVED:-}" = 1 ] || stop "step v needs RG_P2109_VISIT_OPTION_APPROVED=1 (approved by RG Coordinator 2:32 PM CT Oct 30 under Chandra's mandate)"
  [ -s "$RUN/probes/k-handoff.json" ] || stop "run the guardian journey (k, k-dv, k-release, k-handoff) first"
  [ -s "$RUN/p-pair.txt" ] && stop "a pair already exists ($(cat "$RUN/p-pair.txt")); no visit needed"
  # Riley Quinn: Avery-linked, create_delegation, no restriction, Oak, no dismissal in the active session (read-only check below)
  [ "$(ro "$CDB" "select count(*) from student_dismissal where session_id='$SESSION' and student_id='$RILEY'")" = 0 ] || stop "Riley already has a dismissal in $SESSION"
  req v-create-visit $RCC POST /v1/visits "{\"sessionId\":\"$SESSION\",\"laneId\":\"L1\",\"vehicleId\":\"$QUINN_VEHICLE\",\"studentIds\":[\"$RILEY\"],\"queueImmediately\":true}" p2109e-v-visit-$(date +%s) 201 || stop "create visit"
  jq -r '.body | "  visitId=\(.visitId // .id) state=\(.state) version=\(.version)"' "$RUN/probes/v-create-visit.json"
  pair_check || exit 1
  pass "visit created through POST /v1/visits; pair $(cat "$RUN/p-pair.txt")" ;;
g) # FRESH DELEGATION as Avery for the PAIR's student (POST /v1/delegations; claimToken returned ONCE -> $SEC/claimToken)
  pair_check || exit 1; IFS='|' read -r DVISIT DSTUDENT DSESSION DDATE < "$RUN/p-pair.txt"
  [ -e "$SEC/claimToken" ] && stop "$SEC/claimToken exists from an earlier run: move it aside deliberately first"
  WS=$(date -u -d '-5 min' +%FT%T.000Z); WE=$(date -u -d '+6 hours' +%FT%T.000Z); KG=p2109e-g-deleg-$(date +%s)
  echo "$KG" > "$RUN/g-idempotency-key.txt"
  # schoolDate = the active session's date ($DDATE = 2026-09-25): approved by RG Coordinator 2:32 PM CT Oct 30 (matches the session)
  req g-create-delegation $AVERY POST /v1/delegations "{\"studentId\":\"$DSTUDENT\",\"schoolDate\":\"$DDATE\",\"windowStart\":\"$WS\",\"windowEnd\":\"$WE\",\"delegateName\":\"Pat Synthetic\",\"delegateContact\":\"pat.synthetic@example.invalid\",\"consentAcknowledged\":true}" "$KG" 201 || stop "create delegation"
  jq -e --arg s "$DSTUDENT" '.body.state=="active" and .body.authorizationRevision==1 and .body.studentId==$s and (.body.claimToken|startswith("<redacted"))' "$RUN/probes/g-create-delegation.json" >/dev/null || stop "unexpected delegation body"
  [ -s "$SEC/claimToken" ] || stop "claimToken not captured (do NOT replay the same key: replays omit it)"
  jq -r .body.delegationId "$RUN/probes/g-create-delegation.json" > "$RUN/g-delegation-id.txt"
  echo "  delegate link (secret, do not paste into evidence): http://127.0.0.1:3004/d/\$(cat $SEC/claimToken)"
  pass "delegation $(cat "$RUN/g-delegation-id.txt") for student $DSTUDENT active rev 1" ;;
h) # DELEGATE PASS (API path; or open the link in delegate-web, which does approve + mint + auto-renew)
  [ -s "$RUN/p-pair.txt" ] || stop "no pinned pair (run p, then g)"; IFS='|' read -r DVISIT DSTUDENT DSESSION DDATE < "$RUN/p-pair.txt"
  [ -s "$SEC/claimToken" ] || stop "no claimToken (step g)"
  req h-claim-get public GET '/v1/claims/{claimToken}' || stop "claim get"
  req h-approve-access public POST '/v1/claims/{claimToken}/approve-access' || stop "approve-access"
  req h-present public POST '/v1/claims/{claimToken}/presentations' '{}' || stop "presentation"
  jq -e '.body.presentation.opaqueToken|startswith("<redacted")' "$RUN/probes/h-present.json" >/dev/null || stop "no opaqueToken in snapshot"
  jq -r '.body | "  outcome=\(.outcome) expiresAt=\(.presentation.expiresAt) keyVersion=\(.presentation.keyVersion)"' "$RUN/probes/h-present.json"
  pass "access approved, pass minted (TTL 60 s: generate the presentation right before typing the token; step i re-mints)" ;;
i) # QR VALIDATE as Oak Enhanced Verifier on the PAIR's visit (never …11)
  [ -s "$RUN/p-pair.txt" ] || stop "no pinned pair (run p, then g)"; IFS='|' read -r DVISIT DSTUDENT DSESSION DDATE < "$RUN/p-pair.txt"
  [ "$(ro "$CDB" "select count(*) from visit_party where visit_id='$DVISIT' and student_id='$DSTUDENT'")" = 0 ] || stop "pair already has a visit_party row (no longer eligible)"
  [ "$DVISIT" != "$VISIT" ] || stop "refusing to validate on k's visit …11 (Q3 overwrite)"
  [ -s "$RUN/k-party-11-after.txt" ] || stop "run k first (…11 party snapshot missing)"
  [ -s "$SEC/claimToken" ] || stop "no claimToken"
  req i-present-fresh public POST '/v1/claims/{claimToken}/presentations' '{}' || stop "re-mint"
  req i-validate $VERIFIER POST /v1/qr-presentations/validate "{\"opaqueToken\":\"{opaqueToken}\",\"visitId\":\"$DVISIT\"}" p2109e-i-validate-$(date +%s) 200 || stop "validate"
  DID=$(cat "$RUN/g-delegation-id.txt")
  jq -e --arg d "$DID" --arg s "$DSTUDENT" '.body.valid==true and .body.consumed==false and .body.delegationId==$d and .body.studentId==$s and .body.authorizationRevision==1' "$RUN/probes/i-validate.json" >/dev/null || stop "validate body not valid/rev1/this delegation+student"
  ro "$CDB" "select coalesce(guardian_user_id::text,'-')||'|'||coalesce(delegation_id::text,'-') from visit_party where visit_id='$DVISIT' and student_id='$DSTUDENT'" | tee "$RUN/i-party-after.txt"
  grep -q "^-|$DID$" "$RUN/i-party-after.txt" || stop "pair visit_party is not the delegate"
  party11 | diff "$RUN/k-party-11-after.txt" - && echo "  …11/Jordan party unchanged (still Avery, same recorded_at)" || stop "…11 party changed"
  pass "valid:true rev 1 on $DVISIT; delegate recorded there; …11 untouched" ;;
j) # FRESH DRIVER VERIFICATION on the PAIR's visit (exact Teacher EnhancedVerifierPanel values; NF-14 / decision 12)
  [ -s "$RUN/p-pair.txt" ] || stop "no pinned pair (run p, then g)"; IFS='|' read -r DVISIT DSTUDENT DSESSION DDATE < "$RUN/p-pair.txt"
  jq -e '.body.valid==true' "$RUN/probes/i-validate.json" >/dev/null 2>&1 || stop "step i not passed"
  REV=$(jq -r '.body.authorizationRevision // 1' "$RUN/probes/i-validate.json")
  # driverPersonId 'delegate-pat-synthetic' is the Teacher UI constant (open NF-14 / decision 12) — do not change it
  req j-driver-verification $VERIFIER POST "/v1/visits/$DVISIT/driver-verifications" "{\"driverPersonId\":\"delegate-pat-synthetic\",\"approvedMethod\":\"staff_visual_id_check\",\"authorizationRevision\":$REV,\"evidenceReference\":\"synth-enhanced-verifier-panel\"}" p2109e-j-dv-$(date +%s) 201 || stop "driver verification"
  ro "$CDB" "select dv.id, dv.recorded_at >= vp.recorded_at as after_party from driver_verification dv join visit_party vp on vp.visit_id=dv.visit_id and vp.student_id='$DSTUDENT' where dv.visit_id='$DVISIT' order by dv.recorded_at desc limit 1" | tee "$RUN/j-dv-check.txt"
  grep -q '|t$' "$RUN/j-dv-check.txt" || stop "newest verification not at/after the delegate party"
  party11 | diff "$RUN/k-party-11-after.txt" - >/dev/null || stop "…11 party changed"
  pass "driver_verification on $DVISIT at/after delegate party, rev $REV; …11 untouched. Delegate journey ENDS here (no reserve/commit/handoff: see x)" ;;
x) # REHEARSAL ONLY (never live): delegate reserve/commit/handoff probe on the pair. Live delegate journey ends at j
   # because the handoff is 403 AUTHORIZATION_INVALID (no authorized_driver for Riley; seed-only) and committing would strand a consumed grant.
   # Original header: Enhanced handoff probe on the pair (reserve -> commit -> dismissal handoff). Not part of the demo.
  [ "${RG_CUTOVER_REHEARSAL:-}" = 1 ] || stop "x is rehearsal-only (runbook §7b: no reserve/commit/handoff in the demo)"
  IFS='|' read -r DVISIT DSTUDENT DSESSION DDATE < "$RUN/p-pair.txt"; DID=$(cat "$RUN/g-delegation-id.txt")
  req x-reserve $STAFF POST "/v1/delegations/$DID/reserve-release" "{\"studentId\":\"$DSTUDENT\",\"sessionId\":\"$DSESSION\",\"authorizationRevision\":1,\"edgeEpoch\":${EDGE_EPOCH:-1},\"visitId\":\"$DVISIT\"}" p2109e-x-res-$(date +%s) || stop "reserve"
  RES=$(jq -r .body.reservationId "$RUN/probes/x-reserve.json")
  req x-commit $STAFF POST "/v1/delegations/$DID/commit-consumption" "{\"reservationId\":\"$RES\"}" p2109e-x-commit-$(date +%s) || stop "commit"
  DIS=$(ro "$CDB" "select id||'|'||version||'|'||state from student_dismissal where session_id='$DSESSION' and student_id='$DSTUDENT'"); echo "  dismissal $DIS"
  IFS='|' read -r DISID DISV DISS <<< "$DIS"
  req x-handoff $STAFF POST "/v1/dismissals/$DISID/handoff" "{\"expectedVersion\":$DISV,\"visitId\":\"$DVISIT\"}" p2109e-x-handoff-$(date +%s) "${X_EXPECT:-403}" || stop "handoff (see probe)"
  [ "${X_EXPECT:-403}" = 403 ] && { jq -e '.body.code=="AUTHORIZATION_INVALID"' "$RUN/probes/x-handoff.json" >/dev/null || stop "403 but not AUTHORIZATION_INVALID"; echo "  known gap: no active authorized_driver for $DSTUDENT (only db/seed.ts writes authorized_driver; no API)"; }
  pass "handoff probe: reserve 200, commit 200 (delegation consumed), handoff ${X_EXPECT:-403} as expected" ;;
# ------------------------------------------------------------------------------------------------
s2) # P2-109e COPY ONLY: second SAME-DATE (2026-09-25) session after Jordan's handoff on …11 (NF-18 / P2-115b).
    # Normal API calls only. Expect: Jordan's S2 dismissal shows ready_for_pickup; enhanced commit -> 409 ALREADY_CONSUMED;
    # handoff -> 409 ALREADY_CONSUMED (checked in a STANDARD S3 session, because in Enhanced mode the handoff needs a commit
    # in that same session first, so it stops earlier at 403 AUTHORIZATION_INVALID: dismissalService.ts:586-626).
  [ "${RG_CUTOVER_REHEARSAL:-}" = 1 ] || stop "s2 is copy-only"
  [ "$(ro "$CDB" "select state from student_dismissal where session_id='$SESSION' and student_id='$JORDAN'")" = release_authorized ] || stop "run k-handoff first (Jordan not release_authorized in $SESSION)"
  SD=$(ro "$CDB" "select school_date from dismissal_session where id='$SESSION'"); echo "  school date $SD"
  newsess() { # <label> <mode> -> echoes session id (created + started)
    req s2-$1-create $RCC POST /v1/sessions "{\"schoolId\":\"$SCHOOL\",\"schoolDate\":\"$SD\",\"mode\":\"$2\",\"policyRevision\":1}" p2109e-s2-$1-c-$(date +%s%N) 201 >&2 || stop "create $1 session"
    local id v; id=$(jq -r '.body.sessionId // .body.id' "$RUN/probes/s2-$1-create.json"); v=$(jq -r '.body.version' "$RUN/probes/s2-$1-create.json")
    req s2-$1-start $RCC POST "/v1/sessions/$id/start" "{\"expectedVersion\":$v}" p2109e-s2-$1-s-$(date +%s%N) 200 >&2 || stop "start $1 session"
    echo "$id"; }
  newvisit() { # <label> <session> -> visit id
    req s2-$1-visit $RCC POST /v1/visits "{\"sessionId\":\"$2\",\"laneId\":\"L1\",\"vehicleId\":\"$QUINN_VEHICLE\",\"studentIds\":[\"$JORDAN\"],\"queueImmediately\":true}" p2109e-s2-$1-v-$(date +%s%N) 201 >&2 || stop "visit $1"
    jq -r '.body.visitId // .body.id' "$RUN/probes/s2-$1-visit.json"; }
  CLASSROOM=33333333-3333-4333-8333-333333333302
  dis() { ro "$CDB" "select id||'|'||version||'|'||state from student_dismissal where session_id='$1' and student_id='$JORDAN'"; }
  toready() { # <label> <session> <visit>: normal staging API chain expected -> ready_for_pickup (RCC batch, classroom ack + ready)
    req s2-$1-batch $RCC POST /v1/batches "{\"sessionId\":\"$2\",\"laneId\":\"L1\",\"visitIds\":[\"$3\"]}" p2109e-s2-$1-b-$(date +%s%N) >/dev/null || stop "$1 batch"
    local b bv; b=$(jq -r '.body.batchId // .body.id' "$RUN/probes/s2-$1-batch.json"); bv=$(jq -r '.body.version // 1' "$RUN/probes/s2-$1-batch.json")
    req s2-$1-lock $RCC POST "/v1/batches/$b/lock" "{\"expectedVersion\":$bv,\"physicalOrderConfirmed\":true}" p2109e-s2-$1-l-$(date +%s%N) >/dev/null || stop "$1 lock"
    bv=$(jq -r '.body.version // .body.batch.version' "$RUN/probes/s2-$1-lock.json")
    req s2-$1-stage $RCC POST "/v1/batches/$b/stage" "{\"expectedVersion\":$bv,\"studentIds\":[\"$JORDAN\"]}" p2109e-s2-$1-s-$(date +%s%N) >/dev/null || stop "$1 stage"
    local d v st; IFS='|' read -r d v st <<< "$(dis $2)"
    req s2-$1-ack $CLASSROOM POST "/v1/dismissals/$d/acknowledge-staging" "{\"expectedVersion\":$v}" p2109e-s2-$1-a-$(date +%s%N) >/dev/null || {
      jq -e '.status==403 and .body.code=="CLASSROOM_DENIED"' "$RUN/probes/s2-$1-ack.json" >/dev/null || stop "$1 ack unexpected"
      echo "  $1: acknowledge-staging -> 403 CLASSROOM_DENIED (demo data has 0 staff_classroom_assignment rows; only db/seed.ts inserts them, no API) => ready_for_pickup NOT reachable via normal API"
      return 1; }
    IFS='|' read -r d v st <<< "$(dis $2)"
    req s2-$1-ready $CLASSROOM POST "/v1/dismissals/$d/ready" "{\"expectedVersion\":$v}" p2109e-s2-$1-r-$(date +%s%N) >/dev/null || stop "$1 ready"
    IFS='|' read -r d v st <<< "$(dis $2)"; [ "$st" = ready_for_pickup ] || stop "$1: dismissal $d is $st after the staging chain"; }
  S2=$(newsess enh ENHANCED_SECURITY); V2=$(newvisit enh $S2); echo "  S2=$S2 (ENHANCED_SECURITY, $SD) V2=$V2"
  ro "$CDB" "select count(*) from dismissal_session where school_date='$SD' and status='active'" | sed 's/^/  active sessions on that date: /'
  toready enh $S2 $V2 || true; IFS='|' read -r D2 D2V D2S <<< "$(dis $S2)"
  echo "  S2 dismissal $D2 v$D2V state=$D2S (read model; snapshot below)"; echo "$D2S" > "$RUN/s2-enh-dismissal-state.txt"
  req s2-enh-snapshot $RCC GET "/v1/sessions/$S2/snapshot" >/dev/null || stop "S2 snapshot"
  jq -r --arg j "$JORDAN" '[.. | objects | select(.studentId? == $j) | .state? // empty] | unique | "  S2 snapshot Jordan state(s): \(join(","))"' "$RUN/probes/s2-enh-snapshot.json"
  req s2-enh-arrival $STAFF POST "/v1/visits/$V2/guardian-arrival" "{\"studentId\":\"$JORDAN\",\"guardianUserId\":\"$AVERY\"}" - 200 || stop "S2 arrival"
  req s2-enh-dv $VERIFIER POST "/v1/visits/$V2/driver-verifications" '{"driverPersonId":"guardian-avery-synthetic","approvedMethod":"staff_visual_id_check","authorizationRevision":1,"evidenceReference":"p2109e-s2"}' p2109e-s2-dv-$(date +%s%N) 201 || stop "S2 dv"
  req s2-enh-reserve $STAFF POST "/v1/visits/$V2/students/$JORDAN/reserve-release" "{\"sessionId\":\"$S2\",\"edgeEpoch\":1}" p2109e-s2-res-$(date +%s%N) || true
  RC=$(jq -r .status "$RUN/probes/s2-enh-reserve.json"); echo "  S2 reserve -> $RC $(jq -c '.body | {code,partyType}' "$RUN/probes/s2-enh-reserve.json")"
  if [ "$RC" = 200 ]; then RES2=$(jq -r .body.reservationId "$RUN/probes/s2-enh-reserve.json")
    req s2-enh-commit $STAFF POST "/v1/release-reservations/$RES2/commit-consumption" '{}' p2109e-s2-com-$(date +%s%N) 409 || stop "S2 commit not 409"
    jq -e '.body.code=="ALREADY_CONSUMED"' "$RUN/probes/s2-enh-commit.json" >/dev/null || stop "S2 commit 409 but not ALREADY_CONSUMED"
    echo "  S2 commit -> 409 ALREADY_CONSUMED: $(jq -r .body.message "$RUN/probes/s2-enh-commit.json")"
  else jq -e '.status==409 and .body.code=="ALREADY_CONSUMED"' "$RUN/probes/s2-enh-reserve.json" >/dev/null || stop "S2 reserve neither 200 nor 409 ALREADY_CONSUMED"; echo "  (refused already at reserve)"; fi
  req s2-enh-handoff $STAFF POST "/v1/dismissals/$D2/handoff" "{\"expectedVersion\":$D2V,\"visitId\":\"$V2\"}" p2109e-s2-hand-$(date +%s%N) || true
  echo "  S2 (Enhanced) handoff -> $(jq -r '.status' "$RUN/probes/s2-enh-handoff.json") $(jq -r '.body.code // .body.state' "$RUN/probes/s2-enh-handoff.json") (expected 403 AUTHORIZATION_INVALID: no commit in S2)"
  jq -e '.status==403 or (.status==409 and .body.code=="ALREADY_CONSUMED")' "$RUN/probes/s2-enh-handoff.json" >/dev/null || stop "S2 enhanced handoff unexpected"
  S3=$(newsess std STANDARD); V3=$(newvisit std $S3); echo "  S3=$S3 (STANDARD, $SD) V3=$V3"
  S3READY=0; toready std $S3 $V3 && S3READY=1; IFS='|' read -r D3 D3V D3S <<< "$(dis $S3)"
  echo "  S3 dismissal $D3 v$D3V state=$D3S"
  req s2-std-handoff $STAFF POST "/v1/dismissals/$D3/handoff" "{\"expectedVersion\":$D3V,\"visitId\":\"$V3\"}" p2109e-s3-hand-$(date +%s%N) || true
  H3="$(jq -r '.status' "$RUN/probes/s2-std-handoff.json") $(jq -r '.body.code // .body.state' "$RUN/probes/s2-std-handoff.json")"
  if [ $S3READY = 1 ]; then [ "$H3" = "409 ALREADY_CONSUMED" ] || stop "S3 handoff not 409 ALREADY_CONSUMED ($H3)"; HRES="S3 (Standard) handoff 409 ALREADY_CONSUMED"
  else [ "$H3" = "403 NOT_READY" ] || stop "S3 handoff unexpected ($H3)"; HRES="S3 (Standard) handoff sub-check SKIP (not feasible via normal API: dismissal stays '$D3S', CLASSROOM_DENIED on acknowledge-staging; actual $H3)"; fi
  echo "  $HRES"
  ro "$CDB" "select s.id||' '||s.mode||' '||d.state||' v'||d.version||' commit='||coalesce(d.release_commit_id::text,'-') from student_dismissal d join dismissal_session s on s.id=d.session_id where d.student_id='$JORDAN' and s.school_date='$SD' order by s.created_at" | tee "$RUN/s2-jordan-dismissals.txt"
  [ "$(ro "$CDB" "select count(*) from student_dismissal d join dismissal_session s on s.id=d.session_id where d.student_id='$JORDAN' and s.school_date='$SD' and d.state in ('release_authorized','handed_over')")" = 1 ] || stop "Jordan has more than one release on $SD"
  [ "$(ro "$CDB" "select count(*) from release_reservation r join dismissal_session s on s.id=r.session_id where r.student_id='$JORDAN' and s.school_date='$SD' and r.release_commit_id is not null")" = 1 ] || stop "Jordan has more than one committed reservation on $SD"
  pass "second same-date session: Jordan is '$D2S' in S2; S2 commit 409 ALREADY_CONSUMED; S2 (Enhanced) handoff 403 AUTHORIZATION_INVALID; $HRES; still exactly one release for Jordan on $SD" ;;
l) # COUNTS. LIVE: only 0018's schema delta, ZERO row deltas in both DBs (vs step c's pre-migration counts).
   # COPY (cv): exact arrangement-A allow-list (scripts/l-expected-deltas*.txt).
  if [ "${RG_CUTOVER_REHEARSAL:-}" != 1 ]; then
    guard_demo_pg; [ -s "$RUN/c-counts-before-cloud.txt" ] || stop "no step-c baseline"
    counts rideguard_cloud "$RUN/l-counts-cloud.txt"; counts rideguard_edge "$RUN/l-counts-edge.txt"
    diff "$RUN/c-counts-before-cloud.txt" "$RUN/l-counts-cloud.txt" && echo "  rideguard_cloud: 0 row deltas ($(wc -l < "$RUN/l-counts-cloud.txt") tables)" || stop "rideguard_cloud row deltas (above)"
    diff "$RUN/c-counts-before-edge.txt" "$RUN/l-counts-edge.txt" && echo "  rideguard_edge: 0 row deltas ($(wc -l < "$RUN/l-counts-edge.txt") tables)" || stop "rideguard_edge row deltas (above)"
    schema_fp rideguard_cloud "$RUN/l-schema-cloud.txt"; schema_fp rideguard_edge "$RUN/l-schema-edge.txt"
    diff "$RUN/c-schema-before-cloud.txt" "$RUN/l-schema-cloud.txt" | grep '^[<>]' > "$RUN/l-schema-delta-cloud.txt"
    echo "  rideguard_cloud schema delta vs pre-0018:"; sed 's/^/    /' "$RUN/l-schema-delta-cloud.txt"
    diff <(grep -v "^#" "$EV/scripts/l-expected-schema-0018.txt") "$RUN/l-schema-delta-cloud.txt" && echo "  = exactly 0018 (scripts/l-expected-schema-0018.txt)" || stop "cloud schema delta is not exactly 0018"
    diff -q "$RUN/c-schema-before-edge.txt" "$RUN/l-schema-edge.txt" >/dev/null && echo "  rideguard_edge schema unchanged" || stop "edge schema changed"
    pass "live: 0 row deltas cloud+edge; schema delta = 0018 only" ; fi
  BASE_C=${BASE_C:-$RUN/f-counts-cloud.txt}; BASE_E=${BASE_E:-$RUN/f-counts-edge.txt}
  EXP=$EV/scripts/l-expected-deltas.txt                                   # full: k k-dv k-release k-handoff v g h i j
  [ -e "$RUN/probes/v-create-visit.json" ] || EXP=$EV/scripts/l-expected-deltas-guardian-only.txt  # guardian journey only
  echo "  expected file: $(basename $EXP)"
  counts "$CDB" "$RUN/l-counts-after-cloud.txt"; counts "$EDB" "$RUN/l-counts-after-edge.txt"
  join -t= "$BASE_C" "$RUN/l-counts-after-cloud.txt" | awk -F= '$2!=$3{print $1" +"($3-$2)}' | sort > "$RUN/l-deltas-cloud.txt"
  join -t= "$BASE_E" "$RUN/l-counts-after-edge.txt" | awk -F= '$2!=$3{print $1" +"($3-$2)}' | sort > "$RUN/l-deltas-edge.txt"
  echo "--- cloud deltas (actual):"; sed 's/^/  /' "$RUN/l-deltas-cloud.txt"; echo "--- edge deltas (actual):"; sed 's/^/  /' "$RUN/l-deltas-edge.txt"
  [ -s "$RUN/l-deltas-edge.txt" ] && stop "rideguard_edge changed"
  diff <(grep -v '^#' "$EXP" | sed '/^$/d' | sort) "$RUN/l-deltas-cloud.txt" && echo "  matches $(basename $EXP)" || stop "cloud deltas differ from $(basename $EXP) (left: expected, right: actual)"
  pass "deltas exactly as expected" ;;
# ------------------------------------------------------------------------------------------------
m) # ROLLBACK (services only): stop the new trees, restart the five from $OLD (e453dc0). DB stays at 0018.
  guard_demo_pg; live=(); for p in $APP_PORTS 3004; do [ -n "$(listener_pid $p)" ] && live+=($p); done
  KILL=(); [ ${#live[@]} -gt 0 ] && killset "$W" "$RUN/m-new-pids.txt" "${live[@]}"
  echo "  stopping: ${KILL[*]:-none}" | tee "$RUN/m-killed.txt"; [ ${#KILL[@]} -gt 0 ] && kill -TERM "${KILL[@]}"; sleep 10
  for t in "${KILL[@]}"; do kill -0 $t 2>/dev/null && kill -KILL $t; done; sleep 1
  for p in $APP_PORTS 3004; do ss -ltn | grep -qE ":$p\b" && stop ":$p still listening"; done
  cd "$OLD"; LOGS=$RUN/rollback-logs; mkdir -p $LOGS; export SIGNAL_ACTUATION_ENABLED=false
  unset NEXT_PUBLIC_RIDEGUARD_DEMO_HELPERS NEXT_PUBLIC_SYNTHETIC_BEARER EDGE_DATABASE_URL
  ( export HOST=127.0.0.1 PORT=4000 CLOUD_DB_DRIVER=pg CLOUD_DATABASE_URL=postgresql://rideguard:rideguard@127.0.0.1:5432/rideguard_cloud
    setsid nohup npm start -w @rideguard/cloud-api > $LOGS/cloud-api.log 2>&1 & )
  for i in $(seq 1 60); do curl -sf -o /dev/null http://127.0.0.1:4000/health && break; sleep 1; done
  ( export EDGE_HOST=127.0.0.1 EDGE_PORT=4100 CLOUD_API_BASE_URL=http://127.0.0.1:4000 EDGE_SCHOOL_ID=$SCHOOL EDGE_DATA_DIR=$EDGE_DATA
    setsid nohup npm start -w @rideguard/edge > $LOGS/edge.log 2>&1 & )
  ( setsid nohup npm run dev -w @rideguard/rcc -- --host 127.0.0.1 --port 5173 --strictPort > $LOGS/rcc.log 2>&1 & )
  ( setsid nohup npm run dev -w @rideguard/teacher-web -- --hostname 127.0.0.1 --port 3002 > $LOGS/teacher.log 2>&1 & )
  ( export NEXT_PUBLIC_CLOUD_API_URL=http://127.0.0.1:4000 NEXT_PUBLIC_API_MODE=cloud
    setsid nohup npm run dev -w @rideguard/parent-web -- --hostname 127.0.0.1 > $LOGS/parent.log 2>&1 & )
  for i in $(seq 1 90); do n=0; for p in $APP_PORTS; do ss -ltn | grep -qE "127\.0\.0\.1:$p\b" && n=$((n+1)); done; [ $n = 5 ] && break; sleep 1; done
  [ $n = 5 ] || stop "rollback: only $n/5 listeners"
  binds_ok || stop "rollback bind"; health_all || stop "rollback health"
  pass "old e453dc0 apps serving again (0018 stays applied; e453dc0 tolerates it, P2-099). DB restore = m-db, Chandra only" ;;
m-db) # DB ROLLBACK — PRINT ONLY. Requires Chandra's approval. Restores into NEW DBs; never initdb/--clean/DROP the demo.
  cat <<TXT
# Only after Chandra approves a DB rollback. Restores the step-b dumps into NEW databases on :5432, then repoints cloud-api/edge.
cd $BK && sha256sum -c SHA256SUMS
psql -h 127.0.0.1 -p 5432 -U rideguard -d postgres -c 'create database rideguard_cloud_restore_p2109'
psql -h 127.0.0.1 -p 5432 -U rideguard -d postgres -c 'create database rideguard_edge_restore_p2109'
pg_restore -h 127.0.0.1 -p 5432 -U rideguard --no-owner -d rideguard_cloud_restore_p2109 $BK/rideguard_cloud.dump
pg_restore -h 127.0.0.1 -p 5432 -U rideguard --no-owner -d rideguard_edge_restore_p2109  $BK/rideguard_edge.dump
# verify: counts vs $RUN/counts-pre-*.txt (scripts/demo-counts-readonly.sh-style), 0018 absent on the restored cloud DB
# then restart the old apps (step m) with CLOUD_DATABASE_URL=...:5432/rideguard_cloud_restore_p2109
#   (edge reads its own EDGE_DATA_DIR file store; rideguard_edge is not on edge's runtime path at e453dc0 — confirm before repointing)
# The original rideguard_cloud / rideguard_edge stay untouched for forensics. No DROP, no initdb, no pg_restore --clean.
TXT
  exit 0 ;;
# ------------------------------------------------------------------------------------------------
n) # ITEM 13 token cleanup — DRY RUN ONLY. Apply requires Chandra approval of item 13 (OPEN_DECISIONS row 13).
  echo "  apply requires Chandra approval of item 13 — this step never passes --apply"
  ( cd "$W/services/cloud-api" && env -u EDGE_DATABASE_URL PGOPTIONS='-c default_transaction_read_only=on' CLOUD_DB_DRIVER=pg \
      CLOUD_DATABASE_URL=postgresql://rideguard:rideguard@127.0.0.1:$CPORT/$CDB npx tsx src/scripts/strip-invitation-accept-token.ts ) | tee "$RUN/n-item13-dryrun.json"
  rc=${PIPESTATUS[0]}; [ "$rc" = 0 ] || stop "dry run exit $rc"
  grep -q '"dryRun":true' "$RUN/n-item13-dryrun.json" && ! grep -q '"updated":[1-9]' "$RUN/n-item13-dryrun.json" || stop "not a dry run?"
  pass "dry run recorded (no writes: read-only session + no --apply)" ;;
esac
