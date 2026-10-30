# P2-109 RideGuard demo cutover — e453dc0 → main 66775d3 (PREP ONLY, not executed)

## Rev 4 (2:39 PM revision + 2:41 PM GO): LIVE plan
**Live order:** `a → b → b-verify → c → cv → d-plan → d → e → f → probe → l → n`. Rollbacks: `m` for services; `m-db` is print-only.
- **No journey writes on live.** `k k-dv k-release k-handoff p v g h i j x` exit 65 unless `RG_CUTOVER_REHEARSAL=1` with
  CPORT=55432, API=http://127.0.0.1:4910, CDB=p2109_\*, `show data_directory` = the throwaway TD, **and** the :4910 listener's
  CLOUD_DATABASE_URL = 127.0.0.1:55432/$CDB. The refusals are proven in `standin-run/guard-refusal-tests.log`.
- **cv** (right after c): read-only pg_dump of post-0018 live `rideguard_cloud` → `$BK/rideguard_cloud-post0018-<ts>.dump` (+.sha256).
  It restores into a NEW `p2109_cv_<ts>_cloud` on :55432 (row counts must equal live), runs the 66775d3 cloud-api on 127.0.0.1:4910, then
  runs `k k-dv k-release k-handoff v g h i j l` (l = A allow-list) there. It stops :4910 (its own setsid process group, guarded by cwd
  and DB URL, never by name pattern) and the throwaway. Label: **"verified on an identical post-migration copy, not live"**.
- **probe** (read-only): RCC :5173, Teacher :3002, Parent :3003 and delegate-web :3004 return 200. GET /v1/me returns 200 for 3301, 3302, 3304, 3305, 3306, 3307 and 33a6.
  Jordan …221 is `ready_for_pickup` on …11.
- **l on live**: row counts equal step c's pre-migration counts in **both DBs** (0 deltas), the cloud schema-fingerprint delta equals
  `scripts/l-expected-schema-0018.txt` exactly (0018 only), and the edge schema is unchanged.
- **Demo:** Chandra performs the journeys herself, following [DEMO_SCRIPT.md](DEMO_SCRIPT.md).
- **Dry run** (stand-in for live = fresh P2-092 restore on :55433 and API :4911; scripts/standin-*.sh): b, b-verify, c, cv, probe, l and n
  all PASS (`standin-run/`, `rehearsal-cv-standin-*-run/`). The arrangement A sections below still describe what cv runs on the copy.

Prepared 2026-10-30 (CT) by RG DevOps. **Nothing in this file has been run against the live demo except the
read-only steps `a`, `d-plan` and `p`.** Rev 3 (2026-10-30 ~14:45 CDT, Coordinator decisions of 2:32 PM CT): the
arrangements were compared on fresh P2-092 restores (`rehearsal3-run/`), and the chosen sequence was rehearsed with
cutover.sh itself on fresh restores (`rehearsal4-run/` full, `rehearsal5-run/` guardian-only), all on the throwaway
cloud-api 127.0.0.1:4910 → `:55432`. Rev 1/2 rehearsals (`rehearsal-run/`, `rehearsal2-run/`) are history only.

> **Chosen: arrangement A.** Guardian journey for Jordan on …11 end to end (arrival → fresh driver verification →
> reserve/commit → handoff **200**), then the delegate journey for Riley on a new visit `v` up to driver verification
> (its handoff can only be 403: no authorized_driver for Riley, seed-only). No seed, no direct DB write, no overwrite.

| | |
|---|---|
| New serving worktree | `W=/workspace/rideguard-wt-devops-p2109`, branch `task/P2-109-cutover-prep` (= 66775d3 + P2-109 evidence only) |
| Current serving worktree | `OLD=/workspace/rideguard-wt-devops-p2089` (product e453dc0) |
| Postgres (untouched by cutover) | pid 38233, 127.0.0.1:5432, data dir `/workspace/rideguard-wt-devops/infra/tcp-postgres/data/cluster`, 18.4 |
| Client tools | `/usr/bin/pg_dump`, `pg_restore`, `psql` 18.6 (PGDG) |
| Backups | `/workspace/rideguard-backups/2026-10-30-p2-109-cutover/` |
| Secrets (claimToken / opaqueToken) | `/workspace/rideguard-rehearsal/p2109-secrets/` (0700 dir, 0600 files, outside git; evidence is redacted) |
| Step evidence | `$W/evidence/test-runs/2026-10-30-p2-109-cutover-prep/cutover-run/` (commit with `git add -f` after each step) |

## How to run

