# TASK-P2-131c4 — Backend: P2-131a8 §15.4 (terminal-visit refusal on handoff in every mode; NF-30 on the three disposition writes)

- Owner: RG Backend. Worktree `/workspace/rideguard-wt-backend-P2-131c4`, branch `task/P2-131c4-terminal-all-modes-nf30` from main `b6749e9c`. Local only; not pushed; not merged.
- Date: Sat 2026-12-12, America/Chicago (CST). Evidence: `evidence/test-runs/2026-12-12-P2-131c4-backend/` (SUMMARY.txt).

## Changes
- `services/cloud-api/src/services/dismissalService.ts`
  - `authorizeRelease`: the early `refuseTerminalVisitInScope` no longer passes `requireEnhanced`. The in-tx `assertVisitStateNotTerminal` now runs in every mode. The refusal stays after not-found and scope and before STUDENT_UNAVAILABLE / NOT_ASSOCIATED. The early guard stays silent when the visit is not found in this school/session, so NOT_FOUND precedence is unchanged. Zero writes on refusal.
  - `confirmPhysicalHandoff`: `requireEnhanced` is removed from the early guard (when the commit matches and visit_id is set) and from the in-tx guard. The comments now say "every mode".
  - `markAbsent`, `dismissOtherMethod`, `revertDismissalDisposition`: `dismissalId = canonicalUuidPathId(dismissalId)` at entry, before the idempotency object is built. The helper is a copy of the same rule used in visitService/batchService. Non-uuid ids pass through unchanged.
- `services/cloud-api/src/services/terminalVisit.ts`: header wording updated for P2-131a8 (handoff routes refuse in every mode).
- New test `services/cloud-api/test/p2-131c4-terminal-all-modes-nf30.test.ts`, run on sql.js, PGlite and pg:
  - Standard cancel→revert window:
    - handoff while absent → 409 before STUDENT_UNAVAILABLE
    - dismissal made ready on a later visit, handoff citing the cancelled visit → 409 before NOT_ASSOCIATED
    - confirm-physical with a fixture commit on the cancelled visit → 409 (not reachable through product routes)
  - Standard exited and pickup_resolved: handoff and confirm-physical → 409 `Visit is <state>`.
  - Every refusal asserts zero writes across all write tables. An unknown visit is still 404.
  - NF-30 for each of the 3 routes × upper/mixed case: a fresh cased write stores a lower-case target; lower→cased replay with the same key returns the same response, with one idempotency record and no second audit row; cased→lower replay likewise; no non-canonical targets remain.

## Unchanged
Q-A15 blocker scope, the sessionService close-check order, `otherMethod: null`, contracts, migrations, QA/Security tests, tests/state-machine, edge, apps.

## Results
See SUMMARY.txt. In short:
- c4 targeted 24/24 on sql.js+PGlite; c4+c3 64/64 on 3 drivers.
- QA P2-131q 82/0/14/19.
- QA canonical 123/123.
- cloud-api full: 1674 tests (1673 pass, 1 skip) on sql.js+PGlite; 2118 tests (2117 pass, 1 skip) with TCP pg.
- domain/state-machine 55/55, device-adapters 19/19, contracts 317/0, tsc clean.
- Security: NW-CANON now PASS on all drivers, and both p2-131bc probes exit 0.

## Ruling / clarification questions (separate from defects)
1. **§15.5.4 "sql.js: upper-case id stays 404".** §15.4.2 says to canonicalize at entry with the same rule as the c3 routes. The c3 routes already accept a cased id on sql.js, because they lower-case it before lookup. After this change the three disposition routes do the same: sql.js returns 200 and stores a lower-case target. The Backend test asserts that. If the Architect meant sql.js must keep returning 404 for a cased id, that would conflict with "same rule as canonicalUuidPathId". Please confirm that 200 on sql.js is acceptable.
2. **Inventory §15.3** (other routes with raw targets) is left alone, as it is P2-113 backlog.

## Observation (not a regression)
- `p2-125s2-lazy-expiry-claims` still shows BAD(4) on all drivers, as in c3. It predates c3.

## QA a8 acceptance (after merging 0eadea62)
- QA P2-131q unmodified on TCP pg: before 89/12/14/22, after **99/2/14/22**.
- 10 of the 12 a8 cells now pass: all 6 Standard terminal cells (handoff cancelled/exited/pickup_resolved, confirm-physical exited/pickup_resolved, window handoff), plus NF-30 mark-absent and dismiss-other-method, upper and mixed.
- **Still failing: 15.5.4-nf30-revert-upper-pg and -mixed-pg.** This is a QA fixture defect, not Backend. a8.ts:217-222 captures the dismissal version before the fixture mark-absent, and mark-absent bumps it 1 → 2. The revert is then sent with the stale expectedVersion, so it gets 409 VERSION_CONFLICT whatever the id case. With the current version, an upper-case revert returns 200 and the lower-case replay returns 200 with a lower-case target (logs/diag-qa-a8-revert-version.txt). The Backend test covers revert NF-30 on sql.js, PGlite and pg. QA should read the version after mark-absent.
- NF-30 on PGlite is covered by the Backend test: all 3 routes × upper/mixed pass.
