# P2-123g — pg-path-cases clock independence

Recorded 2026-11-12T17:40:07.001706-06:00 (America/Chicago, UTC-6).

Branch `task/P2-123g-qa` from `cdbfd3545808e0aaf989d3fe1dfd0d46ece7036d` (P2-123f test-only merged; product source still `d0d25eb5`). Worktree `/workspace/rideguard-wt-qa-p2123g`. QA paths only; no product, seed, contract, or schema edits; local commits only; no push.

Inventory of the wall-clock defect was taken from `evidence/handoffs/TASK-P2-123f.md` at cdbfd354: `tests/acceptance/p2-045/pg-path-cases.test.ts` hard-coded `newSession('2027-02-01')` and `newSession('2027-02-02')`.

## Test change

Dates are derived from the **already-applied seed's own school-day data**, not from product helpers (`computeSeedSchoolDate` / `SEED_SCHOOL_DATE` are not imported). After the harness starts, the test reads Oakridge `dismissal_session.school_date`, `pickup_plan.plan_date`, and `delegation.school_date`, then picks the next two unused calendar days after the latest of those values. Arithmetic is UTC date-only so DST cannot skip or duplicate a day.

Assertions are unchanged: same expected HTTP codes and body/row values (422 `RESPONSIBLE_STAFF_INVALID`, 200 hold with named staff echoed and persisted, close 200 with held count 1 and staff unchanged, unnamed-hold close 409 `HELD_STAFF_REQUIRED`). Coverage is the same three cases.

## Environment

Throwaway PostgreSQL 18.4 at 127.0.0.1:55760 (root `/tmp/rg-qa-p2123g-pg`, user `rg_qa_p2123g`). migrate.mjs applied through `0019_p2_123d_session_release_recovery.sql`. Closed-port control on 55761: exit 1, ECONNREFUSED, no sqljs/PGlite fallback. Official pg-path and the p2094 pg driver used `CLOUD_DB_DRIVER=pg` / `RG_QA_PG_ADMIN_URL` against this instance (fresh DBs via the P2-049 harness). API port 45760. Demo ports 5432/4000/3002/3003/5173/4100/3004 were not listening at start and were never touched. `P2045_EVIDENCE_DIR` was redirected under this evidence tree; the tracked 2026-10-09 p2-045 logs were not churned.

System time for clock proofs was faked with libfaketime (`LD_PRELOAD=/tmp/libfaketime/src/libfaketime.so.1`, `FAKETIME=@…`, `FAKETIME_DONT_FAKE_MONOTONIC=1`, `TZ=America/Chicago`). libfaketime was built from source in `/tmp` because the distro package was not available; only the Node test process was preloaded, not Postgres.

## P2-094 R4 confirmation

`disposition-unknown-state-r4-p2-094` on cdbfd354 (P2-123f): official run with `RG_P2094_DRIVERS=sqljs,pglite,pg`, 17:37:24–17:37:27 CT, **9 passed / 0 failed / 0 skipped** (3 per driver, including TCP pg). A default-driver-only run (sqljs+pglite, 6/0) is preserved in `p2094-r4.txt` and is not the official record.

## Clock-independence proof

| Scenario | File | Faketime (America/Chicago) | Seed date read | Derived session dates | Passed | Failed | Skipped | Not-run | Exit |
|---|---|---|---|---|---:|---:|---:|---:|---:|
| real-clock | patched | none (real clock) | 2026-11-12 | 2026-11-13, 2026-11-14 | 3 | 0 | 0 | 0 | 0 |
| 2027-01-31 | patched | 2027-01-31 12:00:00 | 2027-01-31 | 2027-02-01, 2027-02-02 | 3 | 0 | 0 | 0 | 0 |
| 2027-02-01 | patched | 2027-02-01 12:00:00 | 2027-02-01 | 2027-02-02, 2027-02-03 | 3 | 0 | 0 | 0 | 0 |
| 2027-02-02 | patched | 2027-02-02 12:00:00 | 2027-02-02 | 2027-02-03, 2027-02-04 | 3 | 0 | 0 | 0 | 0 |
| 2027-02-03 | patched | 2027-02-03 12:00:00 | 2027-02-03 | 2027-02-04, 2027-02-05 | 3 | 0 | 0 | 0 | 0 |
| 2027-03-13 | patched | 2027-03-13 12:00:00 | 2027-03-13 | 2027-03-14, 2027-03-15 | 3 | 0 | 0 | 0 | 0 |
| 2027-03-14-0130-CST | patched | 2027-03-14 01:30:00 | 2027-03-14 | 2027-03-15, 2027-03-16 | 3 | 0 | 0 | 0 | 0 |
| 2027-03-14-0330-CDT | patched | 2027-03-14 03:30:00 | 2027-03-14 | 2027-03-15, 2027-03-16 | 3 | 0 | 0 | 0 | 0 |
| neg-real-clock-official | unmodified cdbfd354 | see title | n/a (hardcoded 2027-02-01/02) | n/a | 3 | 0 | 0 | 0 | 0 |
| neg-2027-02-01-official | unmodified cdbfd354 | see title | n/a (hardcoded 2027-02-01/02) | n/a | 1 | 2 | 0 | 0 | 1 |
| neg-2027-02-02-official | unmodified cdbfd354 | see title | n/a (hardcoded 2027-02-01/02) | n/a | 2 | 1 | 0 | 0 | 1 |

