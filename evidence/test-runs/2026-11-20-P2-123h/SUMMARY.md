# TASK-P2-123h — date-independent QA tests

Branch `task/P2-123h-qa` from `c2cc4f8ea3ea6eaea27a549e48f957d88f583cc1` (P2-126e merge).
Resumed from `/workspace/rideguard-coord/P2-123h-QA-PAUSED-2026-11-20.md` (no prior QA worktree, branch, PG, or edits).
Times are America/Chicago (UTC-6). Per-run table: `CLOCK-COUNTS.md`. Commands: `logs/commands.jsonl`.

## Change

Three files now derive unused school-days from already-applied seed rows (latest seed date + 1, +2, …), the same way as P2-123g: `tests/acceptance/school-dates-from-seed.ts` reads `dismissal_session.school_date`, `pickup_plan.plan_date`, and `delegation.school_date`. No product seed-date helpers (`computeSeedSchoolDate` / `SEED_SCHOOL_DATE`) and no copied product logic. Assertions and coverage are unchanged.

- `tests/acceptance/t01-standard-single-child.test.ts` — was `2026-09-17`
- `tests/acceptance/priority-failures.test.ts` — was `2026-10-02`…`2026-10-06` (observedAt stays 21:00Z on the derived session date)
- `tests/acceptance/p2-045/disassociation-bypass.test.ts` — was `2026-12-20`
- `tests/security/ab-pd-12-csrf-delegation.test.ts` — `2099-01-01` kept on purpose (far-future CSRF probe off the seeded/today calendar; assertion is 401). Comment added.

## Official patched totals (13 clock scenarios)

Throwaway TCP PostgreSQL 18.4 at `127.0.0.1:55770` (root `/tmp/rg-qa-p2123h-pg`, removed after). Closed-port control on 55771: exit 1, `ECONNREFUSED`, no sqljs/PGlite fallback (03:17:17–03:17:18). Matrix 03:17:17–03:19:11.

**650 passed / 0 failed / 0 skipped / 0 not-run** (117 runs).

Per file, over all 13 clocks (real; around 2026-09-17, 10-05, 10-06, 12-20; month boundaries 2026-09-30 / 10-01 / 12-31 / 2027-01-01; DST start 2026-03-08 01:30 CST and 03:30 CDT; DST end 2026-11-01 00:30 CDT and 02:30 CST):

| File | Driver | Passed | Failed | Skipped | Not-run |
|---|---|---:|---:|---:|---:|
| t01-standard-single-child.test.ts | sqljs | 13 | 0 | 0 | 0 |
| t01-standard-single-child.test.ts | pg | 13 | 0 | 0 | 0 |
| priority-failures.test.ts | sqljs | 91 | 0 | 0 | 0 |
| priority-failures.test.ts | pg | 91 | 0 | 0 | 0 |
| disassociation-bypass.test.ts | sqljs | 104 | 0 | 0 | 0 |
| disassociation-bypass.test.ts | pg | 104 | 0 | 0 | 0 |
| disassociation-bypass.test.ts | pglite | 104 | 0 | 0 | 0 |
| ab-pd-12-csrf-delegation.test.ts | sqljs | 65 | 0 | 0 | 0 |
| ab-pd-12-csrf-delegation.test.ts | pg | 65 | 0 | 0 | 0 |

t01 / priority-failures / ab-pd-12 do not support pglite (`openHarness` refuses it). disassociation-bypass supports sqljs, pglite, and pg.

## Negative control (unmodified files)

Unmodified copies fail when the wall clock's school date equals a hardcoded 201-create session date (`409 SESSION_DATE_ACTIVE` vs the seed's "today" session). ab-pd-12 (2099, 401) is unaffected.

| Clock | File | Driver | Passed | Failed | Skipped | Not-run | Notes |
|---|---|---|---:|---:|---:|---:|---|
| real 2026-11-20 | all four | sqljs | 21 | 0 | 0 | 0 | literals ≠ today, so they still pass |
| 2026-09-17 | t01 | sqljs | 0 | 1 | 0 | 0 | start 409 SESSION_DATE_ACTIVE |
| 2026-10-02 / 03 / 04 / 05 | priority-failures | sqljs | 6 | 1 | 0 | 0 | each clock, matching session 409 |
| 2026-10-05 | priority-failures | pg | 6 | 1 | 0 | 0 | same defect on TCP pg |
| 2026-10-06 | priority-failures | sqljs | 7 | 0 | 0 | 0 | 10-06 is only used on the 400 BAY_FORBIDDEN path |
| 2026-12-20 | disassociation-bypass | sqljs | 0 | 0 | 0 | 8 | `before()` start 409; tests cancelled |
| all listed clocks | ab-pd-12 | sqljs | 5 | 0 | 0 | 0 | 2099 kept; not wall-clock-sensitive |
