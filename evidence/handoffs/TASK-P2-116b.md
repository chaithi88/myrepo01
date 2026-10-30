# TASK P2-116b: stale delegate visit_party row blocks a guardian arrival (liveness)

Owner: Backend. Local only, synthetic data, no push or merge. Worktree `/workspace/rideguard-wt-backend-p2116b`, branch `task/P2-116b-stale-party-arrival`, base main `51ceca76`. P2-115b is merged there: `45566bac` is an ancestor, via merge `f5a52e12`, and Architect P2-097s `d1e97e8c` is in too. Evidence: `evidence/test-runs/2026-10-30-P2-116b/SUMMARY.txt`. All times are CDT.

## Outcome: STOPPED before implementing (policy and contract, not a clear defect)
The repro is committed and fails loud on all 3 drivers. I did not change the product code, because the right behaviour depends on policy:
1. **The current 409 is the contracted, Chandra-approved behaviour.** openapi `confirmGuardianArrival` (P2-076 / ADR-012, approved ~9:30 PM CT 2026-10-15) says: "A different existing party (another guardian, **or a delegate written by QR validate**) is 409 `VISIT_PARTY_CONFLICT` and the existing row is kept." Any fix changes a frozen contract, which Architect owns, and an approved ADR-012 behaviour.
2. **It is the mirror image of Q3, which is still OPEN for Chandra.** Q3 asks whether QR validate may replace an unbound guardian row. As built, it does. `docs/delivery/OPEN_DECISIONS.md:64` recommends "Refuse with conflict", which is the opposite direction. Letting a guardian displace a validated-but-unreserved delegate (case A1) is exactly the example the brief told me to stop on.
3. **Architect P2-097s agrees:** "Owner: Backend/Security + Chandra (ADR-012 behaviour), not a contract change here."

## Repro (commit `08362f62`; `services/cloud-api/test/stale-party-arrival-p2-116b.test.ts`)
Same results on sql.js, PGlite and TCP pg. With `RG_P2116B_EXPECT=fixed` (the default) 6 of 18 tests fail; with `baseline`, 18 of 18 pass.

| case | setup at VR | guardian arrival now | liveness expectation |
|---|---|---|---|
| A1 | delegate QR-validated, never reserved | 409 VISIT_PARTY_CONFLICT | 200/201 (**FAILS**) |
| A2 | validated and reserved, reservation expired | 409 VISIT_PARTY_CONFLICT | 200/201 (**FAILS**) |
| A3 (observed) | reserved, delegation revoked, reservation uncommitted and unexpired | 409 | not asserted (see O2) |
| C1 control | live (pending) delegate reservation | 409, nothing written, row kept | same (pass) |
| C2 control | delegate committed | 409, nothing written, row kept | same (pass) |
| C2b control | committed, then past expires_at | 409, nothing written, row kept | same (pass) |

There is no reservation-release route. A pending delegate reservation dies early only by expiry (A2) or by revoking the delegation (A3).

## Options for Chandra + Architect (none implemented)
All of these keep every authorization check. Arrival stays the c1 family-match input only and never reserves, commits, authorizes or hands over. No option overwrites a live or committed reservation, so C1, C2 and C2b stay 409. None needs a migration.
- **O1: supersede any unbound delegate row.** This is the guardian-side mirror of QR-validate's as-built Q3 replace.
  - In the arrival transaction: take `lockVisitParty` (the same pg row lock that delegate reserve takes, `authorizationProtocolService.ts` reserve tx), then re-read the row. If it is a delegate row and `partyHasLiveReservation` is false, update the row in place to the guardian (source `checkpoint_confirm`, actor and role stamped).
  - Write an audit row `guardian_arrival_replace` with `before_state` set to the delegate row.
  - Fixes A1, A2 and P2-097s L/L2. A1 then means a delegate who still holds a usable grant loses the binding and must re-validate. Re-validating replaces the guardian row again if that row is unbound, so the last writer wins and every write is audited.
