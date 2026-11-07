# RideGuard local demo: refresh runbook (TASK-P2-092)

Written at main `1fe6030` on 2026-10-25 CT. Local synthetic only, loopback only, no push, nothing public.
`SIGNAL_ACTUATION_ENABLED=false` always. Evidence: `evidence/test-runs/2026-10-25-p2-092-refresh-prep/`.

Reality at time of writing (measured read-only 2026-10-25 14:21 CT):

| Item | Value |
|---|---|
| Serving worktree | `/workspace/rideguard-wt-devops-p2089` (product `e453dc0`, HEAD `7412a7a`) |
| Postgres | embedded 18.4, `127.0.0.1:5432`, pid 34180, data dir `/workspace/rideguard-wt-devops/infra/tcp-postgres/data/cluster`, binaries from `rideguard-wt-devops-p2089/infra/tcp-postgres/node_modules/@embedded-postgres/linux-x64/native/bin` |
| DBs | `rideguard_cloud` (49 tables, schema = migrations through **0017**), `rideguard_edge` (47 tables, **0 rows**, parity only) |
| Edge journal | `EDGE_DATA_DIR=/workspace/rideguard-wt-devops-p2038/services/edge/data` (empty journal) |
| Client tools | PGDG `postgresql-client-18` 18.6 at `/usr/lib/postgresql/18/bin` (box only; a box restart wipes it, see §1) |

## 0. Rules (read first)

- Never `npm run start -- --reset`, `npm run stop -- --reset`, `seed --force`, `initdb`, or `DROP DATABASE rideguard_*`.
- **Never run bare `npm run migrate` / `infra/scripts/postgres-migrate-tcp.sh` against the demo.** With no
  `CLOUD_DATABASE_URL`/`EDGE_DATABASE_URL` set it targets **both** `rideguard_cloud` and `rideguard_edge`, which
  would apply edge 0012/0015/0016/0017/0018 (not approved) and also re-run every cloud file. Apply single,
  approved files with `psql -1` (§4).
- `migrate.mjs` is **not re-runnable after 0018** is applied: 0018's `ADD CONSTRAINT` has no `IF NOT EXISTS`, so the
  second run fails with "already exists", rolls 0018 back (harmless) and aborts with exit 1 (P2-092
  `runner-migrate-run2.txt`). Re-applying 0018 alone with `psql -1` also fails the same way, writes nothing.
  On a **fresh, empty DB** the current 0018 fails on the **first** run as well: `schema.sql` at 1fe6030 already
  creates the constraint, so 0018's `ADD CONSTRAINT` hits "already exists" and migrate.mjs exits 1 (the schema
  is still complete, because schema.sql already holds 0018's end state). See `runner-fresh-run{1,2}.txt`.
  Backend is fixing this as **P2-099**. If 0018 is approved for the demo, apply the P2-099 version, dry-run
  on `p2092_scratch_cloud_p2099` first (a pristine restore of the 14:19 CT backup, still at 0017).
- Back up (§3) before any schema change or restart that touches Postgres.
- Treat the demo as shared: no write probes unless the task authorizes them, and record the row-count deltas.
- Delegation reads and QR validate can **write**: `lazyExpireDelegation` flips an active grant past its
  `window_end` to `expired` (GET `/v1/delegations*`, GET `/v1/claims/:token`, QR validate, reserve). The seeded
  grant `cccc3333-…01` ended 2026-10-02 and is still `active` in the DB only because nothing has read it.

## 1. Cold start after a box restart (P2-071 + P2-090)

Symptoms: all ports down, no postgres, `node_modules` missing, PGDG client tools gone.

