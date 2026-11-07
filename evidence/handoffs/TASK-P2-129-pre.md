# P2-129-pre — migration 0019 read-only preparation

Observed Nov 7, 2026, 3:28 PM CST (America/Chicago). Local synthetic demo only.

## Input / scope / ownership
Actual base main `585d3e169efe22cb536d63b60f7406895621b483`, exactly the reported `585d3e16`; no main movement at verification. Branch `task/P2-129-pre`; isolated non-serving worktree `/workspace/rideguard-wt-devops-p2129-pre`. Existing local dependency exception applies: evidence depends on this computer's demo, no cloud repo/clone/push. AGENTS reread; required README/specs 01/02/03/05/06/12/13/14 already read in this executor context at docs/source-package/specs. No product or migration edits. Requirement focus: decision 15 session accounting, security/operations specs 12–14, P2-123d preflight. No authorization to migrate is claimed.

## Inspection before execution
Read `database/migrations/0019_p2_123d_session_release_recovery.sql`: partial unique index `dismissal_session_one_operational_date` on `(school_id, school_date)` WHERE status IN ('active','reopened'); two nullable columns `release_reservation.invalidated_release_commit_id UUID` and `invalidated_at TIMESTAMPTZ`. Migration was NOT executed.
Read `evidence/test-runs/2026-11-07-P2-123d/DEMO-PREFLIGHT-PENDING.sql`: only a SELECT/GROUP BY/HAVING count(*) duplicate check; no DDL, mutation or side-effect function. This SELECT was embedded unchanged in cloud-readonly.sql. Additional SQL is SELECT-only session counts, duplicate row identifiers, intended column-name collisions and named-index metadata; edge query only information_schema.tables. No procedural/custom functions or advisory locks.

## Exact commands / read-only proofs
Existing synthetic DB credentials used without printing them. No credential file copied or committed.
```sh
export PGOPTIONS='-c default_transaction_read_only=on'
E=evidence/test-runs/2026-11-07-p2-129-pre
/usr/lib/postgresql/18/bin/psql -X -h 127.0.0.1 -U rideguard -d rideguard_cloud -v ON_ERROR_STOP=1 -f "$E/cloud-readonly.sql" > "$E/cloud-result.txt"
/usr/lib/postgresql/18/bin/psql -X -h 127.0.0.1 -U rideguard -d rideguard_edge -v ON_ERROR_STOP=1 -f "$E/edge-readonly.sql" > "$E/edge-result.txt"
```
Each script uses `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SHOW transaction_read_only; SHOW transaction_isolation;` followed by inspected reads and COMMIT. Both sessions proved read_only=on / repeatable read. Exit 0 both. COMMIT closes a read-only transaction, not a data mutation.

## Results
- Duplicate active/reopened school/date groups: **0**. Duplicate row-ID result: **empty**. No stop-condition triggered; no repair/auto-close attempted.
- dismissal_session by status: active **1**, closed **1**; reopened **0**, all other statuses **0** (only active/closed appear in GROUP BY). Total **2**.
- Actual migration column-name collisions: `invalidated_release_commit_id` **absent**; `invalidated_at` **absent**. Neither name collides.
- Named target index `dismissal_session_one_operational_date`: **absent**. This is schema evidence, not migration approval/application.
- Edge `public.dismissal_session`: **exists, BASE TABLE**. Thus the index has a table target if a separately approved parity action is ever considered. Metadata existence alone does not establish full 0019 compatibility or authority to migrate edge; no edge duplicate/data/column preflight performed. Edge runtime remains NDJSON per P2-072; older 0012/0015/0016 parity remains deferred.

## Live unchanged / health
PG 38233 still resolves to p2089's embedded-postgres binary; no touching install, dedicated tools or data directory. Six app cwd paths remain p2109f-serve, whose HEAD was verified `ff0554ab2459158b899df3fd97d082253296640e`. App PIDs 440128/440274/440227/440303/440305/440304 and PG listener identical before/after (diff exit 0), all seven listeners 127.0.0.1 only. Allowlisted process evidence confirms all six apps SIGNAL_ACTUATION_ENABLED=false and demo helpers unset.
GET :4000/health -> ok / pg; GET :4100/health -> ok / actuationEnabled=false / signalActuationEnabled=false. GET UI roots :5173/:3002/:3003/:3004 -> HTTP 200. No claims/delegation reads, journeys, sessions, migrations, DDL, direct writes, seeds, resets, cleanup, app/PG restart or QR helpers. Query safety rests on explicit read-only controls and inspected SELECTs; not a global guarantee against independent concurrent agents' writes. No post-apply workflow tests run because no apply occurred.

## Files / readiness / next owner / rollback
Only this evidence directory and `evidence/handoffs/TASK-P2-129-pre.md` changed. SQL/results, live listener snapshots, allowlisted process snapshot and health artifacts are here. No interfaces/migrations modified. Preflight complete at this snapshot; Coordinator can review before separately authorizing any backup/migration/refresh. Re-run preflight immediately before any eventual migration because live state may change. No DB rollback required (no writes), m-db rollback remains print-only. Evidence-only commit may be reverted via a new commit if needed. No production/G1/readiness claim.
