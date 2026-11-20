# TASK-P2-123h-qa QA handoff

Local branch `task/P2-123h-qa` in worktree `/workspace/rideguard-wt-qa-p2123h`, from `c2cc4f8ea3ea6eaea27a549e48f957d88f583cc1` (Merge P2-126e). Written 2026-11-20, America/Chicago (UTC-6). QA paths only, local commits, no push, no product changes.

Resumed after `/workspace/rideguard-coord/P2-123h-QA-PAUSED-2026-11-20.md` (no prior QA worktree, branch, PG, or test edits). The pre-existing Backend worktree `/workspace/rideguard-wt-backend-P2-123h` was left untouched.

Main evidence: `evidence/test-runs/2026-11-20-P2-123h/SUMMARY.md`. Per-run counts: `CLOCK-COUNTS.md`. Commands: `logs/commands.jsonl`.

## What changed

Unused school-days are derived from already-applied seed rows (latest seed `school_date` / `plan_date` + 1, +2, …), as in P2-123g, via new QA helper `tests/acceptance/school-dates-from-seed.ts`. The helper reads fixture tables only: it does not import product seed-date helpers and does not copy product date-selection logic. Oracles and coverage are unchanged.

- `tests/acceptance/t01-standard-single-child.test.ts` — replaced `2026-09-17`
- `tests/acceptance/priority-failures.test.ts` — replaced `2026-10-02`…`2026-10-06`; `observedAt` is 21:00Z on the same derived school date
- `tests/acceptance/p2-045/disassociation-bypass.test.ts` — replaced `2026-12-20`
- `tests/security/ab-pd-12-csrf-delegation.test.ts` — kept `2099-01-01` (and the 15:00–16:00Z window) with a comment: this unauthenticated CSRF probe must stay off the seeded / “today” calendar; the assertion is 401 and is not wall-clock-sensitive

## Clock proof

libfaketime (`LD_PRELOAD=/tmp/libfaketime/src/libfaketime.so.1`, `FAKETIME=@…`, `FAKETIME_DONT_FAKE_MONOTONIC=1`, `TZ=America/Chicago`) preloaded on the Node test process only, not Postgres. Throwaway PostgreSQL 18.4 at `127.0.0.1:55770` (`RG_QA_PG_NATIVE` from rideguard-tools; unique root `/tmp/rg-qa-p2123h-pg`; never 5432 / demo / 55410). Closed-port control on 55771: exit 1, `ECONNREFUSED`, no sqljs/PGlite fallback (03:17:17–03:17:18). `P2045_EVIDENCE_DIR` redirected under this evidence tree so tracked 2026-10-09 p2-045 logs were not churned. Bypass HTTP port 45773.

Official patched matrix (13 clocks × supported drivers): **650 / 0 / 0 / 0**, exit 0 on every run, 03:17:17–03:19:11 America/Chicago. Drivers: t01, priority-failures, and ab-pd-12 on sqljs and pg (`openHarness` refuses pglite); disassociation-bypass on sqljs, pglite, and pg.

| File | sqljs | pg | pglite |
|---|---|---|---|
| t01 (1 test × 13) | 13/0/0/0 | 13/0/0/0 | n/a |
| priority-failures (7 × 13) | 91/0/0/0 | 91/0/0/0 | n/a |
| disassociation-bypass (8 × 13) | 104/0/0/0 | 104/0/0/0 | 104/0/0/0 |
| ab-pd-12 (5 × 13) | 65/0/0/0 | 65/0/0/0 | n/a |

Clocks: real 2026-11-20; around old literals 2026-09-17, 10-05, 10-06, 12-20 (12:00); month boundaries 2026-09-30 23:30, 10-01 00:30, 12-31 23:30, 2027-01-01 00:30; DST start 2026-03-08 01:30 CST and 03:30 CDT; DST end 2026-11-01 00:30 CDT and 02:30 CST.

## Negative control

Unmodified files still pass on the real 2026-11-20 clock (literals ≠ today). They fail when “today” equals a hardcoded 201-create date, with `409 SESSION_DATE_ACTIVE`:

- t01 at 2026-09-17: **0/1/0/0** (sqljs; session start 409 ≠ 200)
- priority-failures at 2026-10-02, 10-03, 10-04, 10-05: **6/1/0/0** each (sqljs); 10-05 also **6/1/0/0** on pg
- priority-failures at 2026-10-06: **7/0/0/0** — the 10-06 literal is only on the 400 `BAY_FORBIDDEN` request, which does not collide with the seed session
- disassociation-bypass at 2026-12-20: **0/0/0/8** (sqljs; `before()` start 409, tests cancelled)
- ab-pd-12: **5/0/0/0** on every negative clock (2099 kept)

## Hygiene

QA paths only (`tests/`, `evidence/test-runs/2026-11-20-P2-123h/`, `evidence/handoffs/TASK-P2-123h-qa.md`). Local commits, no push, no merge to main, no product edits. Demo PIDs read-only before/after; demo ports 5432/4000/3002/3003/5173/4100/3004 were not listening and were never touched. Secret scan with positive control before teardown; no live throwaway PG passwords in evidence. Logs are `.txt`. Disk matches `git ls-files` at the evidence commit. Throwaway PG stopped and removed; temporary unmodified copies under `tests/` were deleted after the negative runs. `package.json` unicode churn from `npm install-scripts` was reverted.