```bash
D=/workspace/rideguard-wt-devops/infra/tcp-postgres/data/cluster
W=/workspace/rideguard-wt-devops-p2089          # the serving worktree (or the new one after a refresh)

# 1a. Diagnose, change nothing
cat $D/PG_VERSION; ls -ld $D; ls $D/base $D/global/pg_control $D/pg_wal; cat $D/postmaster.pid 2>/dev/null
# Data intact = PG_VERSION 18, global/pg_control, base/ (DB oid dirs), pg_wal segments present.
# If pg_control, base or pg_wal is missing: STOP. No initdb, no restore; escalate (Coordinator/Chandra).

# 1b. Raw copy of the data dir first (outside git)
tar czf /workspace/rideguard-backups/raw-cluster-$(date +%Y%m%dT%H%M).tgz -C $(dirname $D) cluster

# 1c. Embedded binaries (npm blocks the package postinstall, so hydrate by hand)
cd $W/infra/tcp-postgres && npm ci
node node_modules/@embedded-postgres/linux-x64/scripts/hydrate-symlinks.js
ls node_modules/@embedded-postgres/linux-x64/native/bin     # initdb pg_ctl postgres

# 1d. P2-071-safe repairs (what start.mjs repairStoppedCluster() does)
for d in pg_commit_ts pg_dynshmem pg_logical/mappings pg_logical/snapshots pg_notify pg_replslot \
         pg_serial pg_snapshots pg_stat pg_stat_tmp pg_tblspc pg_twophase pg_wal/archive_status pg_wal/summaries; do
  mkdir -p "$D/$d"; done
chmod 0700 $D
# stale pid: only if the pid in line 1 is NOT a live postgres for $D
P=$(head -1 $D/postmaster.pid 2>/dev/null); [ -n "$P" ] && ! ps -p $P -o args= | grep -q "$D" && mv $D/postmaster.pid $D/postmaster.pid.stale-$P

# 1e. Start on the existing data dir (no initdb); crash recovery runs once
B=$W/infra/tcp-postgres/node_modules/@embedded-postgres/linux-x64/native/bin
$B/pg_ctl -D $D -o "-p 5432 -h 127.0.0.1" -l /tmp/rg-postgres.log start
#   (equivalent: cd $W/infra/tcp-postgres && npm run start   -- only if infra/tcp-postgres/data symlinks to $D;
#    without that symlink start.mjs would create a NEW empty cluster under the checkout)

# 1f. PGDG client tools (box only). Check first: `/usr/bin/pg_dump --version` (pg_wrapper) -> 18.x means already installed
sudo install -d /usr/share/postgresql-common/pgdg
sudo curl -fsSL -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc https://www.postgresql.org/media/keys/ACCC4CF8.asc
echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt trixie-pgdg main" \
  | sudo tee /etc/apt/sources.list.d/pgdg.list
sudo apt-get update && sudo apt-get install -y postgresql-client-18
/usr/lib/postgresql/18/bin/pg_dump --version      # 18.x (server is 18.4; same major)

# 1g. Counts vs the last evidence (expect identical)
evidence/test-runs/2026-10-25-p2-092-refresh-prep/scripts/counts.sh rideguard_cloud > /tmp/c.txt
diff /tmp/c.txt evidence/test-runs/2026-10-25-p2-092-refresh-prep/counts-live-after-rideguard_cloud.txt

# 1h. App deps + build in the serving worktree (lockfile, no upgrades; never symlink another checkout)
cd $W && npm ci && npm run build -w @rideguard/domain -w @rideguard/api-client -w @rideguard/device-adapters -w @rideguard/ui
# REQUIRED prebuilds in a fresh worktree (all four, BEFORE any typecheck, build or service start).
# Each package's main/types/exports point at dist/, so it must be built. Audited from a fresh worktree in P2-092e
# (evidence/test-runs/2026-10-25-p2-092e-prebuild-audit/):
#   npm run build -w @rideguard/domain           # services/cloud-api (TS2307 without it)
#   npm run build -w @rideguard/api-client       # services/edge, apps/parent-web, apps/delegate-web
#                                                #   (TS2307 in tsc; "Module not found" in next build)
#   npm run build -w @rideguard/device-adapters  # services/edge (TS2307 without it)
#   npm run build -w @rideguard/ui               # apps/rcc, apps/parent-web, apps/delegate-web (TS2307 without it)
# The four packages don't depend on each other, so any order works; the one-line build above does all four.
# apps/teacher-web needs none of them: it uses only @rideguard/ui/tokens.css, which maps to src/, not dist/.
# Don't skip any, and check each has a dist/ (ls -d packages/{domain,api-client,device-adapters,ui}/dist) first.
# then start services (§5). No migrations, no seed.
```

## 2. Ports and access (all 127.0.0.1, never 0.0.0.0)

| Service | URL | Start command (from worktree root unless noted) |
|---|---|---|
| Postgres | `127.0.0.1:5432` (user/pw `rideguard`/`rideguard`, local synthetic) | §1e |
| cloud-api | http://127.0.0.1:4000/health → `persistence: pg` | `npm start -w @rideguard/cloud-api` |
| edge | http://127.0.0.1:4100/health → `actuationEnabled:false, signalActuationEnabled:false` | `npm start -w @rideguard/edge` |
| RCC | http://127.0.0.1:5173/ | `npm run dev -w @rideguard/rcc -- --host 127.0.0.1 --port 5173 --strictPort` |
| TeacherView | http://127.0.0.1:3002/ (pickup: `/pickup`, classroom: `/classroom`) | `npm run dev -w @rideguard/teacher-web -- --hostname 127.0.0.1 --port 3002` |
| Parent | http://127.0.0.1:3003/ | `npm run dev -w @rideguard/parent-web -- --hostname 127.0.0.1` |
| delegate-web | http://127.0.0.1:3004/d/{claimToken} | **running since P2-109**, confirmed P2-127 on Nov 7; existing ff0554ab process, loopback only (§7b) |

The UIs are only reachable on the box (open them in the box browser). Nothing is tunneled.

## 3. Backup and restore-verify

