# P2-115s diff review: 62a14fdf..45566bac (P2-115b) and the f5a52e12 delta

Line numbers are at f5a52e12.

## Scope
The product part of 62a14fdf..45566bac is the same 6 files as 27c4e6de..f5a52e12 (+660):
- src/services/studentDateRelease.ts +63 (new)
- authorizationProtocolService.ts +18
- dismissalService.ts +8
- tests +571

The delta 45566bac..f5a52e12 adds no product change: 6 files, +116, evidence/docs plus infra/DEMO_REFRESH_RUNBOOK.md. **database/: 0 files, so no migration and no schema or constraint change.**

## Guard locations (all 4 writers of a release are covered)
Every writer of `release_reservation.release_commit_id`, `delegation.consumption_release_commit_id` and `student_dismissal.release_commit_id` / `release_authorized` / `handed_over` is one of the four paths below. Grep in src/ found no other writer.

| path | tx | row lock | advisory lock | guard | write |
|---|---|---|---|---|---|
| delegation commit-consumption `commitConsumption` | :845 | reservation `UPDATE … SET expires_at=expires_at` :879 | :888 (only if reservation found) | `assert('commit')` :959 | :978 delegation, :1005 reservation CAS (`release_commit_id IS NULL`) |
| party-neutral `commitReservation` | :1287 | :1291 | :1298 | `assert('commit')` :1326 | :1359 / :1380 |
| Enhanced/Standard handoff `authorizeRelease` (dismissalService :544) | applyTransition :276–299 | none (plain read :277) | :614 (in guardInTx) | `assert('handoff')` :626 (after isAssociatedWithVisit :615) | CAS UPDATE student_dismissal, then afterOk :608 |
| `confirmPhysicalHandoff` :631 | applyTransition | none | :666 | `assert('confirm')` :667 | CAS UPDATE → handed_over |

`assertNoReleaseElsewhereToday` (studentDateRelease.ts:35–63) counts only **other** sessions with the same school and school_date:
- commit and handoff: a committed reservation (:43–51), or a dismissal in release_authorized or handed_over (:53–62);
- confirm: handed_over only.

There is no session-status filter, so closed sessions count (fail-closed). Uncommitted reservations, held, dismissed_other_method and absent rows are not counted as dismissal states. A committed reservation still counts whatever the dismissal state.

## Atomicity: advisory lock, not a constraint
- pg: `pg_advisory_xact_lock(hashtext('rg:p2-115b:student-release:<school>:<student>')::bigint)` (studentDateRelease.ts:18–21). It is transaction-scoped and auto-released on COMMIT or ROLLBACK.
  - The pg store pins one PoolClient per transaction via AsyncLocalStorage (db/pg-store.ts:24–25, :91–99), so the lock, the check and the write share one session.
  - Isolation is READ COMMITTED, so the check after lock acquisition sees the previous holder's committed write. A hashtext collision only over-serializes.
- sql.js and PGlite: the lock is a no-op. Atomicity comes from the single-connection transaction serialization (db/txScope.ts, P2-042f).
- There is **no DB invariant**: no unique or partial index on (school, student, school_date). Safety depends on every writer calling the guard under the lock. That holds today, but a future writer such as an edge sync, an admin override or a batch path could bypass it.
  - Recommendation (Low, defence-in-depth, future): a DB-level backstop, e.g. a release ledger keyed on (school_id, student_id, school_date) with a unique constraint. That would be a migration and is not needed for this close.
- The refusal throws inside the transaction, so everything rolls back. The oracle confirms nothing was written: dismissal, reservation, grant and audit unchanged, idempotency_record=0.

## Lock order and nesting
- commit: reservation row lock → advisory → writes. No dismissal row lock is taken.
- handoff and confirm: advisory → dismissal CAS UPDATE. No reservation row lock.
- hold and retain (holdDismissal :696, retainDismissal :772): dismissal UPDATE only, no advisory lock.

Each request takes at most one advisory key, so there is no advisory→advisory nesting. No transaction holds a dismissal row lock while waiting for the advisory lock, so there is no cycle.

Empirical result: the pg crossed stress (2 sessions × 2 students, 4 chains in crossed order + 2 holds per round) ran 20 + 150 rounds with 0 × 40P01, 0 × 5xx, 0 hangs (30 s watchdog), max round 85 ms.

