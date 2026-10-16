# TASK-P2-075 — no-wipe local demo refresh (DevOps)

**Serving:** `/workspace/rideguard-wt-devops-p2075` @ `549cb87` (main tip at start; contains P2-065/066/067/068/069/070). Branch `task/P2-075-demo-refresh`. Old serving worktree `/workspace/rideguard-wt-devops-p2063` @ 765a77b stopped (app processes only).
P2-073 (f3d39a9, sessionService races) was merging during the refresh; per Coordinator the refresh was **finished on 549cb87** and not restarted for 073. The preferred product tip after 073 merge differs only in sessionService race handling; a later refresh can pick it up.

Loopback only (127.0.0.1); localhost is not public. SIGNAL_ACTUATION_ENABLED=false. Synthetic data only. Not G1. SEC-004 open. RG-016 open.

## Backup / migrations
- JSON dump of rideguard_cloud + rideguard_edge before anything: `evidence/test-runs/2026-10-15-p2-075-demo-refresh/backup/` (manifest.json). Counts: `counts-before.json` / `counts-after.json`.
- `schema-check.json`: cloud has 0012–0016 (49 tables). Latest migration on tip is 0016; **no pending cloud migration, none applied.** Edge 0012/0015/0016 NOT applied (parked). Edge DB unchanged.
- Count deltas (cloud) are only the probe: pickup_plan_change_request 2→3, idempotency_record 10→12, outbox_event 3→4.

## Restart
node_modules copied from p2063 (lockfile unchanged; only teacher-web test script changed); built domain/api-client/device-adapters. Postgres pid 123222 kept running (no reset, no seed). New pids: cloud-api 186016 :4000 (pg) · edge 186027 :4100 (journal p2038 data, actuationEnabled false) · RCC 185902 :5173 · TeacherView 185990 :3002 · Parent 185977 :3003. All 200. Logs in `logs/`. See `serving.txt`.

## Health
cloud `/health` persistence pg; edge actuationEnabled false, signalActuationEnabled false; :5173/:3002/:3003 200. `/v1/me` userOakRcc identical to P2-063 capture.

## Cancel probe (request 42ae57b1-0c04-41f0-821a-354946d461e2, Avery …3306, student …4404, 2026-10-19 → bus)
Create 201 pending_school_review v1. Casey 403 PERMISSION_DENIED; Pine 403 CROSS_SCHOOL_DENIED; rcc_operator 403 ROLE_DENIED; stale v2 409 STALE_VERSION; no key 400 IDEMPOTENCY_KEY_MISSING; own cancel **200** cancelled v2; replay same key 200; new key 409 ALREADY_DECIDED. DB: disposition cancelled, version 2 (`probes/db-cr-after-cancel.json`). Live plan unchanged: `pickup_plan` rows byte-identical before/after; API plan equal (null for date). **PASS.**

## Parent UI (`ui/ui-result.json`)
- Request loop **GONE**: 2 GETs on pickup plan panel load (`/v1/pickup-plans?schoolDate=…` + `/change-requests`) over ~5 s; whole session 2. (P2-063: 668.) **PASS.**
- Dates: human school-tz display works ("Mon, Oct 19, 2026", "Oct 15, 2026, 9:06 PM CDT"). **Default school date still 2026-09-17** (`apps/parent-web/src/api/demoActors.ts` seedSchoolDate) — not fixed by 068/069.
- Screenshot: `ui/parent-ui-pickup-plan-cancelled.png` (Cancelled + cancel note, no cancel button).

## Teacher /pickup Hold visibility (`ui/teacher-result.json`, `ui/teacher-pickup-hold-visibility.png`)
Read-only, as Oak RCC/Pickup on shared active session bbbb2222…: panel "Active holds (visibility only)" renders, empty state "No active holds on this board" (shared session has 0 held rows). No hold created; shared session not closed. Panel present = PASS; held-row rendering not exercised (would require mutating shared session).

## Defects (not fixed)
1. Parent default school date hard-coded 2026-09-17. Fix: default to today in school tz, keep seed date as option.
2. API still returns Postgres DATE/timestamp fields via Date.toString (e.g. `createdAt: "Thu Oct 15 2026 21…"` on create/cancel responses). Fix: normalise in pg row mappers (ISO for timestamps, YYYY-MM-DD for DATE).
3. Teacher session picker shows `2026-10-09T05:00:00.000Z` instead of school date (DATE parsed to UTC midnight-CT). Same root cause as 2; fix: pg type parser for DATE (oid 1082) returning string.
4. Probe tooling: my first DB query used `change_request_id`; column is `id` (fixed in evidence).
