# TASK-P2-085t — teacher /pickup school scope (QA P2-085 F-T1)

Branch task/P2-085t-teacher-pickup-school-scope · base 696b45c · impl c4f82d3. Local only; nothing pushed or merged; cloud-api untouched.

## Leak and fix
The leak sources were hardcoded Oak SYNTHETIC_IDS used as defaults:
- pickup/page.tsx: initial visit (L92), default selection (L116), session/visit/student fallbacks (L331-338), and the Jordan shared-outcome banner.
- EnhancedVerifierPanel.tsx L63: the QR token prefill.

The fix adds src/lib/pickupSchoolScope.ts, keyed on ActorSession.schoolId (from /v1/me; sent as X-School-Id):
- Visits are filtered to schoolId === actor school.
- Default visit: the school demo visit, else the first in-school visit, else '' (empty state "No Enhanced visit for your school on this board"; Validate is disabled).
- The QR prefill and the Jordan banner are offered to Oak only. Pine gets a blank field and no banner.
- The panel is keyed on school:visit, so a stale token can't carry over.
- formatEnhancedDenial gives honest copy for CROSS_SCHOOL_DENIED and WRONG_SCOPE (no success wording; "nothing recorded").

Oak behaviour is unchanged: Jordan visit, QR prefill and banner.

## Checks
typecheck pass · unit 106/106 · build pass · integration 13/13 on temp :4285 with an isolated DB (see evidence/test-runs/2026-10-16-p2-085t-teacher-pickup-school-scope/).

## p2-057 skip verification (from code at 696b45c)
- **T1 (classroom_staff "Mark held"): skip justified.** DismissalCard renders Mark held only when allowHoldRetain = canUseHoldRetainControls(roles) (pickup_staff|rcc_operator, P2-060), and only in the classroom workspace. A classroom_staff-only actor never sees the button. Note that the button is not rendered at all, not rendered disabled, so the spec's "disabled" wording is inaccurate. The server contract also gives ROLE_DENIED. Recommendation: turn T1 into a passing negative assertion (button absent), and/or run positive hold under a classroom_staff+pickup_staff/rcc actor in /classroom. No such dual-role seed actor exists.
- **T3 (pickup retain of held Jordan): your understanding is correct, and the skip rationale is inaccurate.** P2-067 (80559aa) made only the Hold panel read-only. Retain is still an action for pickup_staff/rcc_operator: pickup/page.tsx passes onRetain to ready cards when allowHoldRetain, and RetainDialog is wired. The skip happens because P2-067 also added `!isHeldDismissal(d)` to the pickup readyList. A *held* row therefore has no DismissalCard on /pickup and no Retain path there. The spec already runs under a pickup role (userOakRcc), so changing the role won't help on /pickup. Held-Retain exists only on /classroom, which needs classroom_staff plus a pickup/rcc role. Verdict: the skip is a correct observation of the UI, but "Retain view-only since P2-067" is wrong. It points to a real product gap: a pickup-only actor cannot retain a held student from TeacherView. Product decision needed; not changed here.

## Gaps (reported, not fixed)
- Server: cross-school QR validate returns 200 valid:false WRONG_SCOPE, not CROSS_SCHOOL_DENIED. CROSS_SCHOOL_DENIED (403) occurs only when X-School-Id doesn't match the token's membership. Pine listVisits on the Oak session returns 404 SESSION_NOT_FOUND.
- The teacher UI is now scoped at the source, but server scoping already prevented any Oak data from reaching Pine. The leak was purely client prefill.
- No seeded Pine Enhanced session/visit exists, so the Pine non-empty path is unit-tested only.
- The Enhanced integration test isn't idempotent on a reused DB (needs a fresh DB).
