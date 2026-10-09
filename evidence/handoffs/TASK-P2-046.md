# Handoff — TASK-P2-046 loopback demo refresh

**Owner:** RG DevOps
**Branch:** `task/P2-046-devops-demo-refresh` (local, not pushed)
**Checkout:** `/workspace/rideguard-wt-devops-p2046`
**Serving commit (process start 2026-10-09 13:11 CT):** `25dd2280196bb62319e65a6d94e19a5775d06c1b`, main tip at measure. Product tree identical to verified `4606f78`; 4606f78..25dd228 is evidence/tests only.
**Not claimed:** G1. **SEC-004, RG-016 stay open.** Loopback only, actuation false, synthetic data, no external messaging.

Details: `evidence/test-runs/2026-10-09-p2-046-demo-refresh/NOTES.md`. Codes: `probe-summary.md`. Counts: `counts-table.md`.

## Summary

| Item | Result |
|---|---|
| Backup | `evidence/test-runs/2026-10-09-p2-046-demo-refresh/backup/` (cloud + edge JSON, before any SQL) |
| Migrations | 0013 + 0014 applied to `rideguard_cloud` only. Additive, idempotent (re-applied). Existing counts unchanged. 4 new empty tables, 4 nullable columns. Edge untouched. |
| Migrate path | `infra/tcp-postgres/migrate.mjs` already globs 0013/0014. Not changed. Legacy psql script stale (flagged). |
| Restart | cloud-api 2386588 :4000 (pg), edge 2386594 :4100, RCC 2386562 :5173, Teacher 2386638 :3002, **Parent 2386632 :3003**. All 127.0.0.1. Postgres 1596321 not restarted. |
| Guardian cancel | create 201 pending, then Casey 403 PERMISSION_DENIED, Pine 404 NOT_FOUND, rcc 403 ROLE_DENIED, stale 409 STALE_VERSION, own cancel **200 cancelled** v2, replay 200, re-cancel 409 ALREADY_DECIDED |
| Live plan | before and after `plan: null` for 2026-10-09; `pickup_plan` rows identical (car v1) |
| Persisted | GET and DB `cancelled` v2; request `779c7582-7d1b-4a21-ad05-2ab5f4cea7ac` left in place |
| Parent UI | Verified. `ui/parent-ui-pickup-plan-cancelled.png` shows Cancelled chip and cancel note |
| Hold w/ responsibleStaffId | **200** (was 500) |
| Close w/ named staff | **200** on a throwaway session (was 500); shared session untouched |
| CSV import | validate 201 / preview 200 / commit 200 (noop). Student-create boolean path not exercised on live DB |
| /v1/me userOakRcc | unchanged (`rcc_operator, pickup_staff`, v1) |
| Edge | `actuationEnabled: false` |
| Pre-0014 approvals | 0 |

## Parent UI repro

`http://127.0.0.1:3003/`, then Sign in as Avery (default) with API mode cloud. Set School date to 2026-10-09, click Apply date, open the Pickup plan tab, choose child Jordan Quinn. Change request history shows "→ bus · Cancelled".

## Defects (not implemented)

1. PickupPlanPanel `useCallback` deps include a per-render `children` array, so an infinite `GET /v1/pickup-plans` loop runs. Fix: memoize. (UI, P2)
2. pg `Date` values serialized via `String()`, so createdAt/decidedAt are not ISO and session schoolDate is a timestamp. Fix: ISO helper or pg type parsers. (Backend, P3)
3. Parent default schoolDate is a stale fallback 2026-09-17. Fix: use Chicago today or the server's schoolDate. (UI, P3)
4. `infra/scripts/postgres-migrate-tcp.sh` lists only 0001/0002. (DevOps, P3)

## Chandra

None. Migrations were additive.
