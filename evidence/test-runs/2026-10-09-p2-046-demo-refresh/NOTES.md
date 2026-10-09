# P2-046 loopback demo refresh — 2026-10-09 CT

Synthetic data, loopback only, no tunnel, `SIGNAL_ACTUATION_ENABLED=false`. No `--force`, `--reset`, or `seed --force`. Sticky tenant kept. No product code changed. G1 not claimed. SEC-004 and RG-016 stay open.

## Measured before

- Repo main tip: `25dd2280196bb62319e65a6d94e19a5775d06c1b` (merge of P2-045 QA evidence). `git diff 4606f78..25dd228` touches only `evidence/` and `tests/`, so the product tree equals verified `4606f78`.
- Serving before: `/workspace/rideguard-wt-devops-p2040` (HEAD `26fccec`, product `eaf6884`). cloud-api 1761882, edge 1761881, RCC 1761840, TeacherView 1761904, all started 2026-10-08 07:02 CT. Postgres 1596321 (preserved cluster). :3003 not listening. See `before-restart.txt`.

## Backup (before any SQL)

`evidence/test-runs/2026-10-09-p2-046-demo-refresh/backup/`: JSON row dumps plus `_columns.json` for `rideguard_cloud` and `rideguard_edge` (node-pg; the box has no `pg_dump`). `manifest.json` at 2026-10-09 13:09:36 CT. Script: `scripts/pgtool.cjs backup`.

## Migrations 0013 / 0014 (rideguard_cloud only)

Read both files first. Non-comment lines have no DROP/TRUNCATE/DELETE/UPDATE/RENAME/ALTER COLUMN/SET NOT NULL. They only do `ADD COLUMN IF NOT EXISTS` (nullable) and `CREATE TABLE/INDEX IF NOT EXISTS`. NOT NULL columns exist only on the new, empty tables. Neither object existed before (`schema-check-before.json` = `[]`).

Applied 13:09:44 CT, one transaction per file, then re-applied to show idempotency. See `migration-log.txt` (sha256 recorded). Edge DB not touched (edge counts unchanged).

Result (`schema-check-after.json`): `exception_case.delegation_id`, `student_dismissal.held_responsible_staff_id`, `exception_secondary_approval.proposal_id` / `proposal_revision` (all nullable). New empty tables: `session_closure_report`, `exception_secondary_approval`, `visit_disassociation`, `exception_resolution_proposal`. Existing row counts unchanged (`counts-before.json` vs `counts-after.json`).

Migrate path: `infra/tcp-postgres/migrate.mjs` → `paths.mjs listAdditiveMigrations()` globs every `database/migrations/NNNN_*.sql` except 0001, so 0013/0014 are already on it. **No change made.** (`npm run migrate` was not used because it also applies to `rideguard_edge`.) Stale but unused: `infra/scripts/postgres-migrate-tcp.sh` (psql path) still lists only 0001/0002, and there is no `psql` on the box. Left alone and flagged for DevOps follow-up.

## Restart

Old app processes stopped with SIGTERM 13:10:50 CT. Ports closed. Postgres not touched. Note: a follow-up `pkill -f` sweep for leftover p2040 processes matched the operator's own shell. No product impact.

Started 13:11 CT from `/workspace/rideguard-wt-devops-p2046` @ `25dd228` (`npm install`, then build domain/api-client/device-adapters). See `serving.txt`.

| Service | Bind | PID | cwd |
|---|---|---|---|
| Postgres 18.4 | 127.0.0.1:5432 | 1596321 | preserved cluster (not restarted) |
| cloud-api (pg) | 127.0.0.1:4000 | 2386588 | services/cloud-api |
| edge | 127.0.0.1:4100 | 2386594 | services/edge; `EDGE_DATA_DIR` still p2038 journal |
| RCC | 127.0.0.1:5173 | 2386562 | apps/rcc |
| TeacherView | 127.0.0.1:3002 | 2386638 | apps/teacher-web |
| Parent web | 127.0.0.1:3003 | 2386632 | apps/parent-web (`NEXT_PUBLIC_CLOUD_API_URL=http://127.0.0.1:4000`, `NEXT_PUBLIC_API_MODE=cloud`) |

Health: cloud `persistence: pg`. Edge `actuationEnabled: false`, `signalActuationEnabled: false`. RCC, Teacher, and Parent HTTP 200.

## Cancel re-probe (real API-created request)

Guardian Avery `…3306`, student Jordan `…4404`, Oak school. The P2-040 `isActiveInterval` block is gone: the guardian GET plan returns 200.

- Live plan before: `GET /v1/pickup-plans/{Jordan}?schoolDate=2026-10-09` returned 200 `plan: null`. DB `pickup_plan`: both rows `car` v1, plan_date 2026-09-25 (`db-pickup-plan-before.json`).
- Create `POST /v1/pickup-plans/{Jordan}/change-requests` `toMethod=bus`: **201**, `pending_school_review` v1, id `779c7582-7d1b-4a21-ad05-2ab5f4cea7ac`. Policy note: live plan not mutated.
- Other guardian Casey `…3307` (same student, view_today only): **403 PERMISSION_DENIED**.
- Other-school guardian Pine `…3308`: **404 NOT_FOUND**.
- rcc_operator userOakRcc `…3301`: **403 ROLE_DENIED**.
- DB after the unauthorized attempts: still `pending_school_review` v1, cancel_reason null.
- Stale `expectedVersion: 2`: **409 STALE_VERSION**. (`expectedVersion: 0` gave 422 VALIDATION; no Idempotency-Key gave 400 IDEMPOTENCY_KEY_MISSING.)
- Avery cancels own, `Idempotency-Key` + `expectedVersion: 1`: **200**, `disposition: cancelled`, v2, cancelReason recorded, `plan: null`.
- Same-key replay: 200, same body. New key: **409 ALREADY_DECIDED**.
- Persisted: the GET list shows `cancelled` v2. DB row `cancelled` v2. idempotency_record response_status 200.
- Live plan after: GET 200 `plan: null`. `pickup_plan` rows byte-identical to before. **Unchanged.**
- The cancelled request is left in place for the UI.

