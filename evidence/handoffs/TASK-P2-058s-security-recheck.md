# TASK-P2-058s — Security re-check of P2-058 (D-1..D-4)

- **Reviewed commit:** `9d518a9536a2a6a44b51a104374074a557c1c2d8` (main; P2-058 merge, impl `90e91f8`). Review only; no product code changed.
- **Branch:** `task/P2-058s-security-recheck` (evidence only, not pushed).
- **RG-016 and SEC-004 are NOT closed.** No findings edited. **No G1.** Synthetic/local only. P2-059 out of scope.
- Evidence: `evidence/test-runs/2026-10-09-p2-058s-security-recheck/` (README has drivers, guard, re-run).

## Verdict
D-1, D-2, D-3 PASS on sql.js, PGlite and real TCP Postgres. D-4 FAIL (low): retain returns 500 for a non-string
`responsibleStaffId`. Regressions PASS on sql.js and PGlite; on real Postgres they surface **one new medium code
defect (NEW-4)**: the exception proposal/approval/owner writes are not row-count guarded, so concurrent requests at the
same `expectedVersion` both succeed (lost version bump, duplicate audit `state_version`). sql.js/PGlite hide it.

## Per-item / per-driver table
| # | Item | sql.js | PGlite | TCP pg 18.4 | Evidence |
|---|---|---|---|---|---|
| 1a | Handoff commits between hold pre-check and write → hold 409, full rollback (no held/audit/idem/outbox/signal; stays `release_authorized`); same key reusable | PASS | PASS | PASS | `dismissalService.ts:275-290` (CAS + `changes !== 1`), `:303`; probe item1 1a |
| 1b-d | hold/hold, retain/retain, hold/retain, handoff/hold: exactly one winner, loser 409, unique audit versions; 12 parallel rounds each | PASS (0 violations) | PASS (0) | PASS (0) | probe 1c, 1d |
| 1e | Response built from the written row, disposition not forced | PASS | PASS | PASS | `dismissalService.ts:296, 563, 640`; probe 1e |
| 2 | 0-row update on handoff, acknowledge-staging, ready, confirm, batch lock, stage (batch + per-student CAS), authorize-exit, batch hold → 409, full rollback, no signal command (committed race + in-tx bump) | PASS | PASS | PASS | `batchService.ts:274, 325, 367, 522, 624`; probe item2 (`signal_command` total = 1 = the control) |
| 2b | Parallel exit/exit/batch-hold x12: one winner, no duplicate signal | PASS | PASS | PASS | probe 2b |
| 2c | Old latent note "stage/lock don't check rowCount" | **Fixed** (`batchService.ts:274` lock, `:325`/`:367` stage) | | | |
| 3 | D-2 `listDismissals` called directly: guardian, device_adapter, guardian+device, no role, unknown role, wrong-case role → 403 ROLE_DENIED; all staff roles pass; unassigned classroom_staff sees 0; Pine admin on Oak → 404 | PASS | PASS | PASS | `dismissalService.ts:489-497` (`requireRole(actor, LIVE_SESSION_READ_ROLES)`); probe item3 |
| 4 | D-3 app_user deactivated, membership active → hold & retain 422 `RESPONSIBLE_STAFF_INVALID`, nothing written; reactivated → 200; in-tx deactivation also 422 | PASS | PASS | PASS | `dismissalService.ts:96-101, 119-131, 556, 635`; probe 4a-4d |
| 5 | D-4 non-uuid staff id → 422, never 500, nothing written | **FAIL (low)** | FAIL | FAIL | see NEW-5. All string non-uuids → 422 (`UUID_TEXT_RE`, `:83`, `:124`); number/object on **retain** → 500 |
| 6 | Regressions P2-042f(29) / P2-054s(15) / P2-055s(13) / P2-057s(10) | PASS 29/15/13/10 | PASS 29/15/13/10 | 27/29, 15/15, 13/13, 9/10 — see driver notes | `probe-*-regress-*.log` |
| 6a | NEW-1, NEW-2, NEW-3, 4a, 413/400 | PASS | PASS | NEW-2 **FAIL** (NEW-4); others PASS | p2055s, p2057s logs |
| 6b | Disassociated-visit blocks, six blocked types, D1 | PASS | PASS | PASS | p2042f, p2054s logs |
| 6c | Session close/reopen school_admin only, atomic | PASS | PASS | PASS | p2042f log |
| 6d | userOakRcc = rcc_operator+pickup_staff; cover user = pickup_staff only | PASS | PASS | PASS | probe item6; p2057s item 9 |
| 6e | Seed, ids, roles, `database/` unchanged vs `f19e4a7`; migrations | PASS: `git diff f19e4a7 9d518a9 -- database services/cloud-api/src/db/seed.ts services/cloud-api/src/db/ids.ts` empty; no new migration | | | |

