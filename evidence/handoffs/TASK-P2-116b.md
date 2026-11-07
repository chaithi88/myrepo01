## Resumed implementation — 2026-11-07 (CST), decisions 1 and 16

This section supersedes the Oct 30 policy STOP below. Chandra approved explicit O2 takeover; ordinary arrival must still refuse another party. Local only; no push/merge. Rebased the original four local commits from `51ceca76` onto `ff21cd41`: the requested `501fe3e2..ff21cd41` diff is four delivery/status docs, no services or packages. No remote exists. `npm ci` exit 0. Branch remains `task/P2-116b-stale-party-arrival`, worktree unchanged.

### SHAs and design
- Rebased historical tip: `0c79ae2e` (old `c8ed2a98`).
- `e0d0b284`: decision-based failing-first tests and 3-driver pre-fix log (48 tests, 18 pass, 30 fail).
- `f5c4f521`: explicit takeover and Q3 refusal; no migration.
- `737ccb9d`: exact P2-120a alignment and idempotency/replay guard.
- New `POST /v1/visits/:visitId/guardian-takeover`, same roles as ordinary guardian arrival (`pickup_staff`, `enhanced_verifier`), strict `{studentId, guardianUserId}` body, required Idempotency-Key.
- Transaction takes existing `lockVisitParty` (also used by delegate reserve and QR validate), then P2-115b student advisory lock to serialize with commit/handoff. Rechecks school, visit/session, association, guardian restriction, physical handoff, pass/reservations, guardian eligibility before write. Lock order has no inversion: handoff takes student lock and does not take the party row lock; commit locks its reservation then student lock and only reads party state.
- Pass must be revoked/expired/consumed, or its window ended. Merely having an expired reservation while the pass is still usable is NOT sufficient. Unrecognized/missing grant state fails closed.
- Conservative outstanding-reservation gate: every reservation at this visit/student must be expired and uncommitted (including legacy NULL party refs). Even a revoked pass's not-yet-expired reservation is refused until TTL expiry. No auto-revoke, deletion, or force invalidation of history. This is a safe narrower gate, not a claim that a revoked reservation could actually commit; Coordinator/Security should review this deliberate wait-for-TTL behaviour.
- Any committed permission on this school date, or a dismissal with release permission / physical handoff on this school date, blocks takeover (including other same-date visits and closed sessions). Physical refusal is `HANDOFF_ALREADY_CONFIRMED`; live/committed permission is `TAKEOVER_NOT_ELIGIBLE`. Different guardian/competing party remains `VISIT_PARTY_CONFLICT`.
- Supersede the same party row in place (stable id preserves old reservation references), stamp actor/time/role/source=`guardian_takeover`, write `visit_party.guardian_takeover` audit with full before/after, and store the idempotent response in the SAME transaction. Grant/reservation/verification rows are preserved. Old reservations remain expired; old pass cannot be restored through QR because Q3 now refuses every different party.
- New response matches Architect: `{visitId,studentId,partyType:'guardian',source:'guardian_takeover',grantRevived:false,visitPartyId}`. No authorization/handoff is granted by arrival/takeover. New guardian reserve+commit and, for Enhanced, fresh verification are required; old verification predating party change is unusable.
- Same-key takeover replay revalidates guardian eligibility, school/session and physical-handoff gate, and requires the current guardian party still to match; no second audit/write. Different body on key -> `IDEMPOTENCY_KEY_REUSE`. This is fail-closed for the NEW endpoint. Existing route replay/by-id policies remain for P2-123c (not claimed fixed here).
- Q3: QR revalidation of the same delegation remains idempotent. ALL different existing parties now refuse 409 `VISIT_PARTY_CONFLICT`, pending reservation or not. Ordinary guardian arrival never takes over.

### P2-120a alignment / policy boundaries
Read full Architect handoff at `7c2faf78` and OpenAPI at `1deb2405`. Did NOT cherry-pick contract commits; aligned code to them. Ran base contracts and the Architect contracts from an isolated git-archive snapshot with required docs/handoffs (252 pass, 0 fail).
Exact endpoint codes/check order/shape/source/audit aligned to P2-120a. Physical-handoff/permission gates are conservatively same-date, not limited to this visit. No role changes, QR bypass, custody policy, Q4, authorized_driver write API, Standard changes or new migrations.
Pending Q-RF5-A/B: latest steering says fail-closed; this supersedes earlier “keep replay unchanged” instruction for P2-123c. No final Chandra policy invented. RF5 inventory Q-RF5-E: grant row and history kept, not auto-voided. No by-id or legacy replay changes in this slice. PF-2/NF-14 remain P2-123b and require Security verification; takeover does not close them.

