# P2-109 RideGuard demo cutover — e453dc0 → main 66775d3 (PREP ONLY, not executed)

Prepared 2026-10-30 (CT) by RG DevOps. **Nothing in this file has been run against the live demo except the
read-only steps `a` and `d-plan`.** Steps `k g h i j l n` were rehearsed end-to-end on a throwaway cloud-api
(127.0.0.1:4910, built from this worktree) + throwaway DB (`:55432/p2109_rehearsal_cloud`, copy of the P2-092f
rehearsal cluster); see `rehearsal-run/`.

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

**Recommended order:** `a → b → (b-verify) → c → d-plan → d → e → f → k → g → h → i → j → l → n`.
`k` (guardian arrival) runs **before** the delegate steps because `i` (QR validate) overwrites Avery's
`visit_party` row on visit …11 with the delegate; after that, guardian arrival for Avery returns **409** by design.
(If `k` is run after `i`, the script expects 409 automatically.)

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

### k. Guardian journey smoke + arrival (run before g) — `./cutover.sh k`
1. `GET /v1/parent/today?schoolDate=<today>` as Avery → 200.
2. `POST /v1/pickup-plans/44444444-…404/change-requests` as Avery, `Idempotency-Key`, body
   `{"schoolDate":"<next weekday>","toMethod":"bus","reason":"P2-109 cutover smoke (cancel probe)"}` → 201,
   `changeRequest.disposition=pending_school_review`, version 1. **bus only** — car/walker within cutoff applies to the
   live plan immediately; never `forceCutoffClass`.
3. `POST /v1/pickup-plan-change-requests/<changeRequestId>/cancel` as Avery, new key, `{"expectedVersion":1,"reason":"…"}` → 200; same key replay → 200.
4. `GET /v1/visits/bbbb…211/students/44444444-…404/guardians` as Oak Pickup Staff → 200 (read-only).
5. `POST /v1/visits/bbbb…211/guardian-arrival` as Oak Pickup Staff, `{"studentId":"4444…404","guardianUserId":"3333…3306"}`
   (no Idempotency-Key in the contract) → 200 `created:false` (Avery already recorded) — or 409 if a delegate is the party.
- **STOP** on any other status. If step 2 passed but 3 failed, the pending bus request must be cancelled by hand (Avery, step 3 body).

### g. Fresh delegation as Avery — `./cutover.sh g`
`POST /v1/delegations` (guardian only), `Idempotency-Key`, body
`{"studentId":"4444…404","schoolDate":"<today CT>","windowStart":"<now-5m UTC>","windowEnd":"<now+6h UTC>","delegateName":"Pat Synthetic","delegateContact":"pat.synthetic@example.invalid","consentAcknowledged":true}`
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
- **UI (demo path):** Teacher `http://127.0.0.1:3002` as Oak Enhanced Verifier → Enhanced verifier panel → visit
  bbbb…211 → type the token shown on the delegate pass (delegate-web auto-renews; type it within 60 s).
- **API:** `./cutover.sh i` re-mints, then immediately `POST /v1/qr-presentations/validate` as …3305 with
  `Idempotency-Key`, body `{"opaqueToken":"<from $SEC>","visitId":"bbbb2222-2222-4222-8222-222222222211"}`.
- **Verify:** 200 `valid:true`, `consumed:false`, `authorizationRevision:1`, `delegationId` = g's; read-only
  `visit_party` (visit …11, Jordan) now `guardian_user_id NULL, delegation_id=<g>`. **STOP** otherwise.

### j. Fresh driver verification — `./cutover.sh j` (or the panel's "record driver verification" button)
`POST /v1/visits/bbbb…211/driver-verifications` (enhanced_verifier only), `Idempotency-Key`, body — the exact values
Teacher `EnhancedVerifierPanel.tsx` sends after a valid validate:
`{"driverPersonId":"delegate-pat-synthetic","approvedMethod":"staff_visual_id_check","authorizationRevision":<i.authorizationRevision = 1>,"evidenceReference":"synth-enhanced-verifier-panel"}`
→ **201**. **Verify:** newest `driver_verification` on the visit has `recorded_at >= visit_party.recorded_at`.
**STOP** otherwise.

### l. Before/after counts — `./cutover.sh l`
Diffs against `f-counts-*`. Expected for one clean k+g..j run: `audit_event +2, delegation +1, delegation_claim +1,
driver_verification +1, idempotency_record +5, outbox_event +1, pickup_plan_change_request +1, qr_presentation +2`
(rehearsal showed idempotency +6 / change requests +2 because an aborted first k run left one pending bus request)
(visit_party count unchanged — row overwritten). **STOP** if `release_reservation`, `student_dismissal`,
`pickup_plan`, `signal_command`, `vehicle_visit` or any table outside the allow-list changed, or any edge delta.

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
1. Order: k before the delegate steps (recommended), or accept the 409 on arrival after i?
2. The delegate validate on visit …11 replaces Avery's guardian party row (decision item 1 still open) — OK for the demo?
3. Steps g–j write to the demo DB (delegation, claim, approve, presentations, validate, driver verification); k writes a
   bus change request + cancel. Accept those as demo data?
4. Driver verification `driverPersonId` `delegate-pat-synthetic` is a UI constant; no contracted person mapping.
5. 60 s pass TTL: manual entry must be quick (the pass auto-renews in delegate-web).