## Parent UI

Captured with repo `playwright` driving the existing `/usr/bin/google-chrome` headless. No browser was installed. Script: `scripts/parent-ui-shot.mjs`.

- URL `http://127.0.0.1:3003/`. Sign-in panel: actor "Avery" (default `33333333-3333-4333-8333-333333333306|22222222-2222-4222-8222-222222222201`), API mode `cloud`, then **Sign in**. The client mints the documented local signed-synthetic HS256 token itself; no token handling is needed.
- Set **School date** to `2026-10-09` and click **Apply date**. The default is the stale fallback 2026-09-17.
- Tab **Pickup plan**, Child **Jordan Quinn**. "Change request history: 1 request · cancelled 1". The item reads `— → bus` with a **Cancelled** chip, reason, and "Cancel note: P2-046 guardian self-cancel". No cancel button is offered.
- Screenshot: `ui/parent-ui-pickup-plan-cancelled.png` (also `ui/parent-ui-today.png`). Verified by viewing the image.

## Smoke (Postgres)

Used a throwaway session created for this probe. The shared session `bbbb2222-…201` was not touched; it is still `active` v1.
- `POST /v1/sessions` (school_admin): 201 `54860825-d5bf-4a22-871d-52903884630d`. Start: 200.
- One synthetic dismissal for Riley inserted by SQL into that session (`dddd0460-0460-4460-8460-046000000046`, ready_for_pickup). No API creates a dismissal without the visit flow.
- Hold with `responsibleStaffId` = `…3333a6` as userOakRcc: **200** `held` v2, responsibleStaffId stored. This was the P1 500. Hold naming a guardian: 422 RESPONSIBLE_STAFF_INVALID.
- Close of the throwaway session (school_admin, held student with named staff): **200** `closed` v3. Immutable `session_closure_report` row written. This was the 500 path. The first attempt without `unresolvedCaseAcknowledgements` got 422 VALIDATION, which is the contract.
- CSV import: validate with an existing relationship row (SYN-OAK-J1/g-avery): **201** validated, 1 noop. This was the `permissions AS permissions_json` 500. Preview 200. Commit 200 committed (noop). The commit created no student, so the P2 boolean `active` insert was **not exercised** on the live DB, by choice: it would add a student to the shared roster.
- `GET /v1/me` userOakRcc: 200 `rcc_operator, pickup_staff`, membership v1. Identical to the pre-restart capture and P2-039. Cover `…3333a6`: `pickup_staff` v1, no exception_operator. Unchanged.
- cloud `/health` `{"ok":true,"persistence":"pg"}`. Edge `/health` `actuationEnabled:false`.

## Pre-0014 approvals

`exception_secondary_approval` did not exist before 0013 and has 0 rows (0 with null `proposal_id`). `exception_case` 0, proposals 0. **None on the demo.**

## Counts

See `counts-table.md`. Users 9, memberships 9, tenant 1, students 5, relationships 4, and pickup_plan 2 are unchanged. Probe additions: change_request +1 (cancelled), throwaway session +1 with lane, dismissal, closure report, import_job/row +1, and idempotency, audit, and outbox rows.

## Defects found (not fixed; proposed fixes)

1. **Parent web PickupPlanPanel render loop (P2, UI).** `apps/parent-web/src/components/PickupPlanPanel.tsx`: `children = snapshot?.children.filter(...) ?? []` is a new array every render. It is a dependency of `loadPlans` (`useCallback`), so the `useEffect(() => loadPlans(), [loadPlans])` effect refires on every render. It hammered `GET /v1/pickup-plans` about 490 times in about 3 s, and React logged "Maximum update depth exceeded". The page still renders the correct data. Fix: `useMemo` the `children` list keyed on `snapshot`, or drop `children` from the deps and read it through a ref. Add a test that counts listPickupPlans calls.
2. **Timestamp serialization on pg (P3, Backend).** `pickupPlanService.ts` lines ~125–128 (`String(row.created_at)` / `String(row.decided_at)`), and similarly import job `createdAt`/`validatedAt`, return `Fri Oct 09 2026 13:12:06 GMT-0500 (Central Daylight Time)` instead of ISO 8601 on the pg driver. Session `schoolDate` comes back as `2026-10-09T05:00:00.000Z` instead of `YYYY-MM-DD`. It comes from the same `Date`-object root as the P2-040 defect. Fix: a shared `toIso()` helper (`instanceof Date ? toISOString() : String`), plus a `DATE` → `YYYY-MM-DD` formatter, or pg type parsers for 1082/1184 in `pg-store.ts`.
3. **Parent web default school date (P3, UI).** `SEED_IDS.seedSchoolDate = '2026-09-17'` is used as the initial schoolDate, so the UI requests `/v1/parent/today?schoolDate=2026-09-17` instead of the server's today. Fix: initialize from `chicagoSchoolDate()` or adopt `schoolDate` from the first `/v1/parent/today` response when there is no env override.
4. **Stale psql migrate script (P3, DevOps).** `infra/scripts/postgres-migrate-tcp.sh` lists only 0001/0002. Fix: loop over `database/migrations/0*.sql` (skip 0001 handling as now), or remove it in favour of `infra/tcp-postgres/migrate.mjs`.
