# NEW-STRAND-HOLD severity (policy residual for Chandra item 15)

## Observed (independent probe @ a2227ecb, 3 drivers)
1. `returnToClass` API requires `state === 'release_authorized'` → else `409 INVALID_TRANSITION`.
2. Commit (electronic reservation consumption) leaves dismissal in `ready_for_pickup` until Enhanced handoff → `release_authorized`.
3. **Commit then Hold** → state `held`. Return-to-class **refuses**. Domain SM allows `held → return_to_classroom`; API does not.
4. **Hold then Retain** → `dismissed_other_method` with retain detail. **Retain from held: 200.**
5. `releaseAvailability` / item 15: `absent` and `dismissed_other_method` → `409 STUDENT_UNAVAILABLE` on reserve/commit/handoff/confirm for car pickup that school-date. So **Retain is terminal for legitimate later car release that day** (not a recovery back to pickup).

## Severity confirmation
- **Safety:** not a bypass of release accounting or handoff integrity. No double release. **Not High.**
- **Availability:** commit+hold without Retain leaves the student **stranded** in-system for car pickup (cannot return-to-class; per-date commit may block other paths). **Medium (availability).**
- **Hold→Retain:** recovers staff disposition intent but **does not** restore car-pickup availability that day — consistent with Chandra item 15 text on dismissed-another-way. **Policy residual**, not a Security defect to “fix” unilaterally.

## Chandra call (do not decide here)
Whether return-to-class should accept `held` (align API with domain), or hold should void/invalidate the commit, or Retain remains the only exit after hold. Labelled **NEW-STRAND-HOLD / item 15 residual**.