P2-094 R4 official (sqljs+pglite+pg): **9 passed, 0 failed, 0 skipped, 0 not-run** (exit 0).

Patched pg-path-cases official clock matrix: **24 passed, 0 failed, 0 skipped, 0 not-run** (8 scenarios × 3 tests).
Official negative control: unmodified file **3/0 on real 2026-11-12**; **1 passed / 2 failed** at 2027-02-01 (start of 2027-02-01 is 409 SESSION_DATE_ACTIVE; follow-on close test also fails); **2 passed / 1 failed** at 2027-02-02 (unnamed-hold session start is 409 SESSION_DATE_ACTIVE). These failures are the expected wall-clock defect, not a P2-123g regression.

On 2027-01-31 the patched file legally used 2027-02-01 and 2027-02-02 because those dates were unused relative to the seed (anchor 2027-01-31) and passed. On 2027-02-01 / 2027-02-02 it moved past the seed and still passed. DST spring-forward (2027-03-14 01:30 CST and 03:30 CDT) produced the same next two calendar days (2027-03-15, 2027-03-16); no day was skipped.

The unmodified file was run in place (then restored) so `./harness.ts` resolved. First attempts that pointed at a copy under `evidence/…/negative-control/` failed to load the harness; those logs are preserved and are not official.

## Remaining date-dependent tests (list only; not fixed)

Same class of risk (hardcoded `newSession('YYYY-MM-DD')` can 409 `SESSION_DATE_ACTIVE` when that date is the seed date):
- services/cloud-api/test/session-close-resolution-p2-042.test.ts — `2026-11-02`..`2026-11-06`
- services/cloud-api/test/b1-a2-fixes-p2-042d.test.ts — `2026-11-23`..`2026-11-28`

Hardcoded `POST /v1/sessions` / `schoolDate` literals (may collide on that calendar day), still as inventoried in TASK-P2-123f:
- services/cloud-api/test/disposition-order-r2-p2-094.test.ts `2026-11-10`
- services/cloud-api/test/disposition-incomplete-details-rg016-p2-094.test.ts `2026-11-09`
- services/cloud-api/test/hold-staff-id-p2-061b.test.ts `2027-11-03`
- services/cloud-api/test/event-payloads-p2-042b.test.ts `2026-11-20`
- services/cloud-api/test/pg-path-fixes-p2-042g.test.ts `2026-11-20`
- services/cloud-api/test/api.test.ts `2026-09-17`..`2026-09-23`
- services/cloud-api/test/pglite-store-w1-022.test.ts `2026-09-19`..`2026-09-21`
- services/cloud-api/test/role-gates-w1-023.test.ts `2026-10-10`,`2026-10-14`,`2026-10-16`
- services/cloud-api/test/session-date-validation-p2-066.test.ts `2028-02-29` (leap-day validation case)
- services/cloud-api/test/past-owner-approval-p2-048d.test.ts `2026-11-30`
- services/cloud-api/test/deactivated-owner-reviewer-p2-050e.test.ts `2026-12-01`
- services/cloud-api/test/observations-w1-006.test.ts `2026-10-01`

Hardcoded schoolDate on delegation/claim paths (different collision surface):
- services/cloud-api/test/delegate-pass-timezone-p2-094.test.ts, delegate-pass-invalid-null-p2-094.test.ts `2026-10-15`,`2026-11-01`,`2026-11-02`,`2027-03-14`
- services/cloud-api/test/delegation-create-atomic-p2-110.test.ts, delegation-claim-token-cleanup-p2-105b.test.ts, delegation-claim-token-idempotency-p2-105b.test.ts, pg-iso-dto-p2-103.test.ts `2026-12-01`

QA / other acceptance (not edited):
- tests/acceptance/t01-standard-single-child.test.ts `2026-09-17`
- tests/acceptance/p2-045/disassociation-bypass.test.ts `2026-12-20`
- tests/acceptance/priority-failures.test.ts `2026-10-05`,`2026-10-06`
- tests/security/ab-pd-12-csrf-delegation.test.ts `2099-01-01`
- services/edge/test/http-server.test.ts `2026-09-17`

`disposition-unknown-state-r4-p2-094` and `tests/acceptance/p2-045/pg-path-cases.test.ts` are no longer on this list.

Commands, CT timestamps with offset, and DB proof: commands.jsonl, db-proof.json, migrate.txt, closed-port-migrate.txt.
