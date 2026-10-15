# TASK-P2-062 — RG QA delta for RG-016 local wave (since P2-057 / f19e4a7)

- **Worktree / branch:** `/workspace/rideguard-wt-qa-p2062`, `task/P2-062-qa-delta` (local only; no push, no merge).
- **Suites ran at `git rev-parse HEAD`:** `d703edd1a4af62889d48e5625598720be1b7e6d8` (equals assigned tip `d703edd`).
- **Board tip (Coordinator):** `0e3320f2e2005cf522f9d9250ebc92be6851819e` = board stamp on `d703edd` ("P2-061s merged"). **Product tip under it:** `af41ae3` (P2-061b). Same product as `d703edd` / `0e3320f` (only docs/board after `af41ae3`).
- **Rev-parse proof:** `logs/rev-parse.txt`. Product diff outside `tests/` + `evidence/` vs `d703edd`: none (build artifacts `*/dist` and `node_modules` not committed).
- **Date:** 2026-10-15 CT. Synthetic / signed-synthetic only. Demo untouched (5432 / `rideguard_cloud` / 4000 / 4100 / 3002 / 5173 never used). userOakRcc not elevated. **RG-016 and SEC-004 stay open. G1 not expanded.** This is not a close-out.

## Delta scope (product/contract since f19e4a7 / P2-057)

| id | coverage exercised here |
|---|---|
| P2-058 row-count (dismissalService / batchService) | `dismissal-row-count-p2-058.test.ts` 36/36 (in-file sqljs+pglite) inside full cloud-api |
| P2-059a/c contracts | exercised via cloud-api + `owner-reserve-rules-p2-059b` (codes/rules) |
| P2-059b visit_party + six rules | `owner-reserve-rules-p2-059b.test.ts` 14/14; also schema migration `0016_p2_059c_visit_party.sql` applied on TCP pg guard |
| P2-060 teacher hold gate | `apps/teacher-web` unit: hide Hold/Retain for `classroom_staff`; session restore before workspace redirect (reload) |
| P2-061 / P2-061b exception races / hold non-string staff id | `exception-rowcount-p2-061.test.ts` 24/24; `hold-staff-id-p2-061b.test.ts` 10/10 |

## Headline

| suite | driver | result | counts | log |
|---|---|---|---|---|
| cloud-api full | sqljs | **PASS** | **530/530** (40 files; was 446 on P2-057) | logs/R-cloud-api-full-sqljs.txt |
| cloud-api full | pglite | **PASS** | **530/530** | logs/R-cloud-api-full-pglite.txt |
| teacher-web unit | n/a | **PASS** | **72/72** (was 62 on P2-057; includes hold-retain-gate + hold-reason + session restore) | logs/U-teacher-web.txt |
| teacher hold-gate + hold-reason + session restore (subset) | n/a | **PASS** | **26/26** | logs/U-teacher-hold-gate-reason.txt |
| parent-enhanced (T17–T29) | sqljs | **FAIL** | **19/24** (5 fail) | logs/R-parent-enhanced-sqljs.txt |
| parent-enhanced (T17–T29) | TCP pg 127.0.0.1:55462 | **FAIL** | **19/24** (5 fail, same codes) | logs/R-parent-enhanced-pg.txt |
| TCP-pg guard self-test | disposable pg | **PASS** | **10/10** (file reports 1 harness test wrapping 10 cases) | logs/G2-tcp-pg-guard-selftest.txt |
| delta-058 alone | sqljs+pglite-in-file | **PASS** | 36/36 | logs/delta-058-sqljs.txt |
| delta-059b alone | sqljs+pglite-in-file | **PASS** | 14/14 | logs/delta-owner-reserve-rules-p2-059b-sqljs.txt |
| delta-061 alone | sqljs+pglite-in-file | **PASS** | 24/24 | logs/delta-exception-rowcount-p2-061-sqljs.txt |
| delta-061b alone | sqljs+pglite-in-file | **PASS** | 10/10 | logs/delta-hold-staff-id-p2-061b-sqljs.txt |

No product failures in cloud-api or teacher-web unit on `d703edd`.

## Failures (honest)

### parent-enhanced 5 failing leaf tests (sqljs and TCP pg identical)

All fail with **409 `VISIT_MISMATCH`** ("Visit is not linked to the delegation student") where the harness expected 200 (or `STALE_EPOCH` on T25 API).

