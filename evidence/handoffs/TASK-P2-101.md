# TASK-P2-101 — Security P2-091s NF-9 (Q3-independent parts), NF-10, NF-11 (Backend)

- **Base:** `51f795628d31b2e1310fe436877cc053a27985c2` (main incl. P2-094 + P2-094b). Work started on
  f720621; the branch had no commits when the base moved, so it was fast-forwarded to 51f7956 (no
  conflicts; P2-094 touched none of the files changed here). Pre-fix runs were repeated at 51f7956.
- **Branch / worktree:** `task/P2-101-security-nf9-11` in `/workspace/rideguard-wt-backend-p2101`.
- **Impl commit:** `6d3d2f50434bbd45f2070ea98af2167548d0c7dd`. Tip = the evidence commit that adds this file.
- Local only: no push or merge. Demo and ports 4000/4100/3002/3003/5173/5432 untouched. No seed, role or
  migration changes. Contract not edited. Synthetic data only. C (refusal audit) and OPEN-A unchanged.

## Changes (services/cloud-api)

### NF-9 — `authorizationProtocolService.recordDelegateVisitParty` (QR validate)
- (a) **Atomic.** One transaction: no-op `UPDATE visit_party` row lock → `INSERT … ON CONFLICT (visit_id,
  student_id) DO NOTHING` → if not inserted, re-lock (the row may have been committed by a concurrent
  first writer while the INSERT waited) and re-read → decide. One retry on a unique violation. The
  party-neutral and delegation-route reserve transactions take the same visit_party lock first, so a
  reserve and a QR serialize.
- (b) **Bound rows are never re-pointed.** If the existing row is referenced by a release_reservation that
  is committed, or uncommitted and unexpired (`visit_party_id = row` or legacy `visit_party_id IS NULL`
  for the same visit+student) → **409 `VISIT_PARTY_CONFLICT`** (existing frozen code/message from
  guardian arrival), nothing written (no row, audit, outbox or idempotency record). The same delegation
  re-validating its own row is an idempotent 200 with no write.
- (c) **Attribution + audit.** Every QR party write sets `actor_id`, `actor_role` (pickup_staff >
  enhanced_verifier, same preference as guardian arrival) and `source='qr_validate'`, and writes one
  `audit_event` (`entity_type='visit_party'`): `visit_party.qr_validate_record` (new row) or
  `visit_party.qr_validate_replace` (before_state = the replaced party incl. its old actor_role/source).
- (d) **Q3 unchanged.** Bare "guardian arrived, no live reservation, then QR" still replaces the row in
  place (now attributed + audited). Reverse direction (guardian arrival over a delegate row) still 409.

**Q3 dependency finding:** (b) did **not** require deciding Q3. It only refuses when the row is bound to
a pending/committed reservation; the unbound case keeps today's overwrite. Boundary to note for Q3: once a
guardian reservation **expires** uncommitted, the row is unbound again, so a QR can still replace it
(tested and documented as the bare-Q3 direction).

### NF-10 — `dismissalService.authorizeRelease` (Enhanced handoff)
With a committed consumption, a verification counts only if it is on this visit (and the named
`verificationId`, if given), **and** the current `visit_party` row names the committed party (same row id
when the reservation is bound), **and** `verification.recorded_at >= visit_party.recorded_at`, **and** for
a delegate party `verification.authorization_revision` = the committed reservation's revision (guardian
path has no grant revision, Q-B). Otherwise **403 `DRIVER_VERIFICATION_REQUIRED`** (existing code). Chosen
over `AUTHORIZATION_INVALID` because the authorization (commit) is valid; what is missing is a verification
of the current context (spec 03:41, INV-04), and the contract already orders DRIVER_VERIFICATION_REQUIRED
first. **Check order unchanged** (NOT_ASSOCIATED, VISIT_DISASSOCIATED, DRIVER_VERIFICATION_REQUIRED,
AUTHORIZATION_INVALID); without a committed consumption the old visit-level verification check applies, so
"verified, no commit" still returns AUTHORIZATION_INVALID. The check is re-proved inside the write
transaction. `recordDriverVerification` now writes `recorded_at` from the app clock (same clock as
visit_party.recorded_at). No other check loosened.