```bash
export PGPASSWORD=rideguard; B=/usr/lib/postgresql/18/bin; BK=/workspace/rideguard-backups/$(date +%F)-<task>
mkdir -p $BK
for db in rideguard_cloud rideguard_edge; do $B/pg_dump -h 127.0.0.1 -U rideguard -Fc -f $BK/$db.dump $db; done
(cd $BK && sha256sum *.dump > SHA256SUMS)
# verify: restore to NEW scratch DBs and compare every table count with live
for x in cloud edge; do
  $B/psql -h 127.0.0.1 -U rideguard -d postgres -c "create database <task>_scratch_$x"
  $B/pg_restore -h 127.0.0.1 -U rideguard --no-owner --exit-on-error -d <task>_scratch_$x $BK/rideguard_$x.dump
  diff <(scripts/counts.sh rideguard_$x) <(scripts/counts.sh <task>_scratch_$x) && echo "$x restore OK"
done
```
`scripts/counts.sh` = `evidence/test-runs/2026-10-25-p2-092-refresh-prep/scripts/counts.sh` (read-only `count(*)` per public table).
Latest verified backup: `/workspace/rideguard-backups/2026-10-25-p2-092/` (see handoff TASK-P2-092 for checksums).
Restore of the demo itself (only if Chandra approves after data loss): stop cloud-api/edge, then
`pg_restore --clean --if-exists` into `rideguard_cloud` **is destructive**: get explicit approval first.

## 4. Applying an approved cloud migration (e.g. 0018), cloud DB only

```bash
M=database/migrations/0018_p2_088_release_reservation_party.sql
# dry-run first on a restored scratch copy (§3), then:
$B/psql -h 127.0.0.1 -U rideguard -X -d rideguard_cloud -1 -v ON_ERROR_STOP=1 -f $M
diff <(scripts/counts.sh rideguard_cloud) <before-counts>    # must be identical
$B/psql -h 127.0.0.1 -U rideguard -d rideguard_cloud -c "select conname, convalidated from pg_constraint where conname='release_reservation_exactly_one_party'"   # t
```
- Do **not** touch `rideguard_edge` unless a task explicitly approves edge parity (then use
  `EDGE_DATABASE_URL=postgresql://rideguard:rideguard@127.0.0.1:5432/rideguard_edge node infra/tcp-postgres/migrate.mjs`
  after a backup; P2-072).
- 0018 is backward compatible with the running e453dc0 code (new columns nullable; e453dc0 rows set
  `delegation_id` and leave `guardian_user_id` NULL, which satisfies the XOR check). So the safe order is
  **apply 0018 first, then restart on the new code**. The reverse order breaks: 1fe6030 inserts `visit_party_id`
  on the delegation reserve and selects `guardian_user_id` on dismissal handoff, which fail (500) without 0018.
- No migration-tracking table exists; applied state is inferred from the schema (P2-092 compared
  `pg_dump -s` of live vs a full migrate at 1fe6030: the only difference is 0018).

## 5. Restart on a new product commit

```bash
cd /workspace/rideguard && git worktree add -b task/<id>-demo-refresh /workspace/rideguard-wt-devops-<id> <commit>
W=/workspace/rideguard-wt-devops-<id>; cd $W
npm ci && npm run build -w @rideguard/domain -w @rideguard/api-client -w @rideguard/device-adapters -w @rideguard/ui
# The four prebuilds are required (see §1h): domain for cloud-api; api-client for edge, parent-web and delegate-web;
# device-adapters for edge; ui for rcc, parent-web and delegate-web (TS2307 otherwise). teacher-web needs none.
# Postgres keeps running from the old worktree's binaries; do not restart it unless needed.
# Stop the OLD app processes only (record PIDs first): ss -ltnp | grep -E ':(4000|4100|5173|3002|3003)\b'
kill <old pids>    # cloud-api, edge, rcc, teacher, parent (their sh/npm parents too)

export SIGNAL_ACTUATION_ENABLED=false
( export HOST=127.0.0.1 PORT=4000 CLOUD_DB_DRIVER=pg \
    CLOUD_DATABASE_URL=postgresql://rideguard:rideguard@127.0.0.1:5432/rideguard_cloud
  nohup npm start -w @rideguard/cloud-api > $LOGS/cloud-api.log 2>&1 & )
( export EDGE_HOST=127.0.0.1 EDGE_PORT=4100 CLOUD_API_BASE_URL=http://127.0.0.1:4000 \
    EDGE_SCHOOL_ID=22222222-2222-4222-8222-222222222201 \
    EDGE_DATA_DIR=/workspace/rideguard-wt-devops-p2038/services/edge/data
  nohup npm start -w @rideguard/edge > $LOGS/edge.log 2>&1 & )
nohup npm run dev -w @rideguard/rcc -- --host 127.0.0.1 --port 5173 --strictPort > $LOGS/rcc.log 2>&1 &
nohup npm run dev -w @rideguard/teacher-web -- --hostname 127.0.0.1 --port 3002 > $LOGS/teacher.log 2>&1 &
NEXT_PUBLIC_CLOUD_API_URL=http://127.0.0.1:4000 NEXT_PUBLIC_API_MODE=cloud \
  nohup npm run dev -w @rideguard/parent-web -- --hostname 127.0.0.1 > $LOGS/parent.log 2>&1 &
```
- No `npm run seed` (tenant is sticky; seed would skip anyway; never `--force`).
- No QR-bypass, no delegate-without-QR: there is no env flag for either at e453dc0 or 1fe6030; delegates
  become the recorded party only through `POST /v1/qr-presentations/validate`. Leave `CLAIMS_RATE_LIMIT_DISABLED` and
  `AUTH_MODE` unset (signed-synthetic auth is the default).