Changed regression lines vs the P2-057s evidence (sql.js/PGlite): only the expected P2-058 fixes — p2057s 5a
deactivated app_user now 422 (was 200, D-3); 5c/5d stale hold/retain/handoff races now 409 with one audit row (were
200 with duplicate audit, D-1); global row counts shift by the 2 fewer writes. p2055s 4c timing only. p2042f/p2054s
identical.

## TCP Postgres outcome
RUN for the P2-058s probe and all four regression probes via QA `tests/acceptance/tcp-pg-harness.ts` on a throwaway
PostgreSQL 18.4 at `127.0.0.1:55871`, DBs `rg_sec_p2058s_<uuid>` (created/dropped per file). Pre-connect guard logged;
13 harness guard lines in `pg-guard.jsonl`; instance torn down (`pg-teardown.log`). Port 5432 / `rideguard_cloud` never
targeted (nothing listened on 5432). **Full cloud-api suite on pg: NOT RUN** — the suite opens sql.js/PGlite stores
itself and has no per-file pg isolation; enabling it needs test-harness changes (out of scope).

Driver-specific notes (real pg vs in-process):
- Row-count semantics: `PgStore.run` returns `rowCount`; the D-1 guards behave the same. Losers more often get
  `INVALID_TRANSITION`/`STALE_VERSION` from the post-lock re-read instead of `VERSION_CONFLICT` — same 409, no writes.
- Isolation: READ COMMITTED with a real pool. A blocked `UPDATE ... WHERE version = ?` re-evaluates after the other tx
  commits → 0 rows. Code that ignores `changes` and re-reads the version instead (exception paths) is unsafe — NEW-4.
- txScope: each `transaction()` takes its own pool client bound through AsyncLocalStorage (`pg-store.ts:91-118`), so
  outside requests are NOT serialized behind an open tx as on sql.js/PGlite. Two p2042f probes that assume that
  serialization fail on pg in a safe way: (ii) an outside invalidation lands mid-resolve and resolve fails closed
  409 `SECONDARY_APPROVAL_STALE`; tx-api — an API write completes while a foreign tx is open, and the foreign tx's
  rollback does not take the API write with it (A2 rows = 0). These are probe expectations, not defects.
- VISIT_ALREADY_BATCHED / batch races: exit|exit|batch-hold x12 → exactly one winner, 1 signal command per batch; no difference.
- Invalid calendar date (`2027-09-32`) on session create → 500 on pg (sql.js stores it). Low; input validation.

## Open list
### Code defects (Backend)
- **NEW-4 (medium, real Postgres only): exception writes not row-count guarded.** `exceptionsService.ts:1600-1611`
  (proposal), `:1834-1843` (secondary approval) and `:2030-2039` (owner) ignore `changes` and re-read the version.
  Under concurrency the losing UPDATE writes 0 rows, yet the re-read sees the winner's `nextVersion` and passes. On pg x12:
  proposal|owner 2-4 double successes, approval|owner 6, approval|approval 6 (two approvals at one version), version
  bumped once, duplicate audit `state_version` (`pg-new2-lost-update-detail.log`, `probe-p2057s-regress-pg.log`).
  This defeats NEW-2 on Postgres and could let an approval race an owner change to the approver (NEW-1 interplay; not
  reproduced). Fix: apply the D-1 pattern (`changes !== 1` → 409 + rollback) on all three, plus membership update `:2497` if similar.
- **NEW-5 (low): retain 500 on non-string `responsibleStaffId`** (and likely `reason`/`safeDisposition`):
  `dismissalService.ts:589-600` calls `.trim()` on unchecked types. Nothing written. Hold returns 422 VALIDATION.
- **NEW-6 (low): concurrent proposal|proposal|approval on pg → some 500 `INTERNAL`** (fails closed; expected 409).
- NOTE: hold trims `responsibleStaffId` (trailing space → 200), retain does not (→ 422); uppercase uuid accepted (`/i`). Parity only.
- NOTE: session create with an invalid calendar date → 500 on pg.
- Carried: obs d (free-text custody) residual unchanged.

### Chandra decisions (unchanged; P2-059 not reviewed here)
1. Owner eligibility. 2. Enhanced reservation `visitId`. 3. Owner change on resolved cases and closed sessions.
4. Reason length cap. 5. Former-owner policy.

## Test counts (on 9d518a9)
| Run | sql.js | PGlite | TCP pg |
|---|---|---|---|
| cloud-api `npm test` | 482/482 | 482/482 | NOT RUN |
| focused `dismissal-row-count-p2-058.test.ts` | 36/36 | 36/36 | n/a (test is sqljs/pglite only) |
| P2-058s probe (6 items, 11 tests) | 10/11 (D-4) | 10/11 (D-4) | 10/11 (D-4) |
| P2-042f / P2-054s / P2-055s / P2-057s probes | 29 / 15 / 13 / 10 | 29 / 15 / 13 / 10 | 27/29, 15, 13, 9/10 |
| `tsc --noEmit` (cloud-api) | exit 0 | | |

SEC-004 (`docs/security/findings/SEC-004.md`) unchanged. Demo database not touched.