| leaf | suite | expected | actual |
|---|---|---|---|
| pickup_staff validate → reserve→commit durable releaseCommitId | priority-negatives / Happy path | 200 on reserve | 409 VISIT_MISMATCH |
| second commit on same grant denied | T21 | 200 on first reserve | 409 VISIT_MISMATCH |
| revoke wins before commit | T22 | 200 on reserve | 409 VISIT_MISMATCH |
| revoke after commit | T23 | 200 on reserve | 409 VISIT_MISMATCH |
| API inject epoch bump → STALE_EPOCH | T25 | code STALE_EPOCH | code VISIT_MISMATCH |

**Root cause (not a product bug):** P2-059b/c fail-closed family match via `visit_party`. Enhanced reserve defaults in `tests/acceptance/parent-enhanced/helpers.ts` still send `visitId: IDS.visitOakEnhanced` without ensuring a `visit_party` row (and several cases use `studentRiley` against Jordan's seeded enhanced visit). Backend P2-059b handoff explicitly documents: *Enhanced reserve/commit without a prior QR validate (no visit_party row) → 409 VISIT_MISMATCH*. Targeted Backend suite `owner-reserve-rules-p2-059b` **passes** 14/14 on both in-file drivers.

**Classification:** acceptance-harness stale vs delta (suite regression vs P2-057 24/24 baseline). **Owner: RG QA** to update parent-enhanced helpers/fixtures (validate-first path that writes c2, or insert `visit_party`; align student/visit). **Not** counted as a Backend/product failure. **Not** unfinished product work for RG-016 close-out.

T24, T26–T29 and the non-reserve protocol/simulator cases still pass (19/24).

## Skips / not run

| item | reason |
|---|---|
| teacher-web `test:integration` (integration-live) | Requires a running cloud-api (`/health`); delta practice is unit only; standing one up would risk demo ports. Skipped. |
| Browser / Playwright / RCC UI | Out of this delta assignment scope. |
| Full cloud-api per-file on TCP pg | Not required; parent-enhanced TCP pg + guard self-test cover the harness. Full suite already green on sqljs + pglite. |
| Closing RG-016 / SEC-004 | Explicitly stay open. |

## TCP Postgres disposable instance

- Binaries: PostgreSQL **18.4** embedded-postgres native copied from `/workspace/rideguard-wt-security-p2058s/infra/tcp-postgres/node_modules/@embedded-postgres/linux-x64/native` → `/tmp/p2062-pg/native` (read-only source).
- `initdb` user `rg_qa_p2062`, listen **127.0.0.1:55462** only (never 5432). Logs: `logs/pg-initdb.log`, `logs/pg-postgres.log`, `logs/pg_ctl-*.log`.
- Guard proof (`logs/pg-guard.jsonl`): `storeClass=PgStore`, `poolPort=55462`, `inet_server_port=55462`, `version` contains PostgreSQL 18.4, migration list includes `0016_p2_059c_visit_party.sql`.
- Stopped with `pg_ctl -m fast`; `/tmp/p2062-pg` removed after copying logs. Demo DB never contacted.

## Regressions vs P2-057 baseline (f19e4a7)

| area | P2-057 | P2-062 on d703edd |
|---|---|---|
| cloud-api sqljs/pglite | 446/446 | **530/530** (suite grew; still all green) |
| teacher-web unit | 62/62 | **72/72** (P2-060 gate + restore tests; green) |
| parent-enhanced sqljs + TCP pg | 24/24 | **19/24** — harness stale under visit_party (see Failures) |
| P2-057 unfinished (classroom Hold UI, /classroom reload bounce, Retain-on-held) | open for RG Teacher | P2-060 unit proves gate hide + session-restore redirect fix in teacher-web **code under unit**; browser re-verify of those UI items not in this delta |

## Intentionally blocked vs unfinished

- **Intentionally blocked (product):** VISIT_MISMATCH without visit_party — correct per P2-059b; covered by Backend tests.
- **Unfinished (QA harness):** parent-enhanced helpers need visit_party alignment (owner RG QA).
- **Unfinished (prior, not re-run browser):** P2-057 TeacherView Retain-on-held not offered; classroom Hold shown to classroom_staff (unit now asserts hide — browser confirm later); etc. Not expanded here.

## Evidence commit

Evidence folder only under `evidence/test-runs/2026-10-15-p2-062/` + handoff `evidence/handoffs/TASK-P2-062-qa-delta.md`. No product code changes. No DB files, secrets, or `node_modules` committed.
