# P2-109 RideGuard demo cutover — e453dc0 → main 66775d3 (PREP ONLY, not executed)

Prepared 2026-10-30 (CT) by RG DevOps. **Nothing in this file has been run against the live demo except the
read-only steps `a`, `d-plan` and `p`.** Rev 2 (2026-10-30 ~14:30 CDT, after the Coordinator's answers): steps
`k p v g h i j x l` were rehearsed on a throwaway cloud-api (127.0.0.1:4910, this worktree) + a fresh throwaway DB
copy (`:55432/p2109_rehearsal2_cloud`); see `rehearsal2-run/`. (Rev 1 rehearsal on `p2109_rehearsal_cloud`, which
ran the delegate on …11, is kept in `rehearsal-run/` for history only.)

> **Live demo today: no second eligible visit exists, so the live run STOPs at `p` (before g/i).** See "Delegate
> journey visit" below. Coordinator decides whether to use option `v`.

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

**Order (Coordinator decision 2026-10-30):** `a → b → (b-verify) → c → d-plan → d → e → f → k → p → [v] → g → h → i → j → l → n`.
- `k` (guardian journey + arrival on the Enhanced visit …11) runs **first**.
- **No Q3 overwrite:** the delegate journey `g–j` must use a **different** visit/student than k's …11/Jordan, through
  normal API routes only (no direct DB writes, no new seeds). `p` finds that pair read-only and pins it in
  `cutover-run/p-pair.txt`; `g/h/i/j` refuse without it, and `i` refuses visit …11 outright and re-checks after the
  validate that the …11/Jordan `visit_party` row is byte-identical to k's snapshot (`k-party-11-after.txt`).
- `[v]` is an **option for Coordinator only** (see below); it refuses unless `RG_P2109_VISIT_OPTION_APPROVED=1`.
- `x` is rehearsal-only (handoff probe); runbook §7b forbids reserve/commit/handoff in the demo.

## Delegate journey visit (second visit/student) — finding and STOP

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

### Option v (flagged for Coordinator, NOT chosen by DevOps)
`POST /v1/visits` as Oak RCC Operator `…3301` (rcc_operator; normal RCC route, not a seed), Idempotency-Key, body
`{"sessionId":"bbbb2222-…201","laneId":"L1","vehicleId":"66666666-6666-4666-8666-666666666601","studentIds":["44444444-…405"],"queueImmediately":true}`
→ 201, visit `queued` v2. Writes to the demo DB: `vehicle_visit +1`, `visit_student +1`, `student_dismissal +1`
(Riley, `expected`), `idempotency_record +1` (no audit/outbox). Caveats: the RCC UI's "queue synthetic visit" button
(`useLiveWorkspace.ts` `queueSyntheticVisit`) always creates a visit for **Alice** (no guardian), so Riley's visit is an
API call, not the UI button; it adds a second queued visit and a Riley dismissal to the RCC/Teacher demo views.
Run as `RG_P2109_VISIT_OPTION_APPROVED=1 ./cutover.sh v` only after Coordinator says so; then `p`'s pair is the new visit.

### Rehearsal2 results (`rehearsal2-run/`, 2026-10-30 14:26–14:27 CDT, :4910 → :55432/p2109_rehearsal2_cloud)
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

### p. Second visit/student (read-only) — `./cutover.sh p`
Runs `scripts/second-pair.sql` read-only; pins the first eligible pair `visit|student|session|school_date` in
`p-pair.txt`, or **STOPs** with what is missing (live demo today: STOP). g/h/i/j use only the pinned pair.

### g. Fresh delegation as Avery for the pair's student — `./cutover.sh g`
`POST /v1/delegations` (guardian only), `Idempotency-Key`, body
`{"studentId":"<pair student, e.g. Riley …405>","schoolDate":"<pair session school_date, 2026-09-25>","windowStart":"<now-5m UTC>","windowEnd":"<now+6h UTC>","delegateName":"Pat Synthetic","delegateContact":"pat.synthetic@example.invalid","consentAcknowledged":true}`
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
**STOP** otherwise.
- **`driverPersonId: "delegate-pat-synthetic"` is the Teacher UI constant and belongs to open NF-14 / decision 12**
  (OPEN_DECISIONS row 12: verified driver must equal the committed party or a linked authorized driver). **Do not
  change it** in the UI, the script or the demo; there is no contracted person mapping yet.

### l. Before/after counts — `./cutover.sh l` (allow-list = exact expected deltas)
Diffs every table against `f-counts-*` and requires the rideguard_cloud deltas to equal one expected file **exactly**
(any extra table, missing table or different number → STOP); rideguard_edge must not change at all.
Derived from rehearsal2 (one clean run per step; replays add nothing; reads add nothing).

| table (rideguard_cloud) | k only — live today (`l-expected-deltas.txt`) | k + g..j on an existing pair (`-pair.txt`) | k + v + g..j (`-with-v.txt`, measured) | written by |
|---|---|---|---|---|
| pickup_plan_change_request | +1 | +1 | +1 | k change request (then cancelled, same row) |
| outbox_event | +1 | +1 | +1 | k cancel (`pickup-plan-change.cancelled`) |
| idempotency_record | +2 | +5 | +6 | k request, k cancel, (v), g, i, j |
| vehicle_visit | 0 | 0 | +1 | v |
| visit_student | 0 | 0 | +1 | v |
| student_dismissal | 0 | 0 | +1 | v (Riley, `expected`) |
| delegation | 0 | +1 | +1 | g |
| delegation_claim | 0 | +1 | +1 | g (approve-access updates it) |
| qr_presentation | 0 | +2 | +2 | h mint, i re-mint |
| visit_party | 0 | +1 | +1 | i — NEW row on the pair visit; …11 row unchanged |
| audit_event | 0 | +2 | +2 | i `visit_party.qr_validate_record`, j `driver_verification.recorded` |
| driver_verification | 0 | +1 | +1 | j |
| every other table, all of rideguard_edge | 0 | 0 | 0 | — (incl. release_reservation, pickup_plan, signal_command) |

The `-pair` column is the measured `-with-v` run minus v's four rows (no live/rehearsal DB has a natural second pair to
measure directly). k's arrival (200 `created:false`) and the cancel replay write nothing.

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
Answered 2026-10-30 (Coordinator): order k first then g–j; no Q3 overwrite (different visit); 60 s TTL note; NF-14 constant stays.
Still open:
1. **No second eligible visit on the live demo.** Approve option `v` (POST /v1/visits as RCC operator for Riley, writes
   vehicle_visit/visit_student/student_dismissal + idem), or skip the delegate journey (live run stops at `p`)?
2. If v is approved: the delegation's `schoolDate` is the session date 2026-09-25 (matches the session, needed for
   reserve); the Parent UI defaults to today. OK for the demo, or should g use today's date (validate does not check it)?
3. A full Enhanced handoff for Riley is impossible without a seed (no `authorized_driver`, no API). The demo remains
   validate + driver verification only (runbook §7b) — confirm.
4. k writes a bus change request + cancel (+2 idem, +1 outbox); g–j (if run) write the rows in the l table. Accept as demo data?
5. Coordinator's "Enhanced on visit …11" in k was implemented as the guardian arrival on the Enhanced visit …11; k does
   **not** record a driver verification on …11 (the Teacher panel only enables it after a valid validate). Say if a
   guardian-path driver verification on …11 is wanted.
6. Validate does not check that the delegation's student is on the visit (only the visit's school) — possible
   backend defect to raise with Backend/Security (it would record a party for a student not on the visit).
