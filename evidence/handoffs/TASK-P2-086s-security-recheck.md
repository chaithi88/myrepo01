# TASK-P2-086s — Security re-check of Backend P2-086 (R-1, R-2, R-3) + OPEN-1 evidence

Reviewed commit: **`7b5e387fc8373c6c29d0dc66b1e6a0e32c0e5ebf`** (task/P2-086-security-fixes, rebased onto main 03c8cdc; 33937c3 no longer on any branch).
Branch: `task/P2-086s-security-recheck` (worktree `/workspace/rideguard-wt-security-p2086s`). Evidence: `evidence/test-runs/2026-10-16-p2-086s-security-recheck/`.
Synthetic/local only; no product change; no push/PR; no G1. **RG-016 and SEC-004 are NOT closed.** Merge is held pending Chandra's OPEN-1 decision (per Coordinator).

## Results (sql.js / PGlite / throwaway TCP pg :55875 — identical)
| Item | Result | Evidence |
|---|---|---|
| R-1 no reservation / reserved-not-committed / expired uncommitted / commit-id but delegation not consumed | **PASS** 403 AUTHORIZATION_INVALID, no write, no leak | R1-a, R1-b, R1-c; `dismissalService.ts:426-452` (query requires `release_commit_id IS NOT NULL`, `d.state='consumed'`, `consumption_release_commit_id = r.release_commit_id`), `:504-509` |
| R-1 commit for other student / other visit / other session / other school / wrong `delegationId` | **PASS** 403, no write | R1-d; predicate `:433-436`, delegationId `:442` |
| R-1 F-1 bypass (restricted/expired/unlinked guardian after arrival) closed at handoff | **PASS** 403 (reserve also 409 VISIT_MISMATCH) | R1-e ×3 |
| R-1 N-1 bypass (restricted/expired/unlinked creator after QR) closed at handoff | **PASS** 403 (reserve 409) | R1-f ×3 |
| R-1 valid delegate QR→reserve→commit→verify→handoff 200 (releaseCommitId = commit id) → confirm 200 | **PASS** | R1-g; `:512` |
| R-1 replay: same dismissal → 409 VERSION_CONFLICT; consumed commit for a second dismissal → 403 | **PASS** | R1-h; bound-commit check `:444-449` |
| R-1 concurrent triple handoff, one dismissal (3 rounds sqljs/pglite, 8 pg) | **PASS** exactly one 200, losers 409 VERSION_CONFLICT/INVALID_TRANSITION, 0×5xx | R1-i; in-tx recheck `:533-538` |
| R-1 concurrent commit-consumption ×2 | **PASS** one 200, one distinct commit id, 0×5xx | R1-j (pg loser sometimes 409 VISIT_MISMATCH instead of ALREADY_CONSUMED — cosmetic, low) |
| R-2 visit without child / other-session visit / dismissal bound to other visit — Standard and Enhanced | **PASS** 409 NOT_ASSOCIATED, no write | R2 ×2; `dismissalService.ts:395-409`, `:472-473`, in-tx `:533` |
| R-2 correct visit still works (both modes) | **PASS** 200 | R2; visit-less dismissal on a same-session visit carrying the child → 200 (P2-086a contract) |
| R-3 delegate pass after creator restricted/expired/unlinked | **PASS** outcome `unavailable`, mint `unavailable`/presentation null, no leak, no write; lift → `eligible` | R3 ×3; `claimPresentationService.ts:175-187` |
| R-3 staff QR validate after creator restricted/expired/unlinked | **PASS** valid:false GRANT_NOT_ACTIVE, neutral message, no visit_party row | R3 ×3; `authorizationProtocolService.ts:418-440` |
| Regressions: P2-084s-release, 084s, 083s, 082s*, 081s, 079s probes ×3 drivers | **PASS** | *082s N-2 restricted cases adapted (stopped earlier at QR by R-3) |
| cloud-api npm test | **757/757** sql.js, **757/757** PGlite | |
| tsc cloud-api / Teacher / parent-web / contracts | exit 0 / 99/99 / 33/33 / 160/160 | |
| Migrations | none in 03c8cdc..7b5e387 | |