### Tests / RF-5 E-line mapping
`test/stale-party-arrival-p2-116b.test.ts` default is now decision-compatible (ordinary arrival conflicts, explicit dead-pass takeover succeeds). No opt-in required in full runs.
- E12: successful revoked+expired takeover; expired-window never-reserved takeover; still-live pass refusal even with expired reservation; revoked but live TTL refusal; committed permission and physical/legacy handoff refusal; guardian ineligible/role/cross-school/closed-session/malformed-body refusals; exact response/audit before+after; old delegate and party-neutral commit fail; real old QR valid:false; new guardian reserve/commit + fresh verification + actual physical confirm succeed.
- E13: unreserved guardian -> QR conflict, expired guardian reservation -> QR conflict; existing P2-101 pending/committed binding controls; 12-round 2-/3-way QR/arrival races on real pg.
- E10 (new endpoint only): same-key no second audit, body mismatch, restricted guardian cannot replay. Existing cached delegate-route body handling is NOT asserted closed (P2-123c).
- E17: cross-school, role, malformed body and closed-session cases above, existing binding tests retained.
- E18: unchanged P2-115b 69/69 including pg; no duplicate-release guard weakened.
- E1/E2/E3/E4/E5/E6/E7/E8/E9/E11/E14/E15/E16: no broad closure claim. E4/E7 have narrow old-pass checks under E12, not full RF5 inventory coverage. Remainder belongs to P2-123a/b/c/d and Security's independent probe.
- New takeover race tests per driver: 12 rounds dead delegate reserve vs takeover (guardian succeeds, old delegate fails); 12 rounds two guardian takeovers (exactly one success, one conflict); 12 rounds live delegate reserve vs takeover (delegate succeeds, guardian refuses). pg uses migrated throwaway TCP, not PGlite fallback. Default tests remain full strength.
- Existing P2-101 counter hit the same 2-digit overflow when run with 12 rounds x 3 drivers. Saved failed log, widened test-only counter to 8 digits (file prefix 1010), rerun passes 111/111 including new suite.
- Updated old policy fixtures in P2-077/P2-101 (previously required QR overwrite). NF-10 historical-party-change test still asserts old-verification rejection via an explicit synthetic legacy row fixture. P2-020a smoke uses a fresh linked test visit and rebinds its synthetic dismissal, preserving the earlier guardian party instead of overwriting it.

### Item 10 finding (no change)
Server `DISMISSAL_HOLD_RETAIN_ROLES` = `pickup_staff`, `rcc_operator` (roles.ts:52), and both routes require it. Retain requires reason, responsible staff and safe disposition; neither means handed_over/collected. This matches Chandra's approved existing behaviour. Earlier ROLE_PERMISSIONS/access-matrix omit rcc_operator Hold/Retain (also flagged by Architect). Reported as documentation conflict only; no roles broadened or narrowed. Hold staff validation regression included in 121/121 focused run.

### Evidence and teardown
See `evidence/test-runs/2026-11-07-P2-116b/SUMMARY.txt` and `TEARDOWN.txt` for final counts, timestamps, credential checks, temp pg stop/removal and clean-tree result. Keep this worktree's node_modules until merge, per Coordinator. P2-123d has not started; resume after this handoff.

---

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

### Coordinator TTL acceptance — 2026-11-07 15:04 CST
Coordinator explicitly ACCEPTED the wait-for-TTL gate on revoked passes; no force-revoke.
The default reservation TTL is **30,000 ms (30 seconds)**: `DEFAULT_RESERVATION_TTL_MS`, `services/cloud-api/src/services/authorizationProtocolService.ts:35`. The delegation reserve path uses it at line715 (can accept an explicit nonnegative `ttlMs`); the party-neutral path always uses it at line1160. The gate inspects the stored expires_at, not an assumed duration.
An unexpired reservation cannot commit a revoked grant: `commitConsumption` passes the current grant state to `decideCommit` (`authorizationProtocolService.ts:867`); `packages/domain/src/states/releaseCommit.ts:153-157` returns `GRANT_REVOKED` when grantState is revoked, and the later CAS-race fallback also refuses it (`authorizationProtocolService.ts:943`). Existing regression `authorization-protocol-p2-004.test.ts`, “revoke-before-commit denies release”, asserts409 GRANT_REVOKED at lines408-409. No code change required.
Requested rebase onto b0c8bcd9 completed: historical tip472289f5; re-verification evidence commit7662424e. Full rerun1294/1293/0/1, focused126/126, pg journey10/10, actual contracts252/0, tsc0. Final documentation tip is the commit containing this addendum.