```bash
cd /workspace/rideguard-wt-devops-p2109/evidence/test-runs/2026-10-30-p2-109-cutover-prep
./cutover.sh <step>      # exactly one step per run; no default; prints PASS or "STOP: …" and exits non-zero
git -C /workspace/rideguard-wt-devops-p2109 add -f evidence/test-runs/2026-10-30-p2-109-cutover-prep && \
  git -C /workspace/rideguard-wt-devops-p2109 commit -qm "P2-109 cutover: step <step> evidence"   # after every step
```

**Order (final, rev 3):** `a → b → (b-verify) → c → d-plan → d → e → f → k → k-dv → k-release → k-handoff → v → g → h → i → j → l → n`
(`p` is an optional read-only pre-check; before `v` it STOPs by design, and `v` runs the same check itself and pins the pair).
- Guardian journey first, on k's visit …11 (Jordan, party Avery): `k` (smoke + arrival) → `k-dv` → `k-release` → `k-handoff`.
- **No Q3 overwrite:** the delegate journey `g–j` uses Riley on the new visit from `v`, never …11. `g/h/i/j` refuse
  without the pinned pair (`p-pair.txt`); `i` refuses …11 outright; `k-*`, `i` and `j` compare the …11/Jordan
  `visit_party` row byte for byte with k's snapshot (`k-party-11-after.txt`) and STOP on any change.
- **`v` approved:** RG Coordinator, 2:32 PM CT Oct 30 2026, under Chandra's mandate to verify the principal journeys.
  Run as `RG_P2109_VISIT_OPTION_APPROVED=1 ./cutover.sh v` (the flag records that approval; v refuses without it, and
  refuses before the guardian handoff has passed).
- The delegate journey ends at `j`. `x` (delegate reserve/commit/handoff) is rehearsal-only: the handoff is 403 and a
  commit would leave a consumed grant + committed reservation that can never be handed off.

## Arrangement comparison (rev 3, `rehearsal3-run/arr{A,B,C,D}/results.tsv`, each on a FRESH P2-092 restore + 0018)
Fresh restore = `scripts/restore-p2092-throwaway.sh p2109_arr<x>_cloud` (sha256 of `/workspace/rideguard-backups/2026-10-25-p2-092`
verified; pg_restore into a NEW db on :55432; migrate.mjs 0018 via the URL guard). Fresh delegations only (the seeded
Pat grant is never read). Delegation `schoolDate` 2026-09-25 = session date (approved). Guardian-path driver
verification body: `{"driverPersonId":"guardian-avery-synthetic","approvedMethod":"staff_visual_id_check","authorizationRevision":1,"evidenceReference":"p2109-guardian-path"}` (API only).

| arrangement | journey | statuses (in order) | full handoff? | …11 party row |
|---|---|---|---|---|
| **A (chosen)**: guardian Jordan on …11 + delegate Riley on v | guardian Jordan …11 | arrival 200 `created:false` → DV 201 → reserve 200 (`partyType:guardian`) → commit 200 → handoff **200** `release_authorized` | **yes** | **unchanged** |
| | delegate Riley on v | v 201 `queued` → delegation 201 → claim 200 → approve 200 → present 200 → validate 200 `valid:true` (new row, `qr_validate_record`) → DV 201 → reserve 200 → commit 200 (`consumed`) → handoff **403 `AUTHORIZATION_INVALID`** | no | |
| B (swap): delegate Jordan on …11 + guardian Riley on v | delegate Jordan …11 | delegation 201 → claim/approve/present 200 → validate 200 **`visit_party.qr_validate_replace`** → DV 201 → reserve 200 → commit 200 → handoff 200 | yes, but **violates no-overwrite** | **MODIFIED** (Avery → delegation, source `qr_validate`) |
| | guardian Riley on v | v 201 → arrival 200 `created:true` → DV 201 → reserve 200 → commit 200 → handoff **403 `AUTHORIZATION_INVALID`** | no | |
| C: second visit for Jordan | delegate Jordan | `POST /v1/visits` for Jordan → **409 `DISMISSAL_EXISTS`** (one dismissal per student per session) → delegate journey impossible | — | unchanged |
| | guardian Jordan …11 + guardian Riley on v | as A guardian (handoff 200); Riley as B guardian (handoff 403) | 1 | unchanged |
| D (control) | guardian Jordan …11 without fresh DV | arrival 200 → reserve 200 → commit 200 → handoff **403 `DRIVER_VERIFICATION_REQUIRED`** → DV 201 → handoff 200 | proves k-dv is required | unchanged |

