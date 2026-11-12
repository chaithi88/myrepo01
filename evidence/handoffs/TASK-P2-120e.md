# TASK-P2-120e — consumed-grant verification ruling (docs only)

**Owner:** Architect. **Branch:** `task/P2-120e-consumed-verification-ruling` from main `ce754743` (tested code `a2227ecb`). Local only; no push.
**Recorded:** 2026-11-12 ~5:10 PM CT.

**Verdict: (b), low severity.** P2-120d was not over-strict. A verification on a consumed delegate grant after return-to-class (201 today) must refuse with existing **403 `AUTHORIZATION_INVALID`**. Not a release bypass; downstream refusals hold. Reasoning, facts, citations, check order: `docs/architecture/P2-120e_CONSUMED_VERIFICATION_RULING.md`.

**Backend fix (not done here):** `pickupPersonBinding.ts` `assertDriverPersonBound` only — for a matched delegate party with a `consumed` grant, require a live commit (`release_commit_id` non-null, `invalidated_at` null) for (delegation, visit, student). No schema/route/code change. Tests on 3 drivers listed in the ruling.

**Files:** new ruling doc; amendment note appended to `docs/architecture/P2-120d_QA_P2-126_RULINGS.md`; `openapi.yaml` `recordDriverVerification` prose (P2-120e, (b) NEW); `validate-schemas.mjs` (one check extended inside the existing NF-14 run; count unchanged); this handoff.

**Interim fail-safe (OPEN):** no change needed for safety; QA keeps the cell failed; RCC/audit must treat `driver_verification.recorded` as observation, not authorization.

**OPEN for Chandra:** verification after physical handoff / on any other dead grant.

**Could not verify:** suites not re-run; race test reasoned not executed.