### NF-11 — `authorizationProtocolService.commitConsumption` (delegation route)
A prior commit found by `(school_id, idempotency_key)` is replayed only if it is this route's delegation
**and** the requested reservation. Otherwise **409 `IDEMPOTENCY_KEY_REUSE`** (existing code; same message
as the route-level reuse), nothing written, no foreign ids in the body. Same delegation + reservation + key
still replays (`replay: true`).

## Tests
- New `test/security-nf9-11-p2-101.test.ts` (18 cases per driver; `RG_P2101_DRIVERS`, `RG_P2101_RACE_ROUNDS`).
- `guardian-reserve-commit-p2-088.test.ts`: D2/Q3 and D4 now expect QR 409 VISIT_PARTY_CONFLICT (nothing
  written); the NF-1 commit VISIT_MISMATCH defence is still exercised via a synthetic direct row re-point.
- `enhanced-seed-p2-015.test.ts`: the seeded pre-party verification is now refused (403
  DRIVER_VERIFICATION_REQUIRED); the test records a fresh verification via the API and hands off 200.

## Results (evidence/test-runs/2026-10-25-p2-101/, SUMMARY.txt)
| Run | Result |
|---|---|
| Pre-fix @51f7956, new file, sql.js + PGlite (`01-…`) | 8/36 pass, **28 fail** |
| Pre-fix @51f7956, new file, TCP pg, 24 rounds (`02-…`) | 4/18 pass, **14 fail**; NF-9a race: **16 × HTTP 500**, 41 attribution + 41 audit mismatches |
| (also pre-fix @f720621, `prefix-at-f720621/`) | same 28 / 14 fail; pg race 13 × 500 |
| Full cloud-api sql.js (`10-…`, conc 3) | 958 tests: 957 pass, 0 fail, 1 skipped (existing P2-094 SKIP) |
| Full cloud-api PGlite (`11-…`) | 958: 957 pass, 0 fail, 1 skipped |
| New file sql.js + PGlite spec (`12-…`) | 36/36 |
| TCP pg new file, 24 rounds (`20-…`) | 18/18 |
| TCP pg P2-088 regression (`21-…`) | 24/24 |
| TCP pg race repeat, 2 × 30 rounds (`22-…`) | 2/2 each |
| typecheck all (`30-…`) | exit 0 |
| contracts (`31-…`) | 190 passed, 0 failed |
| tests/acceptance sql.js (`40-…`, extra) | 152/152 |

**Race results (pg, post-fix):** NF-9a (arrival vs 1–2 QRs on a fresh visit) 24 + 30 + 30 rounds × 2
shapes: 0 × 5xx, exactly one row every round, 0 attribution mismatches, 0 unaudited writes (losers get 200
or 409 VISIT_PARTY_CONFLICT). NF-9b (party-neutral reserve→commit vs staggered QR→delegation reserve→commit)
24 + 30 + 30 rounds: 0 × 5xx, **0 mixed bindings**, ≤1 commit per visit; QR refused 14/20/19 times (row
bound), replaced 10/10/11 times (QR first, unbound). A first post-fix probe found a lost-before-state under
pg READ COMMITTED (two QRs both replacing the arrival row); fixed by re-locking after ON CONFLICT.

TCP pg: throwaway embedded PostgreSQL 18.4 on 127.0.0.1:55101 (user rg_p2101, per-run DBs via the guarded
harness; never 5432 / rideguard_cloud). Torn down, `/tmp/p2101-pg` removed (`pg-stop.txt`). URLs redacted.

## Open items / follow-ups
1. **Contract (Architect):** `validateQrPresentation` lists only 200/400/413. It now can return **409
   `VISIT_PARTY_CONFLICT`** (frozen code). Needs adding. Delegation `commit-consumption` 409 list should
   name `IDEMPOTENCY_KEY_REUSE` for the foreign-key replay case. Handoff text (P2-097b "any verification on
   that visit") should describe the NF-10 binding. New audit actions `visit_party.qr_validate_record` /
   `visit_party.qr_validate_replace`.
2. **Person binding not done (Chandra / Architect):** `driver_verification.person_ref` is free text with no
   contracted mapping to the committed party (authorized_driver refs differ from verification refs), so
   NF-10 binds by party + time + revision, not person identity.
3. **Q3 (Chandra):** unchanged; see the expired-reservation boundary above.
4. **Demo impact:** the seeded verification on visitOakEnhanced predates any recorded party, so after a
   QR/arrival the demo needs a fresh driver verification before handoff (teacher-web EnhancedVerifierPanel
   already records one after QR validate). No seed change made.