- **O2: supersede only dead delegate rows.** Same mechanism, but only when there is no live reservation and the grant can no longer be used here: the delegation is not `active` (consumed, revoked or expired), is outside its window or date, or its reservation at this visit expired. A3's pending reservation would also need to count as dead when its delegation is not active.
  - Fixes A2, A3 and L/L2 without ever displacing a delegate whose grant is usable.
  - **A1 stays blocked** while the grant is active.
- **O3: keep the 409 and add an explicit, audited recovery.**
  - One way is a staff "clear arriving party" action (ties to the open Q4, "who corrects a mistaken confirmation").
  - Another is to time-box a delegate row with no reservation, for example treating it as unbound after the reservation TTL, computed from `recorded_at`. Neither needs a migration.
  - This needs a new contract either way.
- **O4: status quo.** The behaviour is contracted. There is no route that clears a `visit_party` row today. Whether staff can work around it by re-queuing the car as a new visit is untested.

**What happens to the stale row (O1/O2): supersede it in place.**
- This is the same idiom as `recordDelegateVisitParty`'s Q3 replace. It keeps the unique (visit, student) row and its id, so the `release_reservation.visit_party_id` FKs stay valid.
- The audit trail is kept in `audit_event` (`before_state` = the delegate row, `after_state` = the guardian).
- Expired reservations that still point at the row stay dead: commit returns `RESERVATION_EXPIRED`, and the party check now fails closed with `VISIT_MISMATCH`.
- Deleting the row would orphan those FKs. Adding a "superseded" mark would need a column, which means a migration.

**Race safety (O1/O2).**
- Delegate reserve already takes `lockVisitParty` and re-runs `assertEnhancedVisitBinding` in its transaction. A guardian supersede under the same lock is therefore serialised with it:
  - If reserve wins, the reservation is live and the guardian gets 409.
  - If the guardian wins, the delegate-route reserve gets 409 `VISIT_MISMATCH`, because the recorded party is no longer that delegation.
- QR validate also takes the lock.
- The P2-115b per-student advisory lock is not needed. It guards commit, handoff and confirm per date, not the party row, and arrival writes no release.
- Under P2-097s L (delegate committed at VS), a guardian superseding at VR still cannot release: the commit and handoff there get 409 `ALREADY_CONSUMED` (P2-115b).

**Suggested recommendation for Chandra:** O2 if "never displace a delegate who can still pick up" wins, which matches the Q3 recommendation to refuse. O1 if symmetry with the as-built QR replace wins. In both cases, Q3 and this question should be decided together.

## D1/D2 corrections to P2-115b (docs only)
These are written up in `evidence/handoffs/TASK-P2-115b.md` ("Correction — 2026-10-30"), commit `1315a084`, and verified by the SQL-traced probe `probe-d1d2.test.mts` (3 drivers, 12/12).
- **D1:** the 422 comes after `resolveActor`, which reads `app_user` and `membership`, and after the `beginIdempotent` read of `idempotency_record`.
  - It comes before any transaction and any reservation, delegation or grant read.
  - It stores no record; the same key with the same malformed body gives 422 again.
  - On a key that holds a stored 200, the same body replays as 200 `replay: true`, and a malformed body gets 409 `IDEMPOTENCY_KEY_REUSE` first.
- **D2:** a non-uuid id on the party-neutral commit gives **404** `RESERVATION_UNKNOWN`. The same 3 reads happen and nothing is stored.
- **Also found:** P2-115b SUMMARY.txt:27 said the pre-fix sql.js result was "409" where the log shows 404. The OBS-13 source comment still says "before any DB read"; it is not edited because this task is docs only.

## Contract notes (no contract edits made)
- If O1, O2 or O3 is chosen: the `confirmGuardianArrival` text "a delegate written by QR validate is 409 … row kept" changes, and a new audit action is needed.
- D1/D2 are already as contracted by P2-097s; nothing more is needed.