- P2-088 (guardian reserve/commit, 0018) is in 1fe6030; Teacher UI does not call the new R-A routes yet.
- Teacher-web tests/seed at 1fe6030 refuse `:4000`/`:3002` targets (P2-085u/v `apiTargetGuard`). Do not set
  `RIDEGUARD_ALLOW_DEMO_SEED=1`.
- Record `ss -ltnp` and `/proc/<pid>/environ` (`SIGNAL_ACTUATION_ENABLED=false`) into `serving.txt`.

Smoke (read-only): five `/health`/`/` URLs → 200; probes with `scripts/req.mjs` (mints the local signed
synthetic token in-process, never prints it):
```bash
node scripts/req.mjs me-rcc 33333333-3333-4333-8333-333333333301 GET /v1/me
node scripts/req.mjs today-avery 33333333-3333-4333-8333-333333333306 GET "/v1/parent/today?schoolDate=$(TZ=America/Chicago date +%F)"
node scripts/req.mjs snapshot-rcc 33333333-3333-4333-8333-333333333301 GET /v1/sessions/bbbb2222-2222-4222-8222-222222222201/snapshot
node scripts/req.mjs sessions-rcc 33333333-3333-4333-8333-333333333301 GET "/v1/sessions?schoolDate=$(TZ=America/Chicago date +%F)"
```
Then compare counts with the pre-restart file (expect identical).

## 6. Demo actors (synthetic; from the live DB and `apps/*/src/**/actors*.ts`, `services/cloud-api/src/db/ids.ts`)

Auth: every API call needs `Authorization: Bearer <signed synthetic JWT>` and `X-School-Id`. UIs mint locally
via `@rideguard/api-client`; there are no passwords. CLI: `npm run mint-token -w @rideguard/cloud-api -- --sub <id>`
(never commit the token). Write calls need `Idempotency-Key`.

| Actor | user id | Roles (school) | Where |
|---|---|---|---|
| Oak RCC Operator | `33333333-3333-4333-8333-333333333301` | rcc_operator, pickup_staff (Oakridge) | RCC default; Teacher picker |
| Oak Classroom Staff | `…3302` | classroom_staff | Teacher `/classroom` |
| Pine RCC Operator | `…3303` | rcc_operator, pickup_staff (Pinecrest) | cross-school denial demos |
| Oak School Admin | `…3304` | school_admin | RCC admin |
| Oak Enhanced Verifier | `…3305` | enhanced_verifier | Teacher `/pickup` QR validate |
| Avery Quinn (demo) | `…3306` | guardian of Jordan `44444444-…4404` + Riley `…4405` (view_today, request_plan_change, create_delegation) | Parent picker |
| Casey Quinn (demo) | `…3307` | guardian of Jordan, view_today only, restricted (`synthetic-restricted-visibility`) | Parent picker (denials) |
| Pine Guardian (demo) | `…3308` | guardian of Carol `…4403` (Pinecrest) | Parent picker |
| Oak Pickup Staff (exception cover) | `…33a6` | pickup_staff | API arrival confirm (P2-089) |

Schools: Oakridge `22222222-2222-4222-8222-222222222201` (Enhanced session `bbbb2222-…01`, dated 2026-09-25, active;
visit `bbbb2222-…11`, lane L1, Jordan), Pinecrest `…202`.

## 7. Demo script

### 7a. Guardian journey (Parent → plan change + cancel → arrival confirm)
1. **Parent view** (http://127.0.0.1:3003): pick **Avery Quinn (demo)**. Set **School date** by hand (the default is
   still the hard-coded fallback `2026-09-17`, open defect). Today's cards show Jordan and Riley.
   Optional: pick Casey to show restricted visibility; "RCC operator (denied)" shows ROLE_DENIED.
2. **Pickup plan change request**: for Jordan, choose a *future* school date that is still before the 13:30 CT
   cutoff (same-day after 13:30 is `cutoff-passed-school-review`), method → bus, submit.
   API: `POST /v1/pickup-plans/44444444-4444-4444-8444-444444444404/change-requests`
   `{"schoolDate":"YYYY-MM-DD","toMethod":"bus","reason":"demo"}` + Idempotency-Key → 201, version 1.
3. **Cancel**: cancel it from the Parent card.
   API: `POST /v1/pickup-plan-change-requests/{id}/cancel` `{"expectedVersion":1,"reason":"demo"}` + new key → 200
   `cancelled`, v2. Same key replay → 200; new key → 409 ALREADY_DECIDED. The live plan is unchanged.
   (1fe6030 fixes P2-089 defect 1: a non-UUID id returns 404, not 500.)
