# [0] 2026-10-30T14:08:25-0500
ss -ltnp | grep -E ':(5432|4000|4100|5173|3002|3003|3004|55432)\b'; ps -o pid,lstart,args -p 38233,40516,40522,40465,40548,40558 | cut -c1-160; for p in 40516 40522 40465 40548 40558; do echo "$p cwd=$(readlink /proc/$p/cwd)"; done; for u in http://127.0.0.1:4000/health http://127.0.0.1:4100/health http://127.0.0.1:5173/ http://127.0.0.1:3002/ http://127.0.0.1:3003/; do echo "$u -> $(curl -s -o /dev/null -w '%{http_code}' --max-time 60 $u)"; done; git -C /workspace/rideguard-wt-devops-p2089 rev-parse --short HEAD
# [1] 2026-10-30T14:08:33-0500
git diff --stat 1db6e61 d8a7a17; echo '--- non-evidence/non-docs paths:'; git diff --name-only 1db6e61 d8a7a17 | grep -vE '^(evidence|docs)/' ; echo '--- commits:'; git log --oneline 1db6e61..d8a7a17; echo '--- 1db6e61 is ancestor:'; git merge-base --is-ancestor 1db6e61 d8a7a17 && echo yes
# [1] 2026-10-30T14:08:38-0500
for f in $(git diff --name-only 1db6e61 d8a7a17 | grep -vE '^(evidence|docs)/'); do echo "$f <- $(git log --format='%h %s' 1db6e61..d8a7a17 --no-merges -- $f | cut -c1-90 | tr '\n' ';')"; done; echo '--- runtime product code (apps/ services/ packages/*/src database/):'; git diff --stat 1db6e61 d8a7a17 -- apps services database 'packages/*/src' infra
# [2] 2026-10-30T14:08:39-0500
npm ci
# [3] 2026-10-30T14:08:51-0500
ls database/migrations | sort; echo '--- newer than 0017:'; ls database/migrations | sort | awk '$0 > "0017"' ; echo '--- 0018 last commit:'; git log --format='%h %s' -- database/migrations/0018* ; echo '--- 0018 diff c8def5f..d8a7a17 (empty = unchanged):'; git diff --stat c8def5f d8a7a17 -- database/migrations/0018*; echo '--- blob ids:'; git rev-parse c8def5f:$(git ls-tree --name-only c8def5f database/migrations/ | grep 0018) d8a7a17:$(git ls-tree --name-only d8a7a17 database/migrations/ | grep 0018); echo '--- schema.sql/migrations commits e453dc0..d8a7a17:'; git log --oneline e453dc0..d8a7a17 -- database/; echo '--- migrate.mjs location:'; git ls-files | grep -E 'migrate\.mjs$'
# [2] 2026-10-30T14:09:18-0500
cd infra/tcp-postgres && npm ci && node node_modules/@embedded-postgres/linux-x64/scripts/hydrate-symlinks.js && ls -l node_modules/@embedded-postgres/linux-x64/native/bin | head -30 && node_modules/@embedded-postgres/linux-x64/native/bin/postgres --version && node_modules/@embedded-postgres/linux-x64/native/bin/pg_ctl --version && echo '--- no server started from this worktree:' && ls data 2>/dev/null || echo 'infra/tcp-postgres/data absent (no cluster here)'
# [2] 2026-10-30T14:09:18-0500
npm run build -w @rideguard/domain -w @rideguard/api-client -w @rideguard/device-adapters -w @rideguard/ui && ls -d packages/{domain,api-client,device-adapters,ui}/dist
# [2] 2026-10-30T14:09:22-0500
npm run typecheck -w @rideguard/cloud-api
# [2] 2026-10-30T14:09:23-0500
npm run build -w @rideguard/cloud-api
# [2] 2026-10-30T14:09:23-0500
for b in pg_dump pg_restore psql; do echo "/usr/bin/$b: $(/usr/bin/$b --version)"; done; ls -l /usr/bin/pg_dump /usr/bin/pg_restore /usr/bin/psql; dpkg -l postgresql-client-18 | tail -1; node --version; npm --version
# [2] 2026-10-30T14:09:24-0500
npm run typecheck -w @rideguard/edge
# [2] 2026-10-30T14:09:25-0500
npm run build -w @rideguard/edge
# [2] 2026-10-30T14:09:27-0500
npm run typecheck -w @rideguard/rcc
# [2] 2026-10-30T14:09:30-0500
npm run build -w @rideguard/rcc
# [2] 2026-10-30T14:09:34-0500
npm run typecheck -w @rideguard/teacher-web
# [2] 2026-10-30T14:09:36-0500
npm run build -w @rideguard/teacher-web
# [2] 2026-10-30T14:09:44-0500
npm run typecheck -w @rideguard/parent-web
# [2] 2026-10-30T14:09:47-0500
npm run build -w @rideguard/parent-web
# [2] 2026-10-30T14:10:05-0500
npm run typecheck -w @rideguard/delegate-web
# [2] 2026-10-30T14:10:10-0500
npm run build -w @rideguard/delegate-web
# [1b] 2026-10-30T14:11:30-0500
git diff --stat d8a7a17 66775d3; echo '--- non-evidence paths:'; git diff --name-only d8a7a17 66775d3 | grep -vE '^(evidence|docs)/'; echo '--- database/ changes (empty = none):'; git diff --stat d8a7a17 66775d3 -- database; echo '--- migrations newer than 0017 at 66775d3:'; git ls-tree --name-only 66775d3 database/migrations/ | sort | awk -F/ '$NF > "0017"'; echo '--- 0018 blob at 66775d3 vs c8def5f:'; git rev-parse 66775d3:database/migrations/0018_p2_088_release_reservation_party.sql c8def5f:database/migrations/0018_p2_088_release_reservation_party.sql; echo '--- packages/ apps/ infra/ changes (empty = none):'; git diff --stat d8a7a17 66775d3 -- packages apps infra; echo '--- HEAD tree == 66775d3 tree except P2-109 evidence:'; git diff --stat 66775d3 HEAD | tail -1
# [2b] 2026-10-30T14:11:36-0500
npm run typecheck -w @rideguard/cloud-api
# [2b] 2026-10-30T14:11:37-0500
npm run build -w @rideguard/cloud-api
# [3b] 2026-10-30T14:12:37-0500
. evidence/test-runs/2026-10-30-p2-109-cutover-prep/scripts/throwaway-env.sh; test ! -e $TD/postmaster.pid || { echo 'postmaster.pid present: refusing'; exit 3; }; ss -ltn | grep -qE ':55432\b' && { echo ':55432 busy'; exit 4; }; $TB/pg_ctl -D $TD -l $TLOG -o "-p $TPORT -h 127.0.0.1 -k $TSOCK" -w start; PGPASSWORD=rideguard psql -h 127.0.0.1 -p 55432 -U rideguard -X -At -d rideguard_cloud -c "select inet_server_port(), current_setting('data_directory'), version()"
# [3b] 2026-10-30T14:12:45-0500
for t in $(PGPASSWORD=rideguard psql -h 127.0.0.1 -p 55432 -U rideguard -X -At -d rideguard_cloud -c "select tablename from pg_tables where schemaname='public' order by 1"); do echo "$t=$(PGPASSWORD=rideguard psql -h 127.0.0.1 -p 55432 -U rideguard -X -At -d rideguard_cloud -c "select count(*) from \"$t\"")"; done > evidence/test-runs/2026-10-30-p2-109-cutover-prep/counts-throwaway-before-p2109-migrate.txt; wc -l < evidence/test-runs/2026-10-30-p2-109-cutover-prep/counts-throwaway-before-p2109-migrate.txt; PGPASSWORD=rideguard psql -h 127.0.0.1 -p 55432 -U rideguard -X -At -d rideguard_edge -c "select count(*) from pg_tables where schemaname='public'"
# [3b] 2026-10-30T14:12:47-0500
evidence/test-runs/2026-10-30-p2-109-cutover-prep/scripts/migrate-throwaway.sh
# [3b] 2026-10-30T14:12:47-0500
for t in $(PGPASSWORD=rideguard psql -h 127.0.0.1 -p 55432 -U rideguard -X -At -d rideguard_cloud -c "select tablename from pg_tables where schemaname='public' order by 1"); do echo "$t=$(PGPASSWORD=rideguard psql -h 127.0.0.1 -p 55432 -U rideguard -X -At -d rideguard_cloud -c "select count(*) from \"$t\"")"; done > evidence/test-runs/2026-10-30-p2-109-cutover-prep/counts-throwaway-after-p2109-migrate.txt; diff evidence/test-runs/2026-10-30-p2-109-cutover-prep/counts-throwaway-before-p2109-migrate.txt evidence/test-runs/2026-10-30-p2-109-cutover-prep/counts-throwaway-after-p2109-migrate.txt && echo 'counts identical (49 tables)'; diff <(cut -d= -f1 evidence/test-runs/2026-10-30-p2-109-cutover-prep/counts-throwaway-before-p2109-migrate.txt) <(cut -d= -f1 evidence/test-runs/2026-10-30-p2-109-cutover-prep/counts-demo-before-rideguard_cloud.txt) && echo 'same 49 table names as demo'; PGPASSWORD=rideguard psql -h 127.0.0.1 -p 55432 -U rideguard -X -d rideguard_cloud -f /workspace/rideguard/evidence/test-runs/2026-10-30-p2-092f-refresh-rehearsal/scripts/0018-objects.sql
# [3b] 2026-10-30T14:12:59-0500
evidence/test-runs/2026-10-30-p2-109-cutover-prep/scripts/migrate-throwaway.sh
# [3b] 2026-10-30T14:12:59-0500
for t in $(PGPASSWORD=rideguard psql -h 127.0.0.1 -p 55432 -U rideguard -X -At -d rideguard_cloud -c "select tablename from pg_tables where schemaname='public' order by 1"); do echo "$t=$(PGPASSWORD=rideguard psql -h 127.0.0.1 -p 55432 -U rideguard -X -At -d rideguard_cloud -c "select count(*) from \"$t\"")"; done > evidence/test-runs/2026-10-30-p2-109-cutover-prep/counts-throwaway-after-p2109-migrate.txt; diff evidence/test-runs/2026-10-30-p2-109-cutover-prep/counts-throwaway-before-p2109-migrate.txt evidence/test-runs/2026-10-30-p2-109-cutover-prep/counts-throwaway-after-p2109-migrate.txt && echo 'counts identical before/after migrate (49 tables)'; PGPASSWORD=rideguard psql -h 127.0.0.1 -p 55432 -U rideguard -X -d rideguard_cloud -f /workspace/rideguard/evidence/test-runs/2026-10-30-p2-092f-refresh-rehearsal/scripts/0018-objects.sql | head -8; PGPASSWORD=rideguard psql -h 127.0.0.1 -p 55432 -U rideguard -X -At -d rideguard_edge -c "select 'edge tables', count(*) from pg_tables where schemaname='public'; select 'edge has 0018 col', count(*) from information_schema.columns where table_name='release_reservation' and column_name='guardian_user_id'"
# [4n] 2026-10-30T14:13:07-0500
cd services/cloud-api && env -u EDGE_DATABASE_URL PGOPTIONS='-c default_transaction_read_only=on' CLOUD_DB_DRIVER=pg CLOUD_DATABASE_URL=postgresql://rideguard:rideguard@127.0.0.1:55432/rideguard_cloud npx tsx src/scripts/strip-invitation-accept-token.ts; echo "dry-run exit=$?"; echo '--- proof the session was read-only (an --apply here would fail with 25006):'; env PGOPTIONS='-c default_transaction_read_only=on' PGPASSWORD=rideguard psql -h 127.0.0.1 -p 55432 -U rideguard -X -At -d rideguard_cloud -c 'show transaction_read_only'
# [4r] 2026-10-30T14:18:24-0500
PGPASSWORD=rideguard psql -h 127.0.0.1 -p 55432 -U rideguard -X -At -d postgres -c "select setting from pg_settings where name='data_directory'" | grep -qx /workspace/rideguard-rehearsal/p2092f-cluster || exit 9; PGPASSWORD=rideguard psql -h 127.0.0.1 -p 55432 -U rideguard -X -d postgres -c 'create database p2109_rehearsal_cloud template rideguard_cloud' && cd services/cloud-api && (export HOST=127.0.0.1 PORT=4910 CLOUD_DB_DRIVER=pg CLOUD_DATABASE_URL=postgresql://rideguard:rideguard@127.0.0.1:55432/p2109_rehearsal_cloud SIGNAL_ACTUATION_ENABLED=false; unset EDGE_DATABASE_URL PGOPTIONS; setsid nohup npm start > /workspace/rideguard-rehearsal/p2109-rehearsal-cloud-api.log 2>&1 &) ; for i in $(seq 1 40); do curl -sf http://127.0.0.1:4910/health && break; sleep 1; done; echo; ss -ltnp | grep -E ':4910\b'
# [4r] 2026-10-30T14:19:12-0500
. evidence/test-runs/2026-10-30-p2-109-cutover-prep/scripts/throwaway-env.sh; PGPASSWORD=rideguard psql -h 127.0.0.1 -p 55432 -U rideguard -X -At -d postgres -c "select datname from pg_database order by 1"; $TB/pg_ctl -D $TD -m fast -w stop; ss -ltn | grep -E ':55432\b' || echo ':55432 not listening'; ps -p 38233 -o pid,args | cut -c1-120
# [4v] 2026-10-30T14:19:39-0500
git log --oneline d8a7a17..66775d3 -- services/cloud-api | cat; echo '--- POST /v1/delegations at 66775d3 (path/body/headers):'; git show 66775d3:services/cloud-api/src/routes/register.ts | sed -n '1264,1301p'; echo '--- diff of that route d8a7a17..66775d3:'; git diff d8a7a17 66775d3 -- services/cloud-api/src/routes/register.ts | cat; echo '--- other cutover routes unchanged in register.ts? (hunks above are the only changes)'; git diff --stat d8a7a17 66775d3 -- services/cloud-api | cat; echo '--- rehearsal result (cloud-api built from this worktree = 66775d3 code):'; jq -c '{label,method,path,headersSent,status,state:.body.state,rev:.body.authorizationRevision,claimToken:.body.claimToken}' evidence/test-runs/2026-10-30-p2-109-cutover-prep/rehearsal-run/probes/g-create-delegation.json
# [6a] 2026-10-30T14:24:07-0500
PGPASSWORD=rideguard PGOPTIONS='-c default_transaction_read_only=on' psql -h 127.0.0.1 -p 5432 -U rideguard -X -v ON_ERROR_STOP=1 -d rideguard_cloud -f evidence/test-runs/2026-10-30-p2-109-cutover-prep/scripts/second-pair.sql
# [7a] 2026-10-30T14:31:53-0500
scripts/restore-p2092-throwaway.sh p2109_arrA_cloud
# [7a] 2026-10-30T14:31:57-0500
/workspace/rideguard-wt-devops-p2109/evidence/test-runs/2026-10-30-p2-109-cutover-prep/scripts/restore-p2092-throwaway.sh p2109_arra_cloud
# [7b] 2026-10-30T14:33:40-0500
/workspace/rideguard-wt-devops-p2109/evidence/test-runs/2026-10-30-p2-109-cutover-prep/scripts/restore-p2092-throwaway.sh p2109_arrb_cloud
# [7c] 2026-10-30T14:33:41-0500
/workspace/rideguard-wt-devops-p2109/evidence/test-runs/2026-10-30-p2-109-cutover-prep/scripts/restore-p2092-throwaway.sh p2109_arrc_cloud
# [7d] 2026-10-30T14:34:35-0500
/workspace/rideguard-wt-devops-p2109/evidence/test-runs/2026-10-30-p2-109-cutover-prep/scripts/restore-p2092-throwaway.sh p2109_arrd_cloud
# [7e] 2026-10-30T14:35:37-0500
/workspace/rideguard-wt-devops-p2109/evidence/test-runs/2026-10-30-p2-109-cutover-prep/scripts/restore-p2092-throwaway.sh p2109_arre_cloud
# [7f] 2026-10-30T14:36:08-0500
/workspace/rideguard-wt-devops-p2109/evidence/test-runs/2026-10-30-p2-109-cutover-prep/scripts/restore-p2092-throwaway.sh p2109_arrf_cloud
# [8a] 2026-10-30T14:40:46-0500
/workspace/rideguard-wt-devops-p2109/evidence/test-runs/2026-10-30-p2-109-cutover-prep/scripts/standin-setup.sh
# [8b] 2026-10-30T14:43:59-0500
/workspace/rideguard-wt-devops-p2109/evidence/test-runs/2026-10-30-p2-109-cutover-prep/scripts/standin-setup.sh
