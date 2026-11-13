# P2-120e — Verification on a consumed grant after return-to-class

**Owner:** Architect (RG). **Branch:** `task/P2-120e-consumed-verification-ruling` from main `ce754743`. Tested product code is still `a2227ecb`.
**Recorded:** 2026-11-12 ~5:10 PM CT (America/Chicago). Local only; no push. Ruling + contract prose only; no Backend/QA/Security/RCC/Coordinator file edits; no new route or code.
**Input:** QA `evidence/test-runs/2026-11-07-P2-126b/QUESTIONS.md` item 1; `rulings-official-resume-rerun/RF5-consumed-verification-FINDING.json`; `tests/acceptance/p2-126b/rulings.mts` L100–114 (read on main `ce754743`).

## Verdict: **(b), low severity** — refuse; P2-120d was not over-strict

Not a release bypass and not release-blocking. It is an inconsistency plus an audit-integrity wart, fixed by a small Backend change that reuses existing **403 `AUTHORIZATION_INVALID`**. The wider policy question (verification after physical handoff / on any dead grant) is **OPEN for Chandra**; this ruling does not decide it.

## Facts (Backend `a2227ecb`, read-only)

1. **Binding.** `verificationService.recordDriverVerification` → `pickupPersonBinding.assertDriverPersonBound` resolves the recorded `visit_party` per child: guardian user id, or the **actual delegation id** (`pickupPersonId`, L8–13). Stored `person_ref` = that id. QA's row: `driverPersonId` = the consumed delegation id, revision 1 (revision is client-supplied, stored as given).
2. **Why 201.** `assertDriverPersonBound` L30 calls `recordedPickupEligible(..., committed = true)`. In `rf5Eligibility.ts` (L16–20) `consumed` counts as eligible when `committed` is true. That allowance exists so **commit → then verify** works (consumed is the state right after a delegate commit). It does not ask whether the commit is still **live**.
3. **Return-to-class** (`dismissalService.returnToClass`, L886–917): clears `release_commit_id`, sets `invalidated_at` on reservations, bumps `visit_party.recorded_at`, lists existing verification ids in the audit `invalidatedVerificationIds`. The grant stays `consumed` (history kept). A verification recorded **afterwards** is not in that list.
4. **Revoked / expired are already refused.** Matched party + non-eligible grant → 403 `AUTHORIZATION_INVALID` (P2-123b/c; QA's other 20 required cells pass). Consumed-with-invalidated-commit is the only dead-grant state that slips through.

## Could the row satisfy any later check? No.

- **Same grant / same party re-authorising:** consumed is terminal (`packages/domain/src/states/authorization.ts` L26–29, `consumed: {}`; INV-02). Reserve refused (grant not active), commit refused `ALREADY_CONSUMED` (`releaseCommit.ts` L102–103, L160–161) or `RESERVATION_EXPIRED` for the invalidated reservation (`authorizationProtocolService` L850). Delegation commit CAS `UPDATE … WHERE state='active'` plus the confirm-CAS re-read (L944–965) make a second consumption impossible. No path returns the grant to `active`.
- **Per-student-per-date guard** (`assertNoReleaseElsewhereToday`, `studentDateRelease.ts`): called from commit, handoff, confirm (L922, L1295; `dismissalService` L647, L690) — **not** from verification, and it need not be: verification consumes nothing.
- **New grant:** handoff counts a verification only if `person_ref` equals the current party's id **and** `recorded_at ≥ visit_party.recorded_at` **and** (delegate) revision equals the committed reservation's (`boundDriverVerification`, L497–558). A new grant has a different delegation id → never matches. After O2 takeover the party is the guardian and `recorded_at` is newer; a delegation-id claim is then 422 `DRIVER_PERSON_MISMATCH`.
- **Guardian party:** has no grant; same-party guardian re-authorisation after RTC legitimately records a verification (QA RTC-A passes). Unchanged.

## Audit / RCC misread

- **RCC/Teacher read paths:** `listVerificationsForVisit` has no route; RCC code only passes a `verificationId` to handoff (`apps/rcc/src/lib/handoffBlock.ts`, `useLiveWorkspace.ts`); no read of `driver_verification`. No RCC misread today.
- **Audit:** the write adds `audit_event` `driver_verification.recorded`, outcome `accepted` (`verificationService.ts` L93–99; QA: audit 60 → 61). It carries no delegation id or grant state, so an auditor reading it after a recorded return-to-class sees an "accepted" verification on a visit whose release staff cancelled. **Minor integrity concern** (misleading, not an authorization), and the reason to refuse rather than document.

## Why not (a)

- Item 15 (ADR-013 row 15, `DECISIONS.md` L166) and Q-RF5-D (`openapi.yaml` L1066–1078: "every later attempt re-runs the full checks", "new pickup needs fresh authorization checks") concern **release attempts** (arrival/reserve/commit/handoff). Both are met; neither says a verification must be accepted or refused. Accepting is therefore not *required* by item 15 — it is just what the code does.
- The contract I wrote in P2-120c (`openapi.yaml` L1608–1620) says a matched party with an "inactive grant" gets 403 `AUTHORIZATION_INVALID` on verification. As built that is true for revoked/expired only; for consumed-after-RTC it is not. Either the prose or the code must change; refusing matches specs/05 L18 ("expired, consumed, revoked … block release"), specs/03 L41 (changed authorization invalidates old verification context), RF-5 inventory P1 invalidating transitions (L108) and E11 ("Outstanding … fail"), and gives QA a single rule across revoked/expired/consumed.
- Cost of (b) is small and cannot weaken a downstream guard.

## Required behaviour (contract prose added: `openapi.yaml` `recordDriverVerification`, P2-120e, (b) NEW)

For a matched **delegate** party whose grant is `consumed`: accept only while a **live committed release** exists for (delegation, visit, student): `release_reservation.release_commit_id IS NOT NULL AND invalidated_at IS NULL`. Otherwise **403 `AUTHORIZATION_INVALID`** ("No committed release authorization for this dismissal and visit").

**Code choice.** `AUTHORIZATION_INVALID` already exists on this route for matched-but-ineligible (P2-120c). `ALREADY_CONSUMED` is the 409 commit/per-date code (wrong status and meaning here). There is no plain `TOKEN_CONSUMED` (only `INVITATION_TOKEN_CONSUMED`). No new code.

**Check order (unchanged except step 4 gains the live-commit test):**
1. 403 `ENHANCED_ONLY`, 400 `INVALID_VERIFICATION`, 409 `VERSION_CONFLICT` (pre-tx).
2. In tx: `lockVisitParty` for each visit child (sorted).
3. 422 `DRIVER_PERSON_MISMATCH` when no party resolves to the claimed id.
4. 403 `AUTHORIZATION_INVALID` when matched party is ineligible, **including consumed with no live commit**.
5. Insert + audit. Refusals write nothing (tx rollback; no idempotency record stored).

## Backend fix scope (Backend task; not done here)

- **Location:** `services/cloud-api/src/services/pickupPersonBinding.ts` `assertDriverPersonBound` only — after `recordedPickupEligible(..., true)` returns true for a party with `delegation_id`, if that delegation's `state = 'consumed'`, require the live-commit row above (visit, student, delegation); else treat as matched-but-ineligible (`rf5AuthorizationInvalid()`). Do **not** change `recordedPickupEligible` (shared by handoff/confirm, whose `committed=true` allowance is correct there).
- **No** schema change, no new route/code/role. Behaviour for guardian parties, active grants, and revoked/expired is unchanged.
- **Tests** (all three drivers; extend `pickup-person-binding-p2-123b` or a new focused file): (1) delegate commit → verify → 201 (regression: commit-then-verify); (2) delegate commit → return-to-class → verify → 403 `AUTHORIZATION_INVALID`, `driver_verification` and `audit_event` counts unchanged; (3) RTC → O2 takeover → delegation-id claim 422 `DRIVER_PERSON_MISMATCH`; (4) guardian RTC → same-party re-authorise → verify 201; (5) revoked/expired still 403; (6) race: RTC vs concurrent verification, 12 pg rounds — legal outcomes only (verified-before-RTC is in `invalidatedVerificationIds`; after RTC is refused), never a usable post-RTC row for the consumed grant. QA's `RF5-crossproduct-consumed-verification-fresh` then passes unmodified (4xx + business tables unchanged).
- Severity low; **not** a gate for P2-125s NF-14 unless Security chooses to include it.

## Interim fail-safe (until Backend lands) — OPEN

- No code change needed for safety: reserve, commit, handoff and confirm-physical stay refused (QA FINDING JSON).
- QA keeps the cell **failed / known deviation**; oracle not weakened.
- RCC, audit tooling and Security must treat `driver_verification.recorded` as an **observation, never an authorization**; authorization is the committed release (`release_commit_id`) only.

## OPEN for Chandra (not decided here)

Whether a driver verification may be recorded at all on a dead or finished pass beyond this consistency rule — specifically **after physical handoff** (`handed_over`; a live commit row remains, so the fix above would still accept it) and for other non-live grants. Needs a product decision; current behaviour is fail-safe because nothing downstream uses it.

## Could not verify

Backend/QA suites not re-run (read-only inspection of `a2227ecb` and QA artifacts on `ce754743`); QA's own worktree not needed. The race outcome in test (6) is reasoned from `lockVisitParty` plus RTC's `UPDATE visit_party`, not executed. Authorization-revision (client-supplied, not validated against the grant) is pre-existing and out of scope.

## Update (P2-120f, 2026-11-12)

Backend implemented the Backend fix scope above as P2-123e (fix commit `617f41cd`; `pickupPersonBinding.ts`). The `recordDriverVerification` contract block is now labelled **(a) as built**. The wider verification-after-handoff question is tracked as **Q-VH1** in `docs/delivery/OPEN_DECISIONS.md`. No sentence in this ruling says lazy expiry is audited (it does not mention it); lazy-expiry audit wording is corrected in `P2-120d_QA_P2-126_RULINGS.md` and designed in `P2-120f_AUTHZ_REVISION_AND_AUDIT_COVERAGE.md`.
