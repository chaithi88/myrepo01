# TASK P2-115b / NF-18 (High): student released at most once per school date

Owner: Backend. Local only, synthetic data, no push or merge. Base: main 62a14fdf (re-branched from a062fb96; src identical).
Evidence: `evidence/test-runs/2026-10-30-P2-115b/SUMMARY.txt`. All times are CDT.

## Result
- Defect (P2-114a scenario D / P2-114s G1-G3, STD) reproduced first on sql.js, PGlite and TCP pg, sequentially and in races (24x2, 12x3), for every path: one guardian twice, two guardians, a delegate then a guardian, a guardian then a delegate, and Standard handoff. Each gave 2-3 commits and 2-3 `handed_over` per student per date.
- Fixed in `services/cloud-api/src/services/studentDateRelease.ts`:
  - On pg, a per-student `pg_advisory_xact_lock` inside the existing tx.
  - On sql.js and PGlite the lock is a no-op, because the single connection already serialises transactions.
  - A cross-session, same-school-date guard returns 409 `ALREADY_CONSUMED` with nothing written.
  - It is wired into both commit routes, handoff (all modes, including STANDARD) and confirm-physical (handed_over only).
- After the fix, every race has exactly one 200 per iteration and exactly one `handed_over`, and every loser gets 409 `ALREADY_CONSUMED`, on all 3 drivers.
- OBS-12 is fixed. The lock is now taken before the grant, visit and party reads, so pg delegate-race losers always get `ALREADY_CONSUMED` (36/36 rounds).
- OBS-13 is fixed. On delegation commit-consumption, a non-canonical `reservationId` now gets 422 `VALIDATION` "reservationId must be a uuid" before any DB read, on all 3 drivers.
- There is no migration. startSession, the one-session-per-date rule, the RCC start button, roles, auth scope and contracts are all unchanged.

## Decisions to review
1. **Cross-session scope.** The guard looks at other sessions on the same date only. Within one session the existing rules already prevent a second handover: one (session, student) dismissal row, `handed_over` is terminal, and commits are unique per (session, student, visit). A strict per-date guard would also have blocked same-session multi-visit commits that the P2-088 tests exercise.
2. **Fail-closed after hold.** If S1 committed and the dismissal was then held (`hold`), a release in another same-date session is refused, because the commit is never voided (D9). Re-authorising in the same session is not affected.
3. **Closed sessions still count.** A release earlier that day in a closed session blocks a later session.
4. **Probe oracle (Security P2-114s).** I did not edit the probe. Run as a single process it cannot pass after the fix: it reuses Riley on one date across all cases and race rounds with no reset, so I7 ("one 200 per D round") and case S expect a second same-day release. Run per case in a fresh DB, using `oracle-isolated.sh` with the probe's own round counts, it shows 0 failing processes on all 3 drivers (25/25/77). Security may want to add a per-case reset, or a distinct student or date per case.
5. **Existing test fixtures.** P2-004 (commit-before-revoke) and P2-048b (normal flow, confirm-physical scope) re-released Jordan or Carol in another session on the same date after earlier tests in the same file had already released them. I added a test-local reset of those artefacts, so the product rule is unchanged.

## Contract notes for Coordinator / Architect (no contract edits made)
- `POST /dismissals/{id}/handoff` 409: add `ALREADY_CONSUMED` for when the student already has a release on this school date in another session. It applies in any mode, including STANDARD, and nothing is written.
- `POST /dismissals/{id}/confirm-physical-handoff` 409: add `ALREADY_CONSUMED` for when another session's dismissal for the student on this date is already `handed_over`.
- `POST /delegations/{id}/commit-consumption`: add 422 `VALIDATION` "reservationId must be a uuid". It is canonical lower-case only, checked before any DB read, and stores no idempotency record. Also note that 409 `ALREADY_CONSUMED` now covers a release of the student in another same-date session (the grant stays `active`), and that concurrent losers get `ALREADY_CONSUMED` consistently (OBS-12).
- `POST /release-reservations/{id}/commit-consumption` 409 `ALREADY_CONSUMED`: it now also covers a cross-session release on the same date. The message for that case is "This student already has a release on this school date".
- Invariant 3 and INV-01 (spec 13_Test_Strategy_and_Acceptance.md:11 says "in a session") should be reworded to "per student per school date, across sessions".
- Residual, not changed: the party-neutral commit uses the shared `/i` isUuid on its path param. A non-uuid there gives 409 `RESERVATION_UNKNOWN`, and an upper-case uuid may resolve on pg/PGlite but not on sql.js. This is untested here and is a candidate for the same 422 treatment if Architect wants it.

## Pending (Chandra)
- Whether to allow more than one active session per school date at all (startSession). It is unchanged here.

## Correction — 2026-10-30 ~5:00 PM CDT (Backend, under P2-116b; docs only, no code change)
Architect P2-097s raised D1 and D2. I re-verified both on main `51ceca76` on sql.js, PGlite and TCP pg. The probe traces every SQL statement for each request: `evidence/test-runs/2026-10-30-P2-116b/probe-d1d2.test.mts`, output in `d1d2-probe-3drivers.txt`, 12/12 pass.

- **D1 (corrects "before any DB read", under "Result" and in the delegation-commit contract note).** The 422 `VALIDATION` "reservationId must be a uuid" on `POST /delegations/{id}/commit-consumption` is not raised before any DB read. The route first runs `resolveActor`, which issues 2 reads (`app_user`, then `membership`). After `requireRole`, the bay-field check and the Idempotency-Key check, it runs `beginIdempotent`, which issues 1 read of `idempotency_record` for (actor, route, target = delegationId, key). Only then does `commitConsumption` raise the 422.
  - Those 3 statements are the only SQL issued for a 422. There is no transaction and no read of reservations, delegations, grants or visits.
  - A 422 stores no idempotency record. Re-sending the same key with the same malformed body gives 422 again; nothing is replayed.
  - If the key already holds a stored 200 for this delegation, the same body is replayed as 200 `replay: true`. A malformed body on that key gets 409 `IDEMPOTENCY_KEY_REUSE`, which comes before the 422.
  - Because only 200s are stored, a replay can never return a 422.
  - Correct wording: "after actor resolution and the idempotency lookup; before every reservation, delegation and grant read; no idempotency record stored".
  - The source comment at `authorizationProtocolService.ts` (OBS-13, "before any DB read") has the same inaccuracy. It is left unchanged, because this correction is docs only.
- **D2 (corrects the residual note under "Contract notes").** On `POST /release-reservations/{id}/commit-consumption`, a non-uuid id gives **404** `RESERVATION_UNKNOWN` "Unknown reservation", not 409. `throwDecision` maps `RESERVATION_UNKNOWN` to 404 (`httpStatusForCode`). The SQL issued is the same 3 reads as D1, with no transaction and no record stored.
- **Same slip in `evidence/test-runs/2026-10-30-P2-115b/SUMMARY.txt` line 27, not edited.** That line says the pre-fix delegation-commit OBS-13 result on sql.js was "409 RESERVATION_UNKNOWN". The pre-fix log `prefix-repro-v2-NF18-3drivers.txt:252-254` shows **404** `RESERVATION_UNKNOWN`. PGlite and pg returned 500 `INTERNAL`, as stated.
