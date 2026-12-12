# TASK-P2-131c3 — Backend: NF-33 (INV-TERMINAL-VISIT-NO-AUTH), NF-30, NF-31

- Owner: RG Backend. Branch `task/P2-131c3-nf33-nf30-nf31` (local only; not pushed; **not merged to main**).
- Base: `730f537c`. Merged main `5a892535` (merge commit `abb5a8e0`) and `b1c87b50` (merge commit `cf76c72e`). Both are merges, not rebases.
- Date: Sat 2026-12-12, America/Chicago (CST). Synthetic data only. Evidence: `evidence/test-runs/2026-12-12-P2-131c3-backend/` (SUMMARY.txt).

## Changes (services/cloud-api only; no contract, migration, test-oracle or Security/QA file edited)

### NF-33: INV-TERMINAL-VISIT-NO-AUTH (design §15, handoff §13.1 / §13.2 item 1a / §14.4)
- New `src/services/terminalVisit.ts`: shared `TERMINAL_VISIT_STATES` (cancelled, exited, pickup_resolved), `assertVisitStateNotTerminal` (409 `INVALID_TRANSITION`, `Visit is ${state}`), and `refuseTerminalVisitInScope`. The latter is an early, read-only guard. It fires only when the visit exists in this school (and session, Enhanced where given). Otherwise it stays silent, so the existing NOT_FOUND / VISIT_SESSION_MISMATCH / MODE_NOT_ENHANCED precedence is unchanged.
- `authorizationProtocolService.ts`:
  - `assertVisitScope` refuses terminal visits after NOT_FOUND and VISIT_SESSION_MISMATCH. It runs in every write tx.
  - `assertVisitStudentLink` and `resolveRecordedParty` check the visit row state first, so a stale `visit_student` or `visit_party` never authorizes.
  - QR validate returns 409 ErrorBody (not 200 WRONG_SCOPE) for a terminal visit.
  - reserveVisitRelease, delegation reserve, commitReservation and delegation commit get the early guard before STUDENT_UNAVAILABLE. Their in-tx checks now run assertVisitScope before assertStudentAvailable.
- `verificationService.ts`: guard after 404 / ENHANCED_ONLY / body validation, before VERSION_CONFLICT. It is re-checked in the tx after the visit-party row locks.
- `guardianArrivalService.ts`: uses the shared set (behaviour unchanged) and adds an in-tx re-check.
- `dismissalService.ts` authorizeRelease / confirmPhysicalHandoff: Enhanced-only early guard (before STUDENT_UNAVAILABLE / NOT_ASSOCIATED), re-checked in the tx. `student_dismissal.visit_id` is never treated as authority on its own.
- Revert: new blocker `visit_party_on_cancelled_visit` (any visit_party source for that student and school date on a cancelled visit). It is ordered after `qr_presentation_validated` and before `already_released_on_date`. `qr_presentation_validated` is unchanged. A revert after a cancel with no party is still 200 and clears visit_id (test S).
- Zero writes on every refusal: the guards run before any insert, and routes store only success idempotency rows.

### NF-30
- exitVisit, cancelVisit, beginClearing, closeBatch and discardBatch lower-case a uuid-shaped path id at entry. The idempotency target, audit entity_id, outbox aggregate_id and payload ids are therefore the canonical lower-case DB id. Non-uuid ids are passed through unchanged, so the existing 404s still apply.

### NF-31 (closeBatch)
- Audit reason is `batch_closed_exit_confirmed`. after_state keys are unchanged: state, version, visitCount, physicalExitConfirmed, actorRole.
- Outbox payload: `visitIds` (sorted, lower-case), no `visitCount`, reasonCode `batch_closed_exit_confirmed`, fromState clearing, toState closed, const flags kept. It validates against `events/batch-closed.payload.schema.json` and matches the fixture shape.

### Not changed (per the 12:13 steering)
- The close checks in sessionService.ts:473-640 were not reordered.
- `otherMethod: null` stays in the dismissal DTO (now contract-legal per a7 §14.3).
- The T01 / p2048b investigation was dropped and its diagnostic file deleted. NF-28 and the J4.11 precedence are untouched.

### Tests (Backend-owned, new)
- `services/cloud-api/test/p2-131c3-nf33-nf30-nf31.test.ts`, run on sql.js, PGlite and pg (when RG_TEST_TCP_PG=1). It covers:
  - the terminal matrix (10 ops x 3 states, using fixtures for cells not reachable through product routes)
  - ROLE_DENIED / WRONG_SCOPE precedence
  - C2W-STALE-PARTY and test S
  - revert blocker order
  - NF-30 upper-case ids
  - NF-31 schema and key set
  - pg races, 8 rounds each

## Results (details and CT times in SUMMARY.txt)
- QA P2-131q run.ts (unmodified, pg): before 63/19/14/19 → after **82/0/14/19, derived_exit=0**. All 19 cells in QA's failure-classification.md went from failed to passed.
- §13.2 item 1a (30 cells): 22 passed and 8 not-run (QA declares them unreachable). Backend's test covers 7 of those 8 through fixtures. confirmPhysicalHandoff-cancelled is unreachable on both sides.
- QA canonical 11 (pg, b1c87b50): 123/123 pass.
- cloud-api full suite: sql.js+PGlite 1650 tests, 1649 pass, 0 fail, 1 skip. With TCP pg: 2082 tests, 2081 pass, 0 fail, 1 skip (a pre-existing declared skip). The 43 files with no pg leg are listed in tcp-notrun.txt.
- domain/state-machine 55/55, device-adapters 19/19, contracts 313/0, tsc domain and cloud-api clean.
- Security probes (unmodified, fixed): C2W-STALE-PARTY, NW-REASON and NW-SCHEMA pass on all 3 drivers. authz-revision passes 10/10 on all 3.

## Rulings needed (policy/contract, separate from defects)
1. **Standard-mode handoff guard.** §15 says "every Enhanced authorization write". The authorizeHandoff and confirmPhysicalHandoff guards are therefore Enhanced-only. Should Standard also refuse a terminal visit at handoff?
2. **qr_presentation_validated breadth (Q-A15).** As built it excludes only `checkpoint_confirm` (so `guardian_takeover` counts). The §15 text says "source qr_validate" but also "matching as-built". Left as built.
3. **NW-CANON on dismissal routes.** Revert, mark-absent and dismiss-other-method with an upper-case path id store a non-canonical `idempotency.target` on PGlite and pg. This is outside the NF-30 event list, so it was not changed. It is the probes' known open finding (exit 3) and needs a scoping decision.

## Technical observations (not Backend regressions)
- Security probe `p2-125s2-lazy-expiry-claims` has BAD(4) on all drivers. The same failures reproduce with the P2-131c3 changes stashed, so they predate this task (likely a stale probe expectation around lazy-expiry audit rows). Security should look at it.
- pg race c (cancel vs driver verification): the loser gets 409 STUDENT_UNAVAILABLE rather than INVALID_TRANSITION in this fixture. It is still a refusal with zero writes and 0 5xx.