4. **Arrival confirm** (Teacher http://127.0.0.1:3002/pickup as **Oak RCC Operator / Pickup Staff**): Enhanced visit
   `bbbb2222-…11`, student Jordan → guardian list (Avery confirmable, Casey restricted) → confirm Avery.
   API: `GET /v1/visits/{visit}/students/{student}/guardians`, then
   `POST /v1/visits/{visit}/guardian-arrival` `{"studentId":"…4404","guardianUserId":"…3306"}` → 200.
   On the current demo Avery is **already recorded** (P2-089), so this returns `created:false` (idempotent) and
   writes nothing. Restricted Casey → 409 PICKUP_RESTRICTED; classroom_staff → 403.
5. Stop there. Don't press dismissal handoff or consume buttons; those change dismissal state.

### 7b. Delegate journey (QR validation only)

#### P2-127 / P2-127b operational addendum — Nov 7, 2026, 2:50 PM CST (America/Chicago)

- **Live unchanged:** ff0554ab in `/workspace/rideguard-wt-devops-p2109f-serve`; six apps on loopback
  :4000/:4100/:5173/:3002/:3003/:3004; PG pid 38233 on :5432. No restart, migration, journey or cleanup write.
  PG still uses p2089's node_modules: **never remove/clean/touch that install or the live data directory**.
- **Item 13, REVIEW ONLY:** scope is `rideguard_cloud.public.idempotency_record.response_body`:
  remove only JSON `acceptToken` on route `POST /v1/invitations`, and only `claimToken` on
  `POST /v1/delegations` (P2-105/P2-105b cleanup contracts). Exact matching row sets: **empty**, 0 + 0.
  Read-only edge cross-check: also 0 + 0; edge is not an apply target. No other fields, hashes, expiries,
  status or history are cleanup targets. No purge. No apply performed; no apply needed for this snapshot.
- **Backup:** `/workspace/rideguard-backups/2026-11-07-p2-127-144831/`, both DBs custom dumps;
  `sha256sum -c SHA256SUMS` and `pg_restore --list` passed. `umask 077`, directory **700**, all files **600**.
  Directory 600 would prevent traversal and is deliberately not used. Dumps contain old secret-bearing data;
  private, outside Git; no claim that Unix permissions isolate other same-user agents or encrypt backups.
  Verification is checksum + archive listing only, not a restore rehearsal. Each DB has its own consistent
  dump snapshot; no cross-DB atomicity claim.
- **Dedicated throwaway PG 18.4:** `/workspace/rideguard-tools/embedded-pg-18.4/` outside every worktree.
  Installed via copied pinned infra package + lockfile and `npm ci --ignore-scripts --no-audit --no-fund`
  (npm registry integrity-locked `embedded-postgres@18.4.0-beta.17` / linux-x64). Reviewed package helper,
  then from `node_modules/@embedded-postgres/linux-x64` ran `node scripts/hydrate-symlinks.js`.
  `native/bin/postgres --version` and `native/bin/pg_ctl --version` both report **18.4**.
  No cluster initialized and no disposable service started. Future isolated copies must use this binary,
  a new non-demo data directory and loopback-only unused ports, with scoped authorization and stop afterward.
  Do not switch or restart live PG to use it. Dedicated path is retained, not tied to app worktree cleanup.
- **Item 8 remains DEFERRED:** 0012 (`idempotency_record.response_status`), 0015 (four hold/retain detail
  columns), 0016 (`visit_party` table/indexes) are cloud-schema parity concerns, not required by the NDJSON
  Edge runtime (P2-072). Nov 7 read-only metadata confirms edge lacks these columns/table; cloud has them.
  Edge has 47 public tables and all are empty; cloud has 49. No parity migration run. Never use bare migrate.
- **Future approved apply verification (NOT RUN):** obtain reviewed fresh inventory/row guards and backup;
  no widening to newly appearing rows without review. On an isolated restored post-backup copy first,
  check first invitation/delegation 201 returns its secret once, identical replay returns the same entity
  without secret (claimExpiresAt preserved); original invitation accept succeeds then replay is refused;
  original claim resolve -> approve-access -> presentation/renew follows current prerequisites; denied,
  revoked, expired and cross-scope flows remain blocked. Verify stored responses lack only intended keys,
  hash-backed claim/invitation records and audit/history unchanged; repeat dry-run must match zero.
  Do not run these workflow probes on live. Any future live verification needs explicit scoped permission.
- Evidence, exact empty row sets and text-only guarded SQL:
  `evidence/test-runs/2026-11-07-p2-127-token-dry-run/`; handoff `evidence/handoffs/TASK-P2-127.md`.
  SQL proposal is deliberately `WHERE FALSE` because reviewed row set is empty. Never execute it as part
  of this task. Full-table token scan not done; finding is limited to the two contract-defined fields/routes.


> **⚠️ Do NOT open or start a second dismissal session during the demo (NF-18 fixed in f5a52e12; policy pending)**
>
> **P2-109e (replaces the P2-109d "NF-18 OPEN" warning).** Backend P2-115b is live in f5a52e12: **one release per student per school date,
> enforced across sessions.** Commit, handoff and confirm-physical refuse with **`409 ALREADY_CONSUMED` "This student already has a release on
> this school date"** (`services/cloud-api/src/services/studentDateRelease.ts:24`) when the student already has a committed reservation or a
> `release_authorized`/`handed_over` dismissal in another session of the same school and date (closed sessions count). A second same-date session
> can still be created and started (policy question **pending with Chandra**, P2-115s); the student still shows in it, but commit and handoff
> return 409 ALREADY_CONSUMED (in ENHANCED_SECURITY the handoff stops first at 403 AUTHORIZATION_INVALID: no commit in that session).
> Since P2-109f (ff0554ab) RCC names the refusal: **`ALREADY_CONSUMED: Already released today. This student already has a release on this school
> date.`** (+ server message) beside the student and in the banner, and that row's **"Advance handoff (sim)"** is disabled (`apps/rcc/src/lib/serverCodes.ts:64`,
> `apps/rcc/src/components/BatchCard.tsx`).
>
> - **Do NOT click RCC "Open / start session".** This is the exact label in `apps/rcc/src/App.tsx:53`. It calls `openAndStartSession`,
>   which runs `POST /v1/sessions` and then `POST /v1/sessions/:sessionId/start` (`apps/rcc/src/hooks/useLiveWorkspace.ts`).
> - **Do NOT create or start a session through the API** while the demo session **bbbb2222-2222-4222-8222-222222222201** (Oak,
>   ENHANCED_SECURITY, school date 2026-09-25) is active. The create route is **`POST /v1/sessions`** and the start route is
>   **`POST /v1/sessions/:sessionId/start`** (`services/cloud-api/src/routes/register.ts:157`, `:188`). Don't reopen a closed one either
>   (`POST /v1/sessions/:sessionId/reopen`, `:250`).
> - Every scripted step uses the existing session bbbb…201 only. None creates or starts a session (P2-109d audit; see the
>   [P2-109f DEMO_SCRIPT](../evidence/test-runs/2026-10-30-p2-109f-code-restart/DEMO_SCRIPT.md)).

