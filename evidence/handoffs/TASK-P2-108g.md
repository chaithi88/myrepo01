# TASK-P2-108g — QA regression on main f5a52e12 (handoff)

- Role: QA. Branch `task/P2-108g-regression` (local only; not pushed/merged). Commit under test `f5a52e12`; negative control `27c4e6de`.
- Evidence: `evidence/test-runs/2026-10-30-p2-108g/SUMMARY.md` (per-item table, commands, DBs, CT times, paths).
- New QA tests: `tests/acceptance/p2-108g/nf18-two-session-journey.test.ts` (NF-18 cases G0,G1,A–E,G2), `tests/acceptance/p2-108g/run-inproc.sh` (items 4/5 runner).

## Outcome
All in-scope items green on f5a52e12: item 1 10/0; item 2 NF-18 8/0 (NC 27c4e6de 3/5 — discriminates); Backend P2-115b 69/0, p2-048b 60/0, p2-004 30/0 on sqljs/PGlite/pg; item 3 58/0/1 skipped (J4.19)/0; item 4 pg 121/0, sqljs 128/0 (delta 7 = sqljs-only p2-080); item 5 P2-014 45/0, p2-088q 33/0, handoff-r1-r2 21/0; item 6 10/0; item 7 teacher-web 285/0, parent-web 79/0, contracts 228/0 (validate and test).

## Findings / owners
1. NF-18 refusal code not contract-pinned: per-date refusal returns 409 ALREADY_CONSUMED; it is listed for commitReservation but not for authorizeHandoff/confirmPhysicalHandoff 409s and specs/13 INV-01 is still per-session. Owner: Architect/Coordinator (contract/spec update). QA asserted 409 + no writes + first release intact.
2. P2-088 race file `services/cloud-api/test/release-commit-race-p2-088.test.ts`: alone pg 7/0; third pg leg in a matrix 7 fail (uuid counter `gSeq` overflow to 0x100 across driver legs). Test-harness defect, not product. Owner: Backend, Low. Repro: `cd services/cloud-api && RG_QA_PG_ADMIN_URL=<throwaway> RG_P2088_DRIVERS=sqljs,pglite,pg node --import tsx --test test/release-commit-race-p2-088.test.ts`.
3. Box inode exhaustion (98%, then 96% after QA freed its own scratch tree) broke one run-p2091 npm ci (ENOSPC). Environment risk for all roles. Owner: DevOps/Coordinator (worktree cleanup decision is Chandra's).
4. QA harness slips (resolved, no product impact): p2-004 inherited CLOUD_DB_DRIVER=pg without URL; run-p2091 relative evidence path. Owner QA.

## OBS status
OBS-11 (= P2-108f c3) unchanged (validate read-only valid:true; Architect: clarification). OBS-12 fixed (all race losers 409 ALREADY_CONSUMED, 3 drivers). OBS-13 fixed on delegation commit (422 VALIDATION, no writes, 3 drivers); party-neutral non-uuid → 409 RESERVATION_UNKNOWN residual not independently probed.

## Demo / hygiene
Demo PIDs before = after: 5432=38233, 4000=287995, 5173=288100, 3002=288173, 3003=288174. PG-password scans CLEAN with positive controls; teardown clean; churn reverted; AGENTS.md/CLAUDE.md untouched. No approvals assumed; nothing awaiting action from QA.