Findings:
- **B fails the no-overwrite rule:** a delegate validate on …11 necessarily replaces Avery's row (Q3, `qr_validate_replace`, same row id `0234023d-…`, guardian NULL). Not acceptable.
- **Riley can never complete an Enhanced handoff** as guardian or delegate: `authorizeRelease` requires an active
  `authorized_driver` for the student; Riley has none and only `db/seed.ts` writes that table (no API). The 403 is
  raised before the state check, so Riley's dismissal (`expected`) would also need staging → ready (classroom staff;
  `staff_classroom_assignment` is empty) — not reached.
- **The guardian handoff needs a fresh driver verification** (arr D): the seeded `eeee…01` (2026-09-25) predates
  Avery's party (2026-10-16). The Teacher EnhancedVerifierPanel only enables "record driver verification" after a
  valid QR validate, so on the guardian path this is an **API-only** call (`k-dv`); reserve/commit/handoff are in
  Teacher's GuardianPickupPanel.
- Max full handoffs with no seed + no overwrite = **1** (Jordan, guardian). So per the Coordinator's rule the guardian
  journey runs end to end and the delegate journey stops at its last allowed step (`j`, driver verification).
- Existing rows UPDATED by A (not added): Jordan's dismissal `bbbb…221` (`ready_for_pickup` v1 → `release_authorized`
  v2), the k change request (cancelled v2), Riley's claim (access approved). …11 `visit_party` and `vehicle_visit` unchanged.


## Delegate journey visit (second visit/student) — rev 2 finding (still true on the live demo before v)