> **P2-109 live cutover (rev 4):** the live run writes no journey data (k\*, v, g–j and x are refused on :5432/:4000). Journeys are verified only by
> `cutover.sh cv` on an identical post-0018 copy (:55432/:4910). Chandra performs the live journeys per
> [DEMO_SCRIPT.md](../evidence/test-runs/2026-10-30-p2-109-cutover-prep/DEMO_SCRIPT.md).
>
> **P2-109b (efce4fd, code-only restart 2026-10-30 3:05 PM CT):** the live demo now runs efce4fd; follow the updated demo script at
> [DEMO_SCRIPT.md](../evidence/test-runs/2026-10-30-p2-109b-code-restart/DEMO_SCRIPT.md). The P2-109 rev-4 script above still documents the
> arrangement and cv copy verification on 66775d3. On efce4fd, validate returns `200 valid:false WRONG_SCOPE` when the pass's student is not
> on the visit (P2-111 / NF-17). **Security P2-111s:** a scan on a disassociated or wrong-day visit still shows **green** at validate
> (NF-17 partial), so don't script it as a red case.
>
> **P2-109c (e87e7be9, code-only restart 2026-10-30 4:00 PM CT):** the live demo now runs e87e7be9, served from the detached worktree
> `/workspace/rideguard-wt-devops-p2109c-serve`. Follow [DEMO_SCRIPT.md](../evidence/test-runs/2026-10-30-p2-109c-code-restart/DEMO_SCRIPT.md).
> **NF-17 is fixed, which supersedes the P2-109b "still green" note above.** A wrong-day, disassociated or bound-elsewhere scan (or a student
> not on the visit) returns `200 valid:false WRONG_SCOPE`, and Teacher shows "Not valid for this visit — not verified, nothing recorded".
> An upper- or mixed-case visitId returns `422 VALIDATION "visitId must be a uuid"` (P2-112c).
>
> **P2-109e (f5a52e12, code-only restart 2026-10-30 5:25 PM CT):** the live demo now runs f5a52e12, served from the detached worktree
> `/workspace/rideguard-wt-devops-p2109e-serve` (p2109c-serve is stopped but kept). Follow
> [DEMO_SCRIPT.md](../evidence/test-runs/2026-10-30-p2-109e-code-restart/DEMO_SCRIPT.md). New: P2-115b per-date release guard (409
> ALREADY_CONSUMED, see the warning at the top of §7b) and OBS-13 (`reservationId` non-canonical → `422 VALIDATION "reservationId must be a uuid"`).
> No migration/database/seed change; schema unchanged, 0 row deltas. The 2026-09-25 release inventory was empty before and after the restart.
> Arrangement A plus a second-same-date-session probe were re-run on an identical post-restart copy, not live (:55432/:4910). The live RCC
> does not include P2-118r's ALREADY_CONSUMED refusal mapping (merged after f5a52e12).
>
> **P2-109f (ff0554ab, code-only restart 2026-10-30 6:19 PM CT):** the live demo now runs ff0554ab, served from the detached worktree
> `/workspace/rideguard-wt-devops-p2109f-serve` (p2109e-serve is stopped but kept). Follow
> [DEMO_SCRIPT.md](../evidence/test-runs/2026-10-30-p2-109f-code-restart/DEMO_SCRIPT.md). Runtime delta from f5a52e12 is apps/rcc only (P2-118r/r2;
> QA P2-108i PASS, Security P2-118s GO): **this supersedes the P2-109e "RCC shows a generic error" note** — RCC now shows
> `ALREADY_CONSUMED: Already released today. …` and disables "Advance handoff (sim)" on that row. No migration/database/seed change; schema unchanged,
> 0 row deltas; 2026-09-25 release inventory unchanged (empty). Arrangement A + the second-same-date-session probe re-run on an identical post-restart
> copy, not live (:55432/:4910, ff0554ab API).

