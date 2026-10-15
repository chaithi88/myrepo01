# TASK-P2-062b — parent-enhanced harness visit_party / QR path (P2-059b align)

- **Worktree / branch:** `/workspace/rideguard-wt-qa-p2062`, `task/P2-062b-parent-enhanced-visit-party` (local only; no push).
- **Base tip (product under test):** `765a77b1a430420e761bdbbe7bdcc6ec66f03806` = main board tip after P2-062 merge (`2ad3636`). Same product as P2-062 tip `d703edd` / board `0e3320f` / product `af41ae3` (docs/board only after).
- **Rev-parse proof:** `logs/rev-parse.txt`.
- **Date:** 2026-10-15 CT. Synthetic / signed-synthetic only. Demo untouched (5432 / `rideguard_cloud` / 4000 / 4100 never written). **RG-016 and SEC-004 stay open. G1 not expanded.**
- **Scope:** `tests/acceptance/parent-enhanced/**` only. No product code changes.

## Root cause (from P2-062)

Five parent-enhanced reserves expected 200 / `STALE_EPOCH`, got 409 `VISIT_MISMATCH`. Helpers defaulted `visitId: IDS.visitOakEnhanced` (Jordan-only `visit_student`) for Riley grants, and skipped `visit_party` (P2-059b/c fail-closed family match). Backend `owner-reserve-rules-p2-059b` was already green — harness stale, not a Backend break.

## Helper change

Added `prepareEnhancedVisitBinding(h, opts)` in `tests/acceptance/parent-enhanced/helpers.ts`:

- Creates disposable `vehicle_visit` + `visit_student` for the named student on the Enhanced session.
- Optional `delegationId` → inserts `visit_party` (c2, same shape QR validate writes).
- Optional `guardianUserId` → inserts guardian `visit_party` (c1); used by T21 so family match survives consume and `ALREADY_CONSUMED` remains reachable (delegation c2 would fail family match first after consume).
- Omitting both party fields leaves no party → product still returns 409 `VISIT_MISMATCH`.

Wired into:

| leaf | binding |
|---|---|
| Happy path validate→reserve→commit | visit_student only, then QR validate writes c2 party |
| T21 second-consume | guardian party (c1) so second reserve reaches `ALREADY_CONSUMED` |
| T22 revoke-before-commit | delegation party (c2) |
| T23 commit-before-revoke | delegation party (c2) |
| T25 API STALE_EPOCH | delegation party (c2) so epoch check is reachable |

No product denial oracles deleted or softened. Seed `visitOakEnhanced` left Jordan-only.

## Before / after

| suite | driver | P2-062 (before) | P2-062b (after) |
|---|---|---|---|
| parent-enhanced (T17–T29 + priority) | sql.js | **19/24** (5× VISIT_MISMATCH) | **24/24** |
| parent-enhanced | TCP pg 127.0.0.1:55463 | **19/24** | **24/24** |

## Results (this tip)

| suite | driver | result | counts | log |
|---|---|---|---|---|
| parent-enhanced | sql.js | **PASS** | **24/24** | logs/R-parent-enhanced-sqljs.txt |
| parent-enhanced | TCP pg 127.0.0.1:55463 | **PASS** | **24/24** | logs/R-parent-enhanced-pg.txt |
| TCP-pg guard self-test | disposable pg | **PASS** | **10/10** | logs/G-tcp-pg-guard-selftest.txt |
| owner-reserve-rules-p2-059b (VISIT_MISMATCH proof) | sql.js | **PASS** | **14/14** incl. “without visit_party → VISIT_MISMATCH” | logs/proof-owner-reserve-rules-p2-059b-sqljs.txt |

## Proof VISIT_MISMATCH not weakened

- Backend suite leaf `VISIT_MISMATCH without visit_student or without visit_party (fail-closed family)` still **PASS** on this tip (14/14).
- Helper intentionally supports omitting party so a fixture without party still hits product 409.
- No changes under `services/` or `apps/`. Diff is tests-only (`logs/diff-stat.txt`).

## TCP Postgres disposable instance

- Binaries: PostgreSQL **18.4** embedded-postgres native from `/workspace/rideguard-wt-security-p2058s/infra/tcp-postgres/node_modules/@embedded-postgres/linux-x64/native`.
- `initdb` user `rg_qa_p2062b`, listen **127.0.0.1:55463** only (never 5432). Logs: `logs/pg-initdb.txt`, `logs/pg-postgres.txt`, `logs/pg_ctl-*.txt`.
- Guard: `storeClass=PgStore`, `poolPort=55463`, migration list includes `0016_p2_059c_visit_party.sql` (`logs/pg-guard.jsonl`).
- Stopped with `pg_ctl -m fast`; `/tmp/p2062b-pg` removed. Demo DB never contacted.

## Intentionally blocked vs unfinished

- **Intentionally blocked (product):** Enhanced reserve without `visit_party` → 409 `VISIT_MISMATCH` (unchanged; Backend suite proves it).
- **Unfinished:** none for this task. Prior P2-057 TeacherView items and RG-016 / SEC-004 remain open outside this lane.

## Evidence commit

Evidence under `evidence/test-runs/2026-10-15-p2-062b/` + handoff `evidence/handoffs/TASK-P2-062b.md`. No DB files, secrets, or `node_modules` committed. Password redacted in guard logs.