Read-only on the live demo (`50-second-pair-demo-readonly.log`, query `scripts/second-pair.sql`, 2026-10-30 ~14:25 CDT):
- The only active session is `bbbb2222-…201` (ENHANCED_SECURITY, school date 2026-09-25, Oakridge = the Enhanced
  verifier's school). The other session (`54860825-…`, 2026-10-09, STANDARD) is closed.
- That session has **exactly one visit**: `bbbb2222-…211` (queued, v1) with one student, Jordan — k's visit.
- Eligible students (Oak, active, guardian link with `create_delegation`, no restriction): Jordan (on …11) and
  **Riley Quinn `44444444-4444-4444-8444-444444444405`** (Avery, relationship `99999999-…902`, no visit_party, no
  dismissal in the active session, **no visit**). Alice/Bob: no guardian; Carol: Pine; Casey's link is restricted.
- **Result: no second eligible visit exists without creating one → the live `p` (and therefore g/h/i/j) STOPs** with:
  `STOP: no second eligible visit/student for the delegate journey … Riley Quinn (…405 …) is eligible but has NO visit
  in the active session. Option for Coordinator (not chosen): step v`.
- **What is missing:** one `vehicle_visit` in session …201 whose `visit_student` includes an eligible student other
  than on …11 (today: Riley), with no `visit_party` row yet.

### Step v (APPROVED by RG Coordinator 2:32 PM CT Oct 30, under Chandra's mandate to verify the principal journeys)
`POST /v1/visits` as Oak RCC Operator `…3301` (rcc_operator; normal RCC route, not a seed), Idempotency-Key, body
`{"sessionId":"bbbb2222-…201","laneId":"L1","vehicleId":"66666666-6666-4666-8666-666666666601","studentIds":["44444444-…405"],"queueImmediately":true}`
→ 201, visit `queued` v2. Writes to the demo DB: `vehicle_visit +1`, `visit_student +1`, `student_dismissal +1`
(Riley, `expected`), `idempotency_record +1` (no audit/outbox). Caveats: the RCC UI's "queue synthetic visit" button
(`useLiveWorkspace.ts` `queueSyntheticVisit`) always creates a visit for **Alice** (no guardian), so Riley's visit is an
API call, not the UI button; it adds a second queued visit and a Riley dismissal to the RCC/Teacher demo views.
Run as `RG_P2109_VISIT_OPTION_APPROVED=1 ./cutover.sh v` (after `k-handoff`); it pins the new visit as the pair.

### Rehearsal2 results — history, superseded by rev 3 (`rehearsal2-run/`, 2026-10-30 14:26–14:27 CDT, :4910 → :55432/p2109_rehearsal2_cloud)
| step | result |
|---|---|
| k | PASS: today 200; bus change request 201 `pending_school_review` → cancel 200 → replay 200; guardians 200; arrival 200 `created:false`; …11 party = Avery, snapshot saved |
| p | STOP (expected): same "no second eligible visit" result as the live demo (copy matches) |
| v (unapproved) | STOP: "Coordinator option … not approved" |
| v (approved, rehearsal) | PASS: visit `107e201d-…` queued v2, Riley; pair = `107e201d|…405|…201|2026-09-25` |
| g | PASS: delegation for Riley, `schoolDate` 2026-09-25 (= session date), active rev 1, claimToken 0600 |
| h | PASS: claim eligible, approve-access, pass minted (60 s TTL) |
| i | PASS: re-mint + validate on `107e201d` → `valid:true, consumed:false`, rev 1; NEW visit_party row (delegate) on the Riley visit (audit `visit_party.qr_validate_record`); **…11/Jordan row unchanged** (id `0234023d-…`, Avery, recorded_at 2026-10-16 10:46:15 CDT) |
| j | PASS: driver_verification 201 on `107e201d`, at/after the delegate party; …11 unchanged |
| l | PASS: deltas exactly `l-expected-deltas-with-v.txt`; edge unchanged |
| x (rehearsal only) | reserve-release 200, commit-consumption 200 (delegation → `consumed`), **handoff 403 `AUTHORIZATION_INVALID`**: Enhanced handoff also needs an active `authorized_driver` for the student; Riley has none and only `db/seed.ts` writes that table (no API) → a full Enhanced handoff for Riley is impossible without a seed. (Driver verification check passed — no `DRIVER_VERIFICATION_REQUIRED`.) |


Every API call goes through `scripts/rgreq.mjs`: it mints the local signed-synthetic HS256 bearer in-process
(`mintSyntheticToken` from `packages/api-client/dist`, never printed), sends `Authorization: Bearer …`,
`X-School-Id: 22222222-2222-4222-8222-222222222201`, `Content-Type: application/json` (when a body is sent) and
`Idempotency-Key` (writes), saves a redacted probe to `cutover-run/probes/<label>.json`, and refuses
`GET /v1/delegations*` and the seeded delegation `cccc3333-…01` (reads lazily expire it). Equivalent curl:

```bash
TOKEN=$(cd $W && node -e "import('./packages/api-client/dist/index.js').then(m=>process.stdout.write(m.mintSyntheticToken(process.argv[1])))" <userId>)
curl -s -X POST http://127.0.0.1:4000<path> -H "Authorization: Bearer $TOKEN" \
  -H 'X-School-Id: 22222222-2222-4222-8222-222222222201' -H "Idempotency-Key: <unique>" \
  -H 'Content-Type: application/json' -d '<body>'
```

Actors: Oak RCC Operator `…3301` {rcc_operator,pickup_staff}; Oak Enhanced Verifier `…3305` {enhanced_verifier};
Avery `…3306` {guardian; view_today, request_plan_change, create_delegation}; Oak Pickup Staff `…33a6` {pickup_staff};
Jordan `44444444-4444-4444-8444-444444444404`; session `bbbb2222-…201` (ENHANCED_SECURITY); visit `bbbb2222-…211`.

## Steps (command → verification → STOP)

### a. Pre-flight (read-only) — `./cutover.sh a`
- Checks `:5432` `data_directory` + postmaster.pid = 38233; listeners on 4000/4100/5173/3002/3003 owned by PIDs whose
  cwd is under `$OLD`; all 127.0.0.1-only; `:3004` free; five health/`/` → 200; read-only counts of every table.
- **Verify:** 49 cloud / 47 edge tables; rows identical to `counts-demo-before-*.txt`; 0018 objects absent.
- **STOP** if any check fails, including any row drift since prep (Coordinator must accept the drift first).
- Run once during prep at 14:19 CDT: PASS (`prep-readonly-run/step-a.log`).

### b. Backup — `./cutover.sh b` (then optional `./cutover.sh b-verify`)
```bash
pg_dump -h 127.0.0.1 -p 5432 -U rideguard -Fc -f $BK/rideguard_cloud.dump rideguard_cloud
pg_dump -h 127.0.0.1 -p 5432 -U rideguard -Fc -f $BK/rideguard_edge.dump  rideguard_edge
cd $BK && sha256sum rideguard_cloud.dump rideguard_edge.dump > SHA256SUMS && sha256sum -c SHA256SUMS
pg_restore --list $BK/rideguard_cloud.dump | grep -c ' TABLE DATA public '   # 49 (edge: 47)
```
- Refuses if `$BK` exists and is not empty. **Verify:** `sha256sum -c` OK; TABLE DATA entries 49/47.
- `b-verify` starts the :55432 throwaway (`scripts/throwaway-env.sh`), restores both dumps into NEW DBs
  `p2109_verify_{cloud,edge}`, diffs counts against step a, and stops the throwaway. Never touches :5432.
- **STOP** on any dump/sha/list failure. Do not continue to c without a verified backup.

### c. 0018 on rideguard_cloud only — `./cutover.sh c`
```bash
cd $W/infra/tcp-postgres
unset EDGE_DATABASE_URL PGOPTIONS PGPORT RG_PG_PORT PGHOST RG_PG_HOST PGHOSTADDR PGSERVICE
CLOUD_DATABASE_URL=postgresql://rideguard:rideguard@127.0.0.1:5432/rideguard_cloud node migrate.mjs
```
- **Never** plain `npm run migrate` / `node migrate.mjs` without `CLOUD_DATABASE_URL`: with neither URL set it
  defaults to BOTH demo DBs. `migrate.mjs` takes no flags; with an explicit URL it touches only that URL.
- `PGOPTIONS` must be unset: a leaked `default_transaction_read_only=on` makes it fail with 25006 (seen in
  rehearsal, `43a-…-PGOPTIONS-readonly-leak.log`; no harm, just a failed run).
- **Verify:** exit 0; exactly one `target:` line, `127.0.0.1:5432/rideguard_cloud`; on cloud
  `release_reservation_exactly_one_party` (validated), index `release_reservation_one_commit_per_visit_student`,
  columns `guardian_user_id`, `visit_party_id` (4/4); none on edge; 49/47 row counts unchanged.
- **STOP** on non-zero exit (0018 is one transaction → DB stays at 0017, old apps keep serving; do not retry blindly).

### d. Restart the five apps from W — `./cutover.sh d-plan` (read-only), then `./cutover.sh d`
- `d-plan` prints the exact kill set (prep run: 22 PIDs — cloud-api 40402 40468 40469 40516 40573; edge 40404 40485
  40486 40522 40584; rcc 40405 40463 40465 40538; teacher 40406 40462 40464 40548; parent 40407 40487 40488 40558).
- `d` re-derives that set (listener → npm/sh/`node_modules/.bin` ancestors → descendants), refuses if any PID is
  38233 or has a cwd outside `$OLD`, TERM then KILL after 20 s, checks the five ports are free and Postgres alive, then:
```bash
cd $W; export SIGNAL_ACTUATION_ENABLED=false
unset NEXT_PUBLIC_RIDEGUARD_DEMO_HELPERS NEXT_PUBLIC_SYNTHETIC_BEARER RIDEGUARD_ALLOW_DEMO_SEED CLAIMS_RATE_LIMIT_DISABLED AUTH_MODE EDGE_DATABASE_URL
( export HOST=127.0.0.1 PORT=4000 CLOUD_DB_DRIVER=pg CLOUD_DATABASE_URL=postgresql://rideguard:rideguard@127.0.0.1:5432/rideguard_cloud
  setsid nohup npm start -w @rideguard/cloud-api > $LOGS/cloud-api.log 2>&1 & )
( export EDGE_HOST=127.0.0.1 EDGE_PORT=4100 CLOUD_API_BASE_URL=http://127.0.0.1:4000 \
    EDGE_SCHOOL_ID=22222222-2222-4222-8222-222222222201 EDGE_DATA_DIR=/workspace/rideguard-wt-devops-p2038/services/edge/data
  setsid nohup npm start -w @rideguard/edge > $LOGS/edge.log 2>&1 & )
( setsid nohup npm run dev -w @rideguard/rcc -- --host 127.0.0.1 --port 5173 --strictPort > $LOGS/rcc.log 2>&1 & )
( setsid nohup npm run dev -w @rideguard/teacher-web -- --hostname 127.0.0.1 --port 3002 > $LOGS/teacher.log 2>&1 & )
( export NEXT_PUBLIC_CLOUD_API_URL=http://127.0.0.1:4000 NEXT_PUBLIC_API_MODE=cloud
  setsid nohup npm run dev -w @rideguard/parent-web -- --hostname 127.0.0.1 > $LOGS/parent.log 2>&1 & )
```
- No `npm run seed`, no QR bypass, no demo helpers. **Verify:** 5/5 new listeners within 90 s (f does the full check).
- **STOP** if a port is still held after the stop, or fewer than 5 listeners come up → step m.

### e. delegate-web 127.0.0.1:3004 — `./cutover.sh e`
- Runs `scripts/start-delegate-web.sh $W` (P2-092f script, default worktree now p2109): needs api-client + ui dist,
  refuses if :3004 busy, `SIGNAL_ACTUATION_ENABLED=false`, `NEXT_PUBLIC_API_MODE=cloud`,
  `NEXT_PUBLIC_CLOUD_API_URL=http://127.0.0.1:4000`, unsets demo helper/bearer, `npm run dev -w @rideguard/delegate-web -- -H 127.0.0.1`
  (= `next dev -p 3004 -H 127.0.0.1`), kills itself on a wrong bind.
- **Verify:** `GET :3004/` 200; listener env actuation false, no helper vars. **STOP** otherwise (stop it; others keep running).

### f. Health + bind — `./cutover.sh f`
- **Verify:** six listeners 127.0.0.1-only; health/`/` 200 ×6; cloud-api `{"persistence":"pg"}`; every listener cwd
  under `$W`, `SIGNAL_ACTUATION_ENABLED=false`, no helper env; edge `EDGE_DATA_DIR` = p2038; read-only probes
  `GET /v1/me` (RCC), `GET /v1/parent/today?schoolDate=<today CT>` (Avery), `GET /v1/sessions/bbbb…201/snapshot` (RCC);
  counts recorded as the baseline for l (`f-counts-*.txt`).
- **STOP** on any failure → step m.

### k. Guardian journey smoke + arrival on the Enhanced visit …11 (runs FIRST) — `./cutover.sh k`
1. `GET /v1/parent/today?schoolDate=<today>` as Avery → 200.
2. `POST /v1/pickup-plans/44444444-…404/change-requests` as Avery, `Idempotency-Key`, body
   `{"schoolDate":"<next weekday>","toMethod":"bus","reason":"P2-109 cutover smoke (cancel probe)"}` → 201,
   `changeRequest.disposition=pending_school_review`, version 1. **bus only** — car/walker within cutoff applies to the
   live plan immediately; never `forceCutoffClass`.
3. `POST /v1/pickup-plan-change-requests/<changeRequestId>/cancel` as Avery, new key, `{"expectedVersion":1,"reason":"…"}` → 200; same key replay → 200.
4. `GET /v1/visits/bbbb…211/students/44444444-…404/guardians` as Oak Pickup Staff → 200 (read-only).
5. `POST /v1/visits/bbbb…211/guardian-arrival` as Oak Pickup Staff, `{"studentId":"4444…404","guardianUserId":"3333…3306"}`
   (no Idempotency-Key in the contract) → 200 `created:false` (Avery already recorded). The script first checks the
   …11/Jordan party is Avery (STOP otherwise) and saves `k-party-11-after.txt` for i/j to compare against.
- **STOP** on any other status. If step 2 passed but 3 failed, the pending bus request must be cancelled by hand (Avery, step 3 body).

### k-dv. Guardian-path driver verification on …11 — `./cutover.sh k-dv` (API only)
`POST /v1/visits/bbbb…211/driver-verifications` as Oak Enhanced Verifier …3305, Idempotency-Key, body
`{"driverPersonId":"guardian-avery-synthetic","approvedMethod":"staff_visual_id_check","authorizationRevision":1,"evidenceReference":"p2109-guardian-path"}`
→ **201**; newest verification `recorded_at >=` Avery's party. Without it the handoff is 403 `DRIVER_VERIFICATION_REQUIRED` (arr D).
(`guardian-avery-synthetic` is a DevOps placeholder; person mapping is NF-14 / decision 12, open.) **STOP** otherwise.

### k-release. Guardian reserve + commit — `./cutover.sh k-release` (Teacher GuardianPickupPanel: reserve, commit)
As Oak Pickup Staff …33a6, back to back (short reservation TTL):
`POST /v1/visits/bbbb…211/students/4444…404/reserve-release` `{"sessionId":"bbbb…201","edgeEpoch":1}` → 200 `partyType:"guardian"`;
`POST /v1/release-reservations/<reservationId>/commit-consumption` `{}` → 200 `releaseCommitId`. STOP if a reservation
already exists for …11/Jordan, on non-200, or if the …11 party row changed.

### k-handoff. Guardian Enhanced handoff — `./cutover.sh k-handoff` (Teacher GuardianPickupPanel: authorize)
Read-only: Jordan's dismissal `bbbb…221` must be `ready_for_pickup`; then `POST /v1/dismissals/bbbb…221/handoff`
`{"expectedVersion":<v>,"visitId":"bbbb…211"}` as …33a6 → **200** `state:"release_authorized"` (v2). STOP otherwise.
(`confirm-physical-handoff` is not part of the cutover.)

### p. Second visit/student (read-only) — `./cutover.sh p`
Optional. Before `v` it STOPs by design (no second pair yet); `v` runs the same check and pins the pair.

Runs `scripts/second-pair.sql` read-only; pins the first eligible pair `visit|student|session|school_date` in
`p-pair.txt`, or **STOPs** with what is missing (live demo today: STOP). g/h/i/j use only the pinned pair.

### g. Fresh delegation as Avery for the pair's student — `./cutover.sh g`
`POST /v1/delegations` (guardian only), `Idempotency-Key`, body
`{"studentId":"<pair student = Riley …405>","schoolDate":"2026-09-25 (= the active session's date; approved by RG Coordinator 2:32 PM CT)","windowStart":"<now-5m UTC>","windowEnd":"<now+6h UTC>","delegateName":"Pat Synthetic","delegateContact":"pat.synthetic@example.invalid","consentAcknowledged":true}`
→ **201** `state:"active"`, `authorizationRevision:1`, `claimToken` (first response only) → `$SEC/claimToken`.
P2-110 (66775d3) made this create atomic (delegation + claim + idempotency record in one transaction); path, body,
headers and 201 are unchanged (re-verified, `48-p2110-route-reverify.log`, and rehearsed). A same-key replay returns
201 **without** claimToken (or 409 `IDEMPOTENCY_KEY_REUSE`), so never "retry" g with the same key to recover a lost token.
- **STOP** if not 201/active/rev 1 or no claimToken captured. Delegate link: `http://127.0.0.1:3004/d/<claimToken>`.

### h. Delegate pass — `./cutover.sh h` (API) or open the link in delegate-web (UI)
Public routes, claim token in the path, no bearer, rate-limited:
`GET /v1/claims/{claimToken}` (outcome `eligible`) → `POST /v1/claims/{claimToken}/approve-access` (write: `access_approved_at`)
→ `POST /v1/claims/{claimToken}/presentations` `{}` → snapshot with `presentation.opaqueToken`, `expiresAt` (**TTL 60 s**), `keyVersion`.
Minting before approve-access → 403 `ACCESS_NOT_APPROVED`. Each mint invalidates the previous pass — use the UI **or**
the API for a given run, not both. **STOP** on non-2xx.

### i. QR validate by Oak Enhanced Verifier (manual token entry)
- **60 s pass TTL — generate the presentation right before typing the token in.** Each mint invalidates the previous
  pass; a token older than 60 s fails validation. In the UI, refresh/open the delegate pass on :3004 immediately before
  typing; in the API path `i` re-mints itself right before validating.
- **UI (demo path):** Teacher `http://127.0.0.1:3002` as Oak Enhanced Verifier → Enhanced verifier panel → the
  **pair's visit (never …11)** → type the token shown on the fresh delegate pass.
- **API:** `./cutover.sh i` re-mints, then immediately `POST /v1/qr-presentations/validate` as …3305 with
  `Idempotency-Key`, body `{"opaqueToken":"<from $SEC>","visitId":"<pair visit>"}`.
- **Verify:** 200 `valid:true`, `consumed:false`, `authorizationRevision:1`, `delegationId`/`studentId` = g's; a NEW
  `visit_party` row (pair visit, pair student, delegation = g); **…11/Jordan row identical to k's snapshot**. **STOP** otherwise.
- Note (code reading, `validateQrPresentation`; not rehearsed): validate itself does not check that the student is on the visit (it only checks the visit's school), so
  the visit typed in the UI must be the pair's visit; reserve-release would reject a mismatch later (`VISIT_MISMATCH`).

### j. Fresh driver verification on the pair's visit — `./cutover.sh j` (or the panel's "record driver verification" button)
`POST /v1/visits/<pair visit>/driver-verifications` (enhanced_verifier only), `Idempotency-Key`, body — the exact values
Teacher `EnhancedVerifierPanel.tsx` sends after a valid validate:
`{"driverPersonId":"delegate-pat-synthetic","approvedMethod":"staff_visual_id_check","authorizationRevision":<i.authorizationRevision = 1>,"evidenceReference":"synth-enhanced-verifier-panel"}`
→ **201**. **Verify:** newest `driver_verification` on the visit has `recorded_at >= visit_party.recorded_at`; …11 unchanged.
**STOP** otherwise. **The delegate journey ends here** (no reserve/commit/handoff live; see arrangement table).
- **`driverPersonId: "delegate-pat-synthetic"` is the Teacher UI constant and belongs to open NF-14 / decision 12**
  (OPEN_DECISIONS row 12: verified driver must equal the committed party or a linked authorized driver). **Do not
  change it** in the UI, the script or the demo; there is no contracted person mapping yet.

### l. Before/after counts — `./cutover.sh l` (allow-list = exact expected deltas, measured)
Diffs every table against `f-counts-*`; the rideguard_cloud deltas must equal the expected file **exactly** (extra,
missing or different → STOP); rideguard_edge must not change. Full run → `scripts/l-expected-deltas.txt` (measured,
rehearsal4); if `v` was not run → `scripts/l-expected-deltas-guardian-only.txt` (measured, rehearsal5).

| table (rideguard_cloud) | full A (k…k-handoff, v, g–j) | guardian only | written by |
|---|---|---|---|
| pickup_plan_change_request | +1 | +1 | k change request (cancelled, same row) |
| outbox_event | +1 | +1 | k cancel (`pickup-plan-change.cancelled`) |
| idempotency_record | +10 | +6 | k ×2, k-dv, k-release ×2, k-handoff, v, g, i, j |
| driver_verification | +2 | +1 | k-dv (…11), j (Riley visit) |
| release_reservation | +1 | +1 | k-release (guardian, committed) |
| audit_event | +5 | +3 | `driver_verification.recorded` ×2, `release.reserve`, `release.commit`, `visit_party.qr_validate_record` |
| vehicle_visit | +1 | 0 | v |
| visit_student | +1 | 0 | v |
| student_dismissal | +1 | 0 | v (Riley, `expected`) |
| delegation | +1 | 0 | g |
| delegation_claim | +1 | 0 | g |
| qr_presentation | +2 | 0 | h, i |
| visit_party | +1 | 0 | i (NEW row on the Riley visit) |
| every other table; all of rideguard_edge | 0 | 0 | incl. pickup_plan, signal_command |

Row updates (not visible in counts): dismissal `bbbb…221` → `release_authorized` v2; change request → cancelled v2;
Riley's claim → access approved. Must stay unchanged: …11/Jordan `visit_party` (checked in k-*, i, j), `vehicle_visit` …11.

### m. Rollback
- **Services (no approval needed for a failed cutover):** `./cutover.sh m` stops the p2109 trees (cwd-guarded,
  includes :3004) and restarts the five from `$OLD` with the same env/commands; verifies bind + health. The DB stays at
  0018 (e453dc0 tolerates 0018 — P2-099 proof).
- **DB (only after Chandra's approval):** `./cutover.sh m-db` only **prints** the commands: restore the step-b dumps into
  NEW databases `rideguard_{cloud,edge}_restore_p2109` on :5432, verify, repoint cloud-api. Never `initdb`, `DROP`,
  `pg_restore --clean` or anything over the demo cluster/DBs.

### n. Item 13 token cleanup — DRY RUN ONLY — `./cutover.sh n`
**apply requires Chandra approval of item 13** (docs/delivery/OPEN_DECISIONS.md row 13, unanswered).
```bash
cd /workspace/rideguard-wt-devops-p2109/services/cloud-api && \
env -u EDGE_DATABASE_URL PGOPTIONS='-c default_transaction_read_only=on' CLOUD_DB_DRIVER=pg \
  CLOUD_DATABASE_URL=postgresql://rideguard:rideguard@127.0.0.1:5432/rideguard_cloud \
  npx tsx src/scripts/strip-invitation-accept-token.ts
```
Read-only session forced (node-pg honors `PGOPTIONS`; proven on the throwaway). Expected today: matched 0 / 0.
`--apply` is not in cutover.sh.

## Open questions for Coordinator / Chandra
Answered: k first; no Q3 overwrite; v approved (2:32 PM CT); schoolDate 2026-09-25 OK; 60 s TTL note; NF-14 constant unchanged.
Still open:
1. Only **one** full handoff is possible without a seed (Jordan, guardian). Riley cannot hand off in Enhanced (no
   `authorized_driver`; seed-only). Accept "delegate journey ends at driver verification" for the demo?
2. `k-dv` is API-only (the Teacher panel cannot record a driver verification on the guardian path), and its
   `driverPersonId` `guardian-avery-synthetic` is a DevOps placeholder pending NF-14 / decision 12. OK?
3. The full run writes the rows in the l table (incl. a committed guardian reservation and Jordan →
   `release_authorized`), i.e. Jordan's dismissal is no longer `ready_for_pickup` after the cutover. Accept as demo state?
4. QR validate does not check that the delegation's student is on the visit (code reading) — raise with Backend/Security.
