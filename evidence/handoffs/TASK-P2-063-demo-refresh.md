# TASK-P2-063 — no-wipe local demo refresh (DevOps)

**Serving:** `/workspace/rideguard-wt-devops-p2063` @ `765a77b1a430420e761bdbbe7bdcc6ec66f03806` (main tip at start; board commit after P2-062 merge 2ad3636). Product tree (`services apps packages database infra/tcp-postgres`) is byte-identical to `af41ae3` (P2-061b). Loopback only (127.0.0.1); localhost is not public. SIGNAL_ACTUATION_ENABLED=false. Synthetic data only. Not G1 (simulated-only). SEC-004 open. RG-016 open.

## Pre-state found (important)
The box had been restored from a snapshot (files dated 2026-10-12 20:58): **no demo process was running**, Postgres had last been up 2026-10-09 14:45 CT and had stopped uncleanly, every `node_modules` was missing, and the empty cluster subdirectories (pg_notify, pg_stat, pg_tblspc, pg_snapshots, pg_serial, pg_commit_ts, pg_dynshmem, pg_replslot, pg_twophase, pg_logical/{snapshots,mappings}) were absent.
Recovery (data preserved, no reset): (1) raw tarball of the whole data dir first → `/workspace/rideguard-p2063-raw-backup/tcp-postgres-data-precrash-20261015T1855.tgz` (outside git, 13 MB); (2) recreated only those empty dirs, `chmod 700` cluster, removed stale postmaster.pid (pid 1596321 not alive); (3) `npm run start` (no --reset) → crash recovery clean ("redo done", ready). Postgres pid 123222.
Cloud row total after recovery = 72, identical per table to P2-046 `counts-final.json`.

## Backup
Logical JSON dump (node-pg) of rideguard_cloud + rideguard_edge before any SQL: `evidence/test-runs/2026-10-15-p2-063-demo-refresh/backup/` (manifest.json). Plus raw tarball above.

## Migrations (all reviewed: additive only — IF NOT EXISTS, nullable ADD COLUMN, new tables/indexes; nothing destructive)
| DB | applied | tables before→after | rows before→after |
|---|---|---|---|
| rideguard_cloud | 0015 (hold detail cols), 0016 (visit_party) | 48→49 | 72→72 |
| rideguard_edge | 0013, 0014 (authorized) | 43→47 | 0→0 |
Each file in a single transaction via `scripts/pgtool.cjs apply`; second pass a no-op (idempotent). See `migration-log.txt`, `schema-check-{before,after}.json`, `counts-{before,after}.json`.
- Edge still lacks 0012, 0015, 0016 (not authorized for edge this task; edge runtime does not use rideguard_edge — parity only). Proposed: apply additively in a later authorized pass.
- `rg_lock_probe` (cloud): left alone, noted only.

## Restart (all 127.0.0.1)
cloud-api 125991 :4000 (pg) · edge 125992 :4100 (journal `/workspace/rideguard-wt-devops-p2038/services/edge/data`, actuationEnabled false) · RCC 125948 :5173 · TeacherView 126029 :3002 · Parent 126028 :3003 · Postgres 123222 :5432. All HTTP 200. Seed not run (sticky tenant). Logs `/tmp/p2063/*.log`. See `serving.txt`.

## Guardian cancel re-probe — PASS
Request `4360abf6-fa70-4563-8c25-61619111946d` (guardian Avery …3306, student …4404, schoolDate 2026-10-16, →bus). Create 201 pending. Casey 403 PERMISSION_DENIED; Pine (other school) 403 CROSS_SCHOOL_DENIED; rcc_operator 403 ROLE_DENIED; stale expectedVersion 2 → 409 STALE_VERSION; no Idempotency-Key 400; own cancel v1 + key → **200 cancelled v2**; replay same key 200; new key 409 ALREADY_DECIDED. Unauthorized/stale calls left it pending (own cancel then succeeded at expectedVersion 1). Persisted: disposition cancelled, version 2 (`probes/db-cr-after-cancel.json`). Live plan unchanged: DB `pickup_plan` rows byte-identical before/after; API plan equal (plan null for that date). Note: intermediate DB snapshots failed (wrong column name in my query) and were discarded; the API codes are the evidence for those steps.
Parent UI :3003: `ui/parent-ui-pickup-plan-cancelled.png` shows "Cancelled" with the cancel note, no cancel button (`ui/ui-result.json`).

## Smoke
cloud /health persistence pg; edge actuationEnabled false; GET /v1/me userOakRcc and cover …33a6 identical to P2-046. Shared session not touched; no session closed.

## Defects (not implemented)
1. Parent pickup-plan panel request loop persists: 668 calls to /v1/pickup-plans in one load. Fix: stabilise effect deps (memoise fetch fn / guard on studentId+date) in parent-web pickup plan panel.
2. Parent UI renders requested/decided times as JS `Date.toString()` — same Postgres Date-vs-ISO root cause as P2-040/P2-046. Fix: normalise timestamp columns to ISO in the pg store mapper.
3. Ops: snapshot restore drops empty PG dirs + node_modules; Postgres won't start. Fix: have `infra/tcp-postgres/start.mjs` recreate the standard empty cluster dirs and chmod 0700 before pg_ctl start; document in LOCAL_DEMO.md.
4. Edge DB lacks 0012/0015/0016 (see above).

Chandra: none.
