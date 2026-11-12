# TASK-P2-123e — Consumed-grant verification (ruling b)

P2-123e — consumed-grant verification (ruling b)
Recorded: 2026-11-12 17:23:24 CST
Worktree: /workspace/rideguard-wt-backend-P2-123e
Branch: task/P2-123e-consumed-verification
Base main: c0bd7f40f4bf076b241fdf2c73f2f900c4968f56 (verified; git remote empty; local only)
Repro commit: df3619d048ba518563cae4199f81946f65f7acaa
Fix commit: 617f41cdba4b980b43ed964e16850a65c6b691f6
tsc DbParam coerce: ad4d0259ef5f1e695a2adfdecf843a0e1cbd57bc
Evidence commit follows; see git log -1 for delivery SHA.

Setup (CST, America/Chicago UTC-6):
- worktree created 2026-11-12 17:15:30 CST from c0bd7f40
- plain npm ci exit 0 at 2026-11-12 17:15:43 CST
- domain build exit 0
- throwaway TCP pg 127.0.0.1:55340 started 2026-11-12 17:18:09 CST (user rg_p2123e, root /tmp/pg-p2123e, native from /workspace/rideguard-tools/embedded-pg-18.4). Fail-loud, not 5432, not rideguard_cloud.

Ruling implemented: docs/architecture/P2-120e_CONSUMED_VERIFICATION_RULING.md option (b).
Change only in services/cloud-api/src/services/pickupPersonBinding.ts assertDriverPersonBound.
After recordedPickupEligible(..., true) succeeds for a matched delegate party, if the grant state is consumed, require a live release_reservation for (school, tenant, delegation, visit, student) with release_commit_id IS NOT NULL AND invalidated_at IS NULL; otherwise rf5AuthorizationInvalid() (403 AUTHORIZATION_INVALID) in the existing eligibility step after DRIVER_PERSON_MISMATCH.
recordedPickupEligible unchanged. No schema/migration, route, role, or contract changes. Refusals write nothing (no verification row, no audit, no idempotency record).

Before (pristine product, failing tests committed; 2026-11-12 17:18:30–17:18:34 CST):
  File services/cloud-api/test/consumed-verification-p2-123e.test.ts, 7 cases × 3 drivers = 21 tests, 17 pass, 4 fail.
  sql.js: 6 pass / 1 fail (return-to-class then verify still 201)
  PGlite: 6 pass / 1 fail (same)
  TCP pg: 5 pass / 2 fail (same sequential 201, plus 12-round race: at least one RTC-first round still returned 201 and was not in invalidatedVerificationIds)
  Passing before the fix: commit→verify 201; RTC→O2 takeover→delegation-id 422; guardian RTC re-auth 201; revoked 403; expired 403.

After fix (2026-11-12 17:19:06–17:19:09 CST, and again after tsc coerce 21/21):
  sql.js: 7 pass / 0 fail
  PGlite: 7 pass / 0 fail
  TCP pg: 7 pass / 0 fail
  Total 21/21.

Race outcomes (legal: verify 201 only if listed in RTC invalidatedVerificationIds; or verify 403 with no new row):
  sql.js 4/4: verify 201, rtc 200, listed
  PGlite 4/4: verify 201, rtc 200, listed
  TCP pg 12/12: verify 201, rtc 200, listed
  The RTC-first 403 path is covered by the sequential test (and was the pre-fix pg race failure). Concurrent verify and RTC serialize on the existing visit_party row lock (verification lockVisitParty; return-to-class UPDATE visit_party in the same transaction as reservation invalidation). No change outside pickupPersonBinding.ts was required for that serialization.

Focused 3-driver (include TCP pg 55340), 2–3 files at a time, 2026-11-12 17:19:38–17:20:30 CST:
  consumed-verification + pickup-person-binding-p2-123b + security-fixes-p2-086: 99/99
  standard-rf5-p2-123c + student-once-per-date-p2-115b + list-eligibility-p2-084: 216/216
  security-fixes-p2-056 + security-nf9-11-p2-101 + session-recovery-p2-123d: 119/119

Full default sql.js + PGlite suites, 87 files in chunks of 3, started 2026-11-12 17:19:38 CST, totaled 2026-11-12 17:21:51 CST:
  1486 tests, 1483 pass, 2 fail, 1 skip, 0 cancelled.
  The 2 failures are both "unknown state with every other row terminal" in disposition-unknown-state-r4-p2-094.test.ts (sql.js and PGlite). newSession('2026-11-12') then starts the session and gets 409 (SESSION_DATE_ACTIVE): SEED_SCHOOL_DATE is computeSeedSchoolDate() in America/Chicago, which is today 2026-11-12, and the seed already has an active Oak session for that date. Reproduced alone on this branch (6 tests, 4 pass, 2 fail) with no product path through assertDriverPersonBound. Pre-existing calendar collision; the P2-094 test was not edited.

Contracts: 253 pass, 0 fail.
cloud-api tsc --noEmit: exit 0 after the DbParam string coerce (ad4d0259). Domain build exit 0.

QA cell RF5-crossproduct-consumed-verification-fresh:
  Located in tests/acceptance/p2-126b/rulings.mts (unmodified). Ran with P2126_FILTER only, against this worktree API on 127.0.0.1:45340 and the same throwaway pg 55340 (not demo ports, not the hardcoded P2-126b run.py cluster). Passed, 2026-11-12 17:20:58–17:20:59 CST. 4xx + business tables unchanged, as required. QA acceptance tests were not edited.

tests/state-machine: NO EDITS (QA-owned). No QA-owned acceptance test edits.

Policy / open items (not decided here):
  Q-RF5-A/B remain fail-closed as previously built; not changed.
  Architect P2-120e leaves OPEN for Chandra whether verification may be recorded after physical handoff (a live commit row would still remain, so this fix would still accept that case) or on other dead grants beyond consumed-without-live-commit.
  Item 10 (rcc_operator Hold/Retain): not touched.

No credentials in evidence after sanitization (QA http.jsonl / api.log token values redacted; guard URLs not copied; migrate already masked).

## QA-owned paths
- tests/state-machine: NO EDITS. QA review not required for that tree.
- tests/acceptance/p2-126b/rulings.mts: not modified; cell run only.

## Product change
Only `services/cloud-api/src/services/pickupPersonBinding.ts` function `assertDriverPersonBound`.
`recordedPickupEligible` is unchanged so handoff/confirm keep their committed=true consumed allowance.

## E-line mapping (relevant)
- E16: this file plus pickup-person-binding-p2-123b (3 drivers).
- E11: session-recovery-p2-123d (focused 3 drivers) plus the new RTC→verify refusal.
- E8: Enhanced verification/handoff regressions in the focused 086/101/123b/123e runs.
- Other RF-5 use points unchanged by this patch.

## Delivery
Local only; no push or merge. Branch may be merged after Coordinator review. Do not use demo ports or rideguard_cloud.