## Error codes and leakage
- The fix reuses existing `409 ALREADY_CONSUMED` with the message "This student already has a release on this school date". There is no new code, which matches contracts (228/228 pass).
- It is visible only to authenticated same-school staff on staff routes. It reveals only that this student was released today, which those staff can already see. Cross-school access fails earlier with 403 CROSS_SCHOOL_DENIED. No ids from the other session are leaked.
- UX (Low): teacher-web `apps/teacher-web/src/lib/guardianPickup.ts:309` shows "Already consumed — a release is already committed for this student **on this visit**". This is misleading for the cross-session refusal, which is on another session.
- enhanced-verification.ts:116/:157 map the code to "consumed".
- RCC (apps/rcc/src) has no ALREADY_CONSUMED mapping; handoffBlock.ts:26 special-cases only VISIT_DISASSOCIATED, so RCC shows generic error text.

## Read model of the second session
`GET /v1/dismissals?sessionId` (routes register.ts:606) → `listDismissals` (dismissalService.ts:672–693) is scoped by `d.session_id = ?` and has no cross-session awareness. In S2 the already-released student still shows `ready_for_pickup`, which the probe observed in G1–G4, X2 and STD. The server then refuses with 409.

This is an operational and UX gap (Low/Medium), not a safety gap. It is a policy and product item.

## Fail-closed probes
- (a) Closed session: a release in a closed S1 still blocks S2 on all 3 drivers. There is no status filter, which is fail-closed and is the right default for safety.
- (b) Commit, then hold, gives a **strand** on all 3 drivers:
  - Enhanced: commit (with or without handoff), then `hold` → `held`. The committed S1 reservation blocks S2 (409).
  - S1 cannot recover: `held` allows only return_to_classroom / dismiss_other (packages/domain/src/states/studentDismissal.ts:20–60). There is **no API route for return_to_classroom**. `ready` gives 409 INVALID_TRANSITION and handoff gives 403 NOT_READY. Only retain (dismissed_other_method) is available.
  - The student cannot be released through the system for the rest of the date.
  - Under concurrency the same strand happens by race: in 76 of 150 stress rounds a hold landed between a winner's commit and its handoff.
  - Inconsistency: in Standard mode, handoff then hold leaves no committed reservation and a `held` row, so S2 is allowed.
  - This is availability, not safety. **Policy to Chandra** (recovery route, or whether a hold voids the commit).
- (c) Lock keys, order and nesting: see above. Clean.

## Tests in the diff
- student-once-per-date-p2-115b.test.ts +557: new coverage.
- p2-004 +4 and p2-048b +10: **test-local fixture resets** (delete committed reservations, reset Jordan/Carol dismissals before a new same-date session). No assertion was changed. This is legitimate under the new rule and equivalent to our NF-11 regression adaptation.

## Backend `oracle-isolated.sh` (evidence/test-runs/2026-10-30-P2-115b/)
It runs the unedited original probe one case per process with fresh DBs and R2=R3=1. The diagnosis is right, but the oracle is **weaker** than required:
1. GR/fixed asserts only ≤1 commit: no liveness (exactly 1) and no loser-code check.
2. D race: no handed_over check, and VISIT_MISMATCH is not separated from ALREADY_CONSUMED.
3. R2=R3=1 means one round per race. That is not 24×2 / 12×3.
4. No explicit same-day second release with nothing written, no closed/hold/retain edges, no lock stress, no OBS-13 spy.
5. In their G1, the loser handoff was 403 AUTHORIZATION_INVALID because no commit existed. That is correct but was not asserted.

Per-process isolation is a valid substitute for per-case isolation, and the "# pass 2" pattern did match. This is not a misreport, but it is not sufficient for the NF-18 close on its own. Our oracle covers all five points.

## Residuals
- Party-neutral `/v1/release-reservations/not-a-uuid/commit-consumption` returns **404 RESERVATION_UNKNOWN**, not the 409 the P2-115b handoff states, and not 422. No domain SQL reached the error in the oracle count. Low; contract or doc mismatch.
- OBS-11 (valid:true at VS for a grant reserved at VR, plus a second live reservation and party row): P2-115b does not touch validate or reserve, and the case was not specifically retested. Reserve in a second same-date session still succeeds; the refusal comes at commit. In case S, validate for the stale S1 visit correctly returns valid:false with reasonCode ALREADY_CONSUMED (grant consumed).
