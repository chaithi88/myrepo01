# TASK-P2-089 — demo refresh to e453dc0 + cloud 0017 (DevOps)

**Serving:** `/workspace/rideguard-wt-devops-p2089` @ `e453dc0` (branch `task/P2-089-demo-refresh`; main tip at task start 26cf35b, now 5c11eab after P2-085u merged during the run — not picked up). Old worktree p2075 @ 549cb87: app processes stopped only. Postgres pid 123222 kept (no reset/seed/wipe). Loopback only. SIGNAL_ACTUATION_ENABLED=false. Synthetic only. RG-016 / SEC-004 open. Evidence: `evidence/test-runs/2026-10-16-p2-089-demo-refresh/`.

## Step 0 — teacher-web integration-live rows (nothing deleted)
No rows found. Cloud row counts before P2-089 were identical (all 49 tables) to P2-075 `counts-after.json` (2026-10-15 21:08 CT). The newest created_at in every table with that column is ≤ 2026-10-15 21:06:52 CT (the P2-075 cancel probe); 0 rows after 21:10 CT. visit_party 0, outbox 4, idempotency 12, sessions 2 (bbbb…01 active, 5486…d closed 2026-10-09). The P2-085 live-test run left no trace in rideguard_cloud.

## Step 1 — backup
No pg_dump in embedded-postgres bundle (only initdb/pg_ctl/postgres). Installed PGDG `postgresql-client-18` (18.6) **on the box only** (server 18.4, same major).
- `/workspace/rideguard-backups/2026-10-16-p2-089/rideguard_cloud.dump` sha256 `9b12e2c2f64060fc143aa4f5eeadd980702f57a359e0a44209e3f52f283afcde`
- `/workspace/rideguard-backups/2026-10-16-p2-089/rideguard_edge.dump` sha256 `7f4ba4ef4715469fb67cbc269788f5b9165598877d6d8c738ac1a2a241af7666`
- pg_restore → `p2089_scratch_cloud` / `p2089_scratch_edge`: all table counts match (`counts-restored-*.txt`). Scratch DBs left in place (not dropped).

## Step 2 — 0017 dry-run (scratch)
SQL is two `ALTER TABLE visit_party ADD COLUMN IF NOT EXISTS` (actor_role TEXT, source TEXT), nullable, no default. No DROP / ALTER TYPE / DELETE / TRUNCATE / RENAME / NOT NULL. Applied twice (idempotent, second = skip notices). Counts preserved.

## Step 3 — applied 0017 to demo rideguard_cloud
`psql -1 -v ON_ERROR_STOP=1 -f 0017…` → ALTER TABLE ×2. Counts unchanged. Edge 0012/0015/0016 NOT applied; edge DB unchanged throughout. No migration-tracking table exists (applied by file).

## Step 4 — restart
node_modules copied from p2075 (lockfile identical; only teacher-web test script changed); built domain/api-client/device-adapters. PIDs: cloud-api 504515 :4000 (pg) · edge 504498 :4100 (EDGE_DATA_DIR p2038, actuationEnabled false) · RCC 504459 :5173 · TeacherView 504533 :3002 · Parent 504566 :3003. All 127.0.0.1. `serving.txt`.
Flags: no env flag exists for QR-bypass / delegate-without-QR in e453dc0 (only CLAIMS_RATE_LIMIT_DISABLED, unset). Delegates remain QR-validate only (code); P2-088 not in e453dc0 (board: blocked_until_wave_complete).

## Step 5 — smoke
- Health: cloud 200 persistence pg; edge 200 actuationEnabled/signalActuationEnabled false; 5173/3002/3003 200.
- Journey (read): /v1/me, /v1/parent/today, session snapshot, sessions list → 200.
- Cancel probe (CR 20a81b76…, Avery, student …4404, 2026-10-20 → bus): create 201 v1; Casey 403 PERMISSION_DENIED; Pine (Oak header) 403 CROSS_SCHOOL_DENIED (Pine header → 404); rcc 403 ROLE_DENIED; stale 409; no key 400; own 200 cancelled v2; replay 200; new key 409 ALREADY_DECIDED; live plan unchanged. **PASS**.
- Arrival (visit bbbb…11): guardians list 200; classroom_staff 403, guardian self 403, restricted Casey 409 PICKUP_RESTRICTED, extra field 422; pickup_staff confirm Avery 200 created:true, actorRole pickup_staff, source checkpoint_confirm, all 5 authority flags false; duplicate 200 created:false. vehicle_visit + student_dismissal byte-identical. **PASS**. Note: demo now has 1 guardian visit_party row on the shared visit (unlocks c1 family-match for Avery/…4404 on that visit).
- Counts (cloud) before→after: audit_event 3→4, idempotency_record 12→14, outbox_event 4→5, pickup_plan_change_request 3→4, visit_party 0→1; all else equal. Edge all equal.

## Defects (not fixed)
1. Non-UUID path id (`/v1/pickup-plan-change-requests/null/cancel`) → 500 INTERNAL on pg instead of 404/422 (my probe bug surfaced it; `probes/invalid-id-run/`).
2. Carried: Parent default school date hard-coded 2026-09-17; pg Date.toString in responses; teacher session picker UTC date.