P2-084s release probe now: S3/S4/E1/E2/E3/E5 refused (were bypasses); S1/S2 still released (C1, unchanged); D1 claim no longer eligible, QR invalid.

## OPEN-1 — spec-versus-implementation gap (awaiting Chandra; evidence only, no policy)
On 7b5e387, linked guardian, **no delegation**, Enhanced session: arrival (rcc) → **200**; reserve (`/v1/delegations/<random>/reserve-release`) → **404 NOT_FOUND**; reserve with the guardian's user id as `:delegationId` → **404 NOT_FOUND**; commit → **404 RESERVATION_UNKNOWN**; verified handoff → **403 AUTHORIZATION_INVALID**, nothing written.
- No delegation-less route: `register.ts:1381` (`/v1/delegations/:delegationId/reserve-release`), `register.ts:1419` (`/commit-consumption`); `reserveRelease` loads the grant first → 404 (`authorizationProtocolService.ts:512`); `release_reservation.delegation_id UUID NOT NULL` (`database/schema.sql:350`).
- Spec intends a guardian path: `docs/architecture/RG016_GUARDIAN_ARRIVAL_PROPOSAL.md:9` (reserve/commit pass when a visit_party names "(c1) a guardian"), `:86` (reserve/commit pass with "(c1) or (c2)"), `:88` (Enhanced handoff needs "a committed consumption"), `:94-97` (worked example: guardian Avery confirmed → "Reserve-release for Jordan on V1 now passes (c1)"), `:113` ("Enhanced reserve and commit pass (c) with a guardian row").
- Combined with R-1 (`dismissalService.ts:504-509`), an in-person linked guardian with no delegation cannot complete an Enhanced handoff.
- Correction: Security's earlier OPEN-1 (a) answer was wrong. The P2-079s C1b evidence used the delegation route (`probe-p2079s.test.mts:70`), so it never showed a delegation-less guardian commit.

## New findings (code; for Backend, severity proposed)
- **NF-1 (medium) — guardian arrival lets staff consume an unrelated delegate's grant.** OPEN-1b: guardian G arrives (c1 satisfied), then reserve + commit on an active delegation created by a different guardian, whose delegate never presented a QR → 200/200, handoff 200, that delegation becomes `consumed`. The family match (`authorizationProtocolService.ts:164-190`) is satisfied by any eligible party for the student, not by the party tied to the delegation being consumed. Effect: a delegate's one-time grant is spent, and the release is attributed to that delegation. This is also the only way a delegation-less guardian "gets through" today (Backend handoff TASK-P2-086.md OPEN-1). Any fix depends on OPEN-1.
- **NF-2 (medium, may be by design) — restriction after commit isn't rechecked at handoff.** R3-x: delegate QR → reserve → commit, then creator restricted → verified handoff **200**. `findCommittedConsumption` (`dismissalService.ts:426-452`) doesn't re-run `guardianEligibility`. The window is commit→handoff. Whether commit is the final authority point is for Chandra/Architect.
- Low: losing concurrent commit on pg sometimes returns 409 VISIT_MISMATCH instead of ALREADY_CONSUMED (R1-j). No double commit.

## Status of prior items
- R-1 **fixed**, R-2 **fixed**, R-3 **fixed** (verified above).
- C1 (Standard mode relies on staff for restriction/delegation; `dismissalService.ts:481` `authorizationValid = mode === 'STANDARD'`) — **unchanged** (S1/S2 still release).

## Open items
**Code defects (Backend):** NF-1, NF-2 (if Chandra rules commit isn't final), low R1-j code; RF-5/OPEN-A by-id delegation read/revoke (unchanged).
**Chandra decisions:** OPEN-1 (guardian Enhanced path without delegation; merge held), C1 (Standard-mode restriction check, spec 18 "still checks current eligibility"), NF-2 authority point, Q1–Q4 (incl. Q3/F-2 QR overwrite of guardian row), earlier restriction-scope decisions from P2-082s/083s.
**RG-016 and SEC-004 remain OPEN.** `docs/security/findings/SEC-004.md` unchanged. Demo DB (5432/rideguard_cloud) untouched.
