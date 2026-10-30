# TASK P2-115s: Security recheck of NF-18 (P2-115b) on local main f5a52e12

- Owner: RG Security.
- Local synthetic only, with a throwaway pg on 55883. No demo port or DB was touched, and there are no production claims.
- Evidence: evidence/test-runs/2026-10-30-p2-115s-security-nf18-recheck/ (README.md, diff-review.md, logs).

## Result
- **Control 27c4e6de:**
  - Double release reproduced on sqljs, PGlite and pg: G1–G4, STD, X2, CLOSED, and 100% of race rounds.
  - Fixed-mode oracle fails loudly: BAD 148 / 151 / 398.
- **Target f5a52e12:**
  - Isolated strict oracle: 24/24 on every driver, BAD=0.
  - pg races: GR 24×2 + 12×3, D 24×2 + 12×3, STD 24×2. Exactly one release per round, and losers get strictly 409 ALREADY_CONSUMED with nothing written.
  - Lock stress 170 rounds: 0 × 40P01, 0 × 5xx, 0 hangs.
- **Regression:**
  - 15 earlier probes pass on all 3 drivers. For NF-11, setup was adapted to fresh dates; assertions are unchanged.
  - tsc 0 errors. cloud-api tests on sql.js and PGlite: 1255 pass, 0 fail, 1 skipped each. teacher-web 285/285, parent-web 79/79, contracts 228/228.
- No migration: database/ unchanged between 27c4e6de and f5a52e12.

## Dispositions
- **NF-18: CLOSED.** Every case passes on all 3 drivers. Availability residuals are tracked as policy items below and are not safety defects.
- **OBS-12: CLOSED.** 0 VISIT_MISMATCH in 36 pg delegate-race rounds (24×2 + 12×3) on the target, vs 5/24 + 2/12 on the control.
- **OBS-13: CLOSED for the delegation commit route.** A malformed reservationId gets 422 VALIDATION with 0 domain-table reads and 0 idempotency records. The only reads before it are auth plus the generic idempotency-replay lookup, so "before ANY DB read" is literally not met; "before any domain read" is met.
  - Residual (Low): the party-neutral path param `not-a-uuid` gives 404 RESERVATION_UNKNOWN, while the Backend handoff says 409.
- **OBS-11: OPEN (Low), unchanged.** Not in the P2-115b scope.
- **NF-14: still reproduces** (nf10 V7 8/8), unchanged.
- **RG-016, SEC-004: remain OPEN.**

## GO/NO-GO
**GO for a code-only demo restart to f5a52e12** (local synthetic). There is no migration and no schema change, and the product equals 45566bac.
- Run the restart under the existing runbook by the owner of the demo, not by Security.
- After the restart, do a demo refresh: start a fresh school date or a single session per date. Otherwise old same-date releases in the demo DB will now correctly refuse new releases, and that could read as a demo failure (see infra/DEMO_REFRESH_RUNBOOK.md).

## Policy items for Chandra
1. **Commit, then hold, leaves the student stranded.** held → only return_to_classroom / dismiss_other, and there is no API route for return_to_classroom. The committed S1 reservation blocks every other same-date session, so the student cannot be released through the system for the rest of the day. Retain is the only exit.
   - It also happens by race: hold vs handoff hit 76 of 150 stress rounds.
   - Standard mode behaves differently (handoff, hold, then S2 is allowed).
   - Decision needed: a recovery route, or a rule that a hold voids the commit.
2. **Closed sessions count** (fail-closed). Recommend keeping this.
3. **dismissed_other_method and absent do not count** as a release for the date. With no commit, a later session can release the student. Confirm that this is intended.
4. **Several active sessions per date are still allowed** (startSession unchanged). The NF-18 guard covers safety, but the S2 read model still shows the student as ready_for_pickup (dismissalService.ts:672). Teacher-web copy says "on this visit" (guardianPickup.ts:309), and RCC has no ALREADY_CONSUMED mapping.
5. Defence in depth: there is no DB-level uniqueness. A future ledger or unique constraint would be a migration.
