# TASK-P2-123g QA handoff

Local branch `task/P2-123g-qa` from cdbfd354 (handoff written 2026-11-12T17:40:07.001706-06:00; see the commit that adds this file). Product source remains d0d25eb5. Not a full program acceptance.

Main evidence: `evidence/test-runs/2026-11-12-P2-123g/SUMMARY.md`. Per-scenario counts: `CLOCK-COUNTS.md`.

`tests/acceptance/p2-045/pg-path-cases.test.ts` now derives its two session dates from the seed's own school-day rows (not product date helpers). Assertions and coverage are unchanged.

Official patched runs on TCP Postgres 55760: 8 clock scenarios (real 2026-11-12; 2027-01-31 month boundary; 2027-02-01/02/03; 2027-03-13; 2027-03-14 01:30 CST and 03:30 CDT) all **3/0**. Total **24 passed / 0 failed / 0 skipped**.

Negative control (unmodified file in place): **3/0** on real 2026-11-12; **fails** at 2027-02-01 (409 `SESSION_DATE_ACTIVE` on the first start) and at 2027-02-02 (same on the second session).

`disposition-unknown-state-r4-p2-094` on cdbfd354: **9/0** (sqljs, PGlite, TCP pg).

No product edits, no push, demo ports untouched. Remaining date-dependent tests are listed only in SUMMARY.md.