Rule: validate ≠ consume. No **delegate** reserve-release / commit-consumption in the demo, no QR-bypass, no delegate-without-QR.
**P2-109 demo arrangement (RG Coordinator 2:32 PM CT 2026-10-30, under Chandra's mandate to verify the principal journeys):**
- Guardian journey first, end to end, on visit `bbbb…211` / Jordan (party Avery): arrival (§7a) → fresh driver
  verification by the Oak Enhanced Verifier (**API only** on the guardian path; the seeded one predates Avery's party,
  so without it the handoff is 403 `DRIVER_VERIFICATION_REQUIRED`) → Teacher GuardianPickupPanel reserve → commit →
  authorize (handoff 200, `release_authorized`).
- Delegate journey on a **different** visit: Oak RCC Operator creates a visit for **Riley Quinn** through
  `POST /v1/visits` (normal RCC route; no seed, no DB write; `RG_P2109_VISIT_OPTION_APPROVED=1`). Avery's delegation
  uses `schoolDate` **2026-09-25** (the active session's date; approved). Steps 1–4 below run on Riley's visit and end
  at the driver verification: an Enhanced handoff for Riley is 403 `AUTHORIZATION_INVALID` (no `authorized_driver`,
  which only the seed writes). Never validate a delegate on `…11` (that overwrites Avery's row).
- Exact commands, guards and the row-count allow-list: `evidence/test-runs/2026-10-30-p2-109-cutover-prep/CUTOVER.md`.
1. **Avery creates a fresh delegation** (Parent → Delegation panel, or `POST /v1/delegations` with
   `studentId`, `delegateName`, `delegateContact`, `schoolDate`, `windowStart`, `windowEnd` in the future,
   `consentAcknowledged:true`). The response carries a one-time `claimToken` (shown once; not stored in clear).
   The **seeded** delegation `cccc3333-…01` / claim `synth-claim-jordan` / QR `synth-qr-opaque-jordan-2026-09-17`
   are past their window (ended 2026-10-02): validating them returns `GRANT_EXPIRED` and flips the grant to
   `expired` (a write). Don't use them for the demo.
2. **Delegate opens the pass**: `GET /v1/claims/{claimToken}` → `POST …/approve-access` → `POST …/presentations`
   (returns the short-TTL `opaqueToken` for the QR). The UI for this is delegate-web on :3004, **running since P2-109**, confirmed P2-127 Nov 7.
   Do not restart it or exercise live claim flows as a health probe. Journeys remain copy-only for agents.
3. **Staff validates**: Teacher `/pickup` as **Oak Enhanced Verifier** (or pickup staff) → Enhanced verifier panel →
   the operator copies or types the opaque token shown on the **fresh delegate pass** (delegate-web :3004) into the
   verifier for the delegate journey's visit — **not** k's guardian visit `bbbb2222-…11` (P2-109 Coordinator decision:
   no Q3 overwrite; use a different visit/student, see `evidence/test-runs/2026-10-30-p2-109-cutover-prep/CUTOVER.md`).
   **60 s pass TTL: generate the presentation right before typing the token in.** Each mint invalidates the previous
   pass and a pass older than 60 s fails; refresh/open the delegate pass immediately before typing. Since Teacher P2-093c there's no seed QR token prefill and no Jordan banner.
   Do **not** set `NEXT_PUBLIC_RIDEGUARD_DEMO_HELPERS`.
   API: `POST /v1/qr-presentations/validate` `{"opaqueToken":"…","visitId":"bbbb2222-2222-4222-8222-222222222211"}`
   + Idempotency-Key → `valid:true, consumed:false`.
   **Side effect:** a valid validate records the delegate as the visit's arriving party for that student
   (`visit_party` upsert). On visit `…11`/Jordan this **overwrites Avery's guardian row** (Q3 behaviour), changing
   the guardian-arrival demo state. Run the guardian demo first, and the delegate demo on a **different** visit/student
   (P2-109: the live demo currently has only visit …11 in the active session, so a second visit needs a Coordinator
   decision — see CUTOVER.md).
4. **Record a fresh driver verification (required since P2-101, main 050d719).** After the QR validate (step 3), or
   after a guardian arrival confirm (§7a), and **before any Enhanced handoff**, the Oak Enhanced Verifier records a
   new driver verification on the same visit in Teacher `/pickup` → **EnhancedVerifierPanel**.
   API: `POST /v1/visits/<visitId>/driver-verifications` + Idempotency-Key, body
   `{driverPersonId, approvedMethod, authorizationRevision, evidenceReference?, expectedVersion?}`.
   The panel sends `driverPersonId: "delegate-pat-synthetic"`: that UI constant belongs to open NF-14 / decision 12 —
   do not change it.
   Why: the **seeded** Oak verification predates the newly recorded party, so P2-101 no longer accepts it. Without the
   fresh record, the Enhanced handoff returns 403 `DRIVER_VERIFICATION_REQUIRED`. This is a real write (verification row,
   audit, idempotency). Count it in the before/after row-count delta. Never edit the DB directly, and never backdate it.
5. Negative: an unknown token → `valid:false, QR_UNKNOWN`; a revoked grant → `GRANT_REVOKED`. Stop. No reserve/commit.

### 7c. Delegate-flow gaps: 1fe6030 vs the e453dc0 demo
| Needed by 1fe6030 | e453dc0 demo today | Impact |
|---|---|---|
| 0018 columns `release_reservation.guardian_user_id`, `visit_party_id` + XOR check + per-visit unique index | absent (DB at 0017) | 1fe6030 delegation reserve (inserts `visit_party_id`) and dismissal handoff (selects `guardian_user_id`) → 500 until 0018 is applied. QR validate itself doesn't need 0018. |
| NF-1 (D4): delegation reserve/commit require `visit_party.delegation_id = :delegationId` (QR-validated delegate recorded on the visit) | not enforced (e453dc0 lets a delegation reserve after a guardian arrival) | Expected behaviour change: after guardian arrival, delegation reserve → 409 VISIT_MISMATCH. QA tests updated (P2-088q). |
| Party-neutral routes `POST /v1/visits/:v/students/:s/reserve-release`, `POST /v1/release-reservations/:id/commit-consumption` | absent (only 2 routes differ; `routes-diff-e453dc0-vs-1fe6030.txt`) | Guardian-path consumption only; not in Teacher UI; not part of this demo. |
| An active, in-window delegation + presentation | seeded grant expired by window (still `active` in DB) | Create a fresh delegation (7b.1). |
| delegate-web :3004 | not running | Approval needed to add a sixth port, or use the API. |
| Active session for the delegation's school date (reserve checks `delegationSchoolDate == sessionSchoolDate`) | only active session is 2026-09-25 | Only matters for reserve/commit (out of scope); validate needs only a visit in the school. |


### 7d. Refresh-plan additions (Coordinator decisions, Oct 25)
- **Timing (Oct 25):** the final tip is expected at about 6:15 PM CT, after Backend's P2-101 fix for Security findings NF-9/10/11. The refresh is around 7:30 PM CT, gated on QA P2-091 and Security P2-091s passing on that tip.
- **Teacher verifier (P2-093c):** no token prefill or Jordan banner. The operator copies or types the token from the fresh delegate pass. `NEXT_PUBLIC_RIDEGUARD_DEMO_HELPERS` stays unset.
These run only during an authorized refresh, after QA P2-091 and Security P2-091s pass on the final integrated tip.
- **Fresh synthetic delegation, created through the normal API.** As guardian Avery (Parent UI, or `POST /v1/delegations`
  with Avery's actor headers and an `Idempotency-Key`; body per `createDelegation` in `services/cloud-api/src/services/`
  and the OpenAPI `POST /delegations` schema), create a delegation whose window covers today's school date. Record the id in evidence.
  Never edit the DB directly. Never revive or re-read the expired seeded delegation (reading it flips it to `expired`).
- **delegate-web on :3004, loopback only.** `npm run dev -w @rideguard/delegate-web -- -H 127.0.0.1` (the package script is
  `next dev -p 3004`, which binds all interfaces unless `-H 127.0.0.1` is passed). Verify with
  `ss -ltnp | grep ':3004'` that it shows `127.0.0.1:3004`, not `0.0.0.0` or `*`. Record the PID.
- **No QR bypass.** The demo script uses real QR validation only (§7b). There's no bypass or delegate-without-QR switch.
- **Party overwrite.** A valid QR validate replaces an existing guardian `visit_party` row (see
  `evidence/test-runs/2026-10-25-p2-092-refresh-prep/party-overwrite-observation.md`). Run the delegate demo on a fresh
  visit, or after the guardian demo. This is with Backend/Security as a possible defect.

## 8. Final checks after any refresh
- `ss -ltnp` shows the six listeners on 127.0.0.1 only; `/proc/<pid>/environ` has `SIGNAL_ACTUATION_ENABLED=false`.
- Edge health: `actuationEnabled:false`, `signalActuationEnabled:false`.
- Counts before/after diffed and explained; no unexpected deltas.
- Evidence and a handoff committed locally on the task branch; no push.
