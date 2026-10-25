# TASK-P2-101s: independent Security recheck of Backend P2-101 (NF-9a/b/c, NF-10, NF-11) (RG Security)

- **Reviewed:** main `050d719` (merge of Backend tip 25e89fa). I read Backend's handoff (`TASK-P2-101.md`) but verified every result independently.
- **Evidence:** `evidence/test-runs/2026-10-25-p2-101s-security-recheck/`. README.md has the counts; PORTING.md documents each changed probe expectation.
- **Drivers:** sql.js, PGlite, and a throwaway TCP pg 18.4 on 127.0.0.1:55881. 5432 and `rideguard_cloud` were never touched.
- Everything ran sequentially. Synthetic data only, with no product code changes.
- RG-016 and SEC-004 are not closed. No policy is proposed. No severity was downgraded.

## Per-item result
| Item | Result | Where (050d719) | Evidence (all 3 drivers unless noted) |
|---|---|---|---|
| NF-9a atomic recording (first party, fresh visit) | **PASS** | `authorizationProtocolService.ts:346-414`: lock at :331-336; INSERT … ON CONFLICT DO NOTHING at :360-366; re-lock and re-read at :375-380; one retry on unique violation at :404-413. Guardian side: `guardianArrivalService.ts:182-226` (in-tx recheck :192; unique violation → `resolveExisting` 409 at :221-224). | p2101s A1–A4: pg 24x2 / 24x2 / 12x3 / 12x3, plus a rerun of 48x2 / 48x2 / 36x3 / 36x3. **0 5xx**, exactly 1 `visit_party` row in every round, every response is in {200, 409 VISIT_PARTY_CONFLICT}, audit count = #200 writes, and no lost before-state. Ported nf9 R3/R4 agree. |
| NF-9b fail closed after a guardian reservation is pending or committed | **PASS** | `partyHasLiveReservation` :308-325 → 409 at :385-387. The reserve paths lock first (:728, :1154). | p2101s B1/B2 (guardian pending/committed) and B3 (delegate A pending/committed, then delegate B): QR → 409 VISIT_PARTY_CONFLICT. Snapshots show **no writes**; the row, reservation and attribution are unchanged; no ids are echoed. The guardian commit, a fresh verification, handoff and confirm all return 200, and the handoff uses the guardian commit. B4: the same delegation re-validating gets 200 with no party or audit write. Race A5 (reserve vs QR) at 24x2 and 48x2, plus nf9 R1/R2 (24x2, 12x3): mixed bindings = 0. |
| P2-088 D2/D4 now expect QR 409 | **PASS, justified** | `test/guardian-reserve-commit-p2-088.test.ts` (diff 51f7956..25e89fa) | D2/D4 now assert QR → 409 with no writes. They then re-point the row by SQL (`forceDelegateParty`) to keep testing the NF-1 commit defence (still 409 VISIT_MISMATCH). This is the approved NF-9b behaviour, and NF-1 coverage is kept. P2-088: 24/24 on pg; 86/86 across sql.js and PGlite with the P2-101 and P2-015 tests. |
| NF-9c audit and attribution | **PASS** (observation OBS-1) | Role choice: `QR_PARTY_ROLE_PREFERENCE` :272-275. Record/replace audit at :369 and :398-401, with `partyState` before at :292-302. Arrival audit at `guardianArrivalService.ts:198-213`. | C1: a verifier-only actor records enhanced_verifier, a pickup_staff-only actor records pickup_staff, and an actor with both roles records pickup_staff. Source is `qr_validate`, and the actor_id is correct. There is one `visit_party.qr_validate_record` audit with before=null and an after-state matching the row. Arrival writes `guardian_arrival_confirm` with source checkpoint_confirm. Every race round's audit chain is consistent with the final row (attributionOk/chainOk). |
| Q3 (i) bare guardian arrival, then QR | **DEFERRED (Q3), verified** | :388-401 | Q3-i and nf9 S1 behave as follows. The row is replaced in place (same id). It is now attributed (enhanced_verifier/qr_validate) and audited by `visit_party.qr_validate_replace`, whose before-state is exactly the guardian row (guardianUserId, actorId, actorRole pickup_staff, source checkpoint_confirm). Guardian re-arrival afterwards returns 409. |
| Q3 (ii) expired, uncommitted guardian reservation, then QR | **DEFERRED (Q3), verified; fails closed** | live check :322-324 (expiry) | Q3-ii: the replace happens and is audited, and the chain is correct. Afterwards, the stale guardian reservation cannot be used: (1) a neutral commit returns 409 RESERVATION_EXPIRED twice; (2) a delegation-route commit returns 409 DELEGATION_MISMATCH; (3) a verified handoff with no live commit returns 403 AUTHORIZATION_INVALID with no writes. The delegate then completes on its **own** reservation and commit (handoff 200), and the guardian reservation is never committed. OBS-4: the expired reservation keeps `visit_party_id` pointing at the now-delegate row (mixed=1). No path turns that link into a release. |
| NF-10 verification binding | **PARTIAL**. The party, time and (delegate) revision binding is fixed, but person is **not** bound, which leaves residual **NF-14** (see the section below). | `dismissalService.ts:492-541`, used at :579-587 and re-proved in the transaction at :615-619. | V5, the seeded Oak case: with only the seeded verification (which predates the party), handoff is refused 403 whether it is picked automatically or named. A fresh verification gives 200. V1: a verification after the party gives 200. V2: a verification before arrival gives 403 (automatic or named), with no writes. V3: a guardian-era verification after a Q3 replace plus delegate commit gives 403, as does another visit's verificationId. V4: delegate revision 2 vs commit revision 1 gives 403; revision 1 gives 200. V6: there is **no freshness window**; a 6-year-old verification recorded after a 6-year-old party is accepted. The spec defines no window (03:41), so this is N/A, not a FAIL. V8: Standard handoff 200 is unaffected. |
| NF-11 key collision on delegation-route commit | **PASS** | `authorizationProtocolService.ts:794-809` (replay only when delegation and reservation match :802-806, else 409 :808) | K2: C uses A's stored scoped key → 409 IDEMPOTENCY_KEY_REUSE. No foreign ids are returned, **nothing is written**, and C is not committed. C then succeeds with a fresh key (own ids, handoff 200), and A is unchanged. K3 (forged legacy raw key), K4 (the stored key of a neutral guardian reservation) and K5 (same delegation, other reservation) → 409 with no ids. K1: a genuine replay returns 200 replay:true with the same id. K6: the same staff member and raw key on two delegations both get 200 with their own ids. K7a pg 24x2: A's commit races C's commit using A's key. C gets 200 with its own ids or 409, never foreign ids, and ≤1 commit per visit (47×200, 1×409). K7b pg 12x3 with one raw key: 36×200, all with their own ids. Ported p2091s R8 → 409. |

## NF-10 / driverPersonId: exactly what handoff compares (steering section)
**Code:** `boundDriverVerification`, `dismissalService.ts:502-541`. Its input is `findCommittedConsumption` at :427-475, which returns `{commitId, visitPartyId, delegationId, guardianUserId, authorizationRevision}` from the committed `release_reservation` (:436-471).

1. **Verification selection:**
   - With `verificationId`, it uses `driver_verification WHERE id = ? AND visit_id = ?` (:509-513).
   - Without one, it uses every verification on the visit (:514-517).
   - The selection is by visit only. There is no student and no party column.
2. **No committed consumption:** any verification passes (:519). Handoff then fails later with AUTHORIZATION_INVALID, as before.
3. **Party:** the current `visit_party` row for (visit, the dismissal's student) must name the committed party (:521-530):
   - `guardian_user_id` = the commit's guardian, or `delegation_id` = the commit's delegation;
   - and, when the reservation is bound, `visit_party.id` = `reservation.visit_party_id` (:531).
   - If there is no party row for a guardian or bound commit, the check returns false (:533-535).
4. **Time:** `verification.recorded_at >= visit_party.recorded_at` (:532, :537). verification.recorded_at now comes from the app clock (`verificationService.ts:60-75`).
5. **Revision:** only for a delegate party, `verification.authorization_revision === reservation.authorization_revision` (:538). Guardian parties compare no revision (comment :497, "Q-B").
6. **Not compared:**
   - `person_ref`/`driverPersonId`, which the comment at :499-500 calls an open contract item;
   - `authorized_driver`, which is not consulted;
   - any freshness or expiry window;
   - the student, since a verification is per visit;
   - the verifier.

**Create path:**
- Route: `routes/register.ts:408-424`, `requireRole(actor, VERIFICATION_WRITE_ROLES)`, where `VERIFICATION_WRITE_ROLES = [enhanced_verifier]` (`auth/roles.ts:58`).
- Service: `verificationService.ts:13-90`:
  - the visit is school-scoped;
  - the session must be ENHANCED, otherwise 403 ENHANCED_ONLY (:31);
  - driverPersonId and method must be non-empty, and authorizationRevision numeric, otherwise 400 INVALID_VERIFICATION (:39-48);
  - it stores `person_ref = driverPersonId` verbatim and the **client-asserted** `authorization_revision` (:62-75);
  - it audits `driver_verification.recorded`.
- No edge path writes verifications.

**Live results (identical on sql.js, PGlite and pg; `probe-p2101s-nf10-*.log`):**
- **(a) Forged or arbitrary driverPersonId on an otherwise current verification:** handoff is **accepted 200** in every case. The person_ref is stored exactly as sent. Cases:
  - a random string;
  - another student's authorized-driver person_ref (`driver-alice-parent`);
  - another Oak guardian's user id;
  - a Pine-school user id.
- **(b) Who can create:**
  - **Allowed:** only an Oak `enhanced_verifier` (201), with **any** driverPersonId, including a 2 KB string, and any authorizationRevision, including 999.
  - **Refused, 403 ROLE_DENIED:** the seeded RCC, rcc_operator-only, pickup_staff-only, school_admin-only and guardian.
  - **Pine enhanced_verifier:** 404 VISIT_NOT_FOUND with the Pine header; 403 CROSS_SCHOOL_DENIED with the Oak header.
  - **Other refusals:** a Standard visit gets 403 ENHANCED_ONLY; an empty person gets 400.
  - **Audit:** each create is audited (3 audits for 3 verifications).
- **(c) Party reference matches, person does not:** handoff is **accepted 200**. Cases:
  - delegate party at the matching revision, with the person set to the delegation **creator**, a random string, or a Pine user id;
  - guardian party with the person set to a different guardian of the student.

The invariant "bound to the current party, **person** and revision" is not met for the person part. For guardian parties, it is not met for revision either. So NF-10 is **PARTIAL**. The person gap gets its own id, NF-14, because the party, time and revision binding is a real fix.

### NF-14 (Medium, residual of NF-10): Enhanced handoff does not bind the verified person to the party
- **Description:** the handoff accepts any `driver_verification` whose party, time and (delegate) revision match. `person_ref` is free text that the server never compares with the delegate, the authorized driver or the guardian. The revision is caller-asserted, and guardian parties compare no revision at all.
- **Workflow:** Enhanced handoff (verify → authorize-release).
- **Repro (synthetic):**
  1. Commit a delegate (or guardian) party.
  2. POST `/v1/visits/:v/driver-verifications` as enhanced_verifier with `driverPersonId` = any string.
  3. Handoff returns 200 (V7).
- **Severity: Medium, unchanged from NF-10.** Case (a) of the original NF-10 evidence (an unrelated person with revision 999 accepted) still reproduces: p2091s A4a and V4-OBS. Creation is limited to a same-school enhanced_verifier on an Enhanced session and is audited. These limits narrow who can do it, but they do not bind the person. I have no evidence to justify a lower rating.
- **Fix:** stated as an invariant only. The verification used at handoff should identify the person permitted for the committed party. How person identity maps to a party is an open contract item (Architect + Chandra, f5e33e1). No policy is proposed.
- **Regression evidence:** `probe-p2101s-nf10` V7/V7b and `probe-p2091s` A4a.

## Observations (no new finding ids)
- **OBS-1 (Info), audit ordering:**
  - Concurrent pg QR replaces can write `visit_party` audits with the same millisecond `recorded_at`. Ordering by (recorded_at, id) then mis-orders them: 1/12 and 1/36 rounds of A4. The diagnostic in `probe-p2101s-pg-run2-tsTie-diag.log` shows 3 audits at the same ms.
  - The before/after chain stays complete and unambiguous, so nothing is lost. A forensic reader must follow the before→after chain, not timestamps.
  - The probe judge was corrected to use the chain end (PORTING.md).
- **OBS-2 (code reading, not live-probed), no student binding:** a verification is per visit (:509-517), so on a multi-student visit one verification can satisfy each student's handoff, provided it postdates each party. This falls under the NF-14 question.
- **OBS-3 (code reading), legacy commits:** a delegate commit with no `visit_party` row and no `visit_party_id` (pre-0018 legacy) skips the time check (:525-535). Only the revision is compared.
- **OBS-4, stale link (Q3-ii):** the expired guardian reservation keeps its `visit_party_id` link to the replaced row. It fails closed (see the table).
- **OBS-5, Q3 race behaviour:**
  - Under the deferred Q3 rule, QR-vs-QR races and arrival-then-QR races end in serialized, audited replaces (both 200), not a 409. The final party is always the delegate (A1–A4).
  - Only arrival after a recorded delegate returns 409.
  - This is the behaviour Chandra deferred under Q3; it is not a defect.
- **Non-security regression:** parent-web 67/68. The failing test is "P2-095 dateDisplay copies stay in sync": delegate-web `dateDisplay.ts` was changed by P2-095b (f530868), and the parent-web copy was not. It is unrelated to P2-101 (the merge touches no apps/ or packages/ files) and should be routed to Parent.

## Regression (sequential)
- **Probes** (17 files): sql.js 210/210, PGlite 210/210, pg 212/212.
- **Backend P2-101/P2-088/P2-015 tests:** 86/86 on sql.js and PGlite; on pg, 18/18 (P2-101, 24 race rounds) and 24/24 (P2-088).
- **cloud-api** `npm test`: sql.js 957/0/1 skip; PGlite 957/0/1 skip (each run alone).
- **Other suites:** tsc exit 0; teacher-web 255/0; contracts 191/0; parent-web 67/1 (above).
- **Build:** all workspaces exit 0 (`build-all.log`).

## Open-findings update
| ID | Severity | Status | Owner | Note |
|---|---|---|---|---|
| NF-9 (a/b/c) | Medium | **Fixed (verified P2-101s)** | — | The Q3 directions (i) and (ii) stay DEFERRED: they overwrite, but are now audited. |
| NF-10 | Medium | **Partially fixed**: party, time and delegate revision are bound | Backend | The residual is NF-14. |
| **NF-14** | **Medium** | **Open (new residual)** | Architect + Chandra (contract), then Backend | The person is not bound, the revision is caller-asserted, and guardian parties compare no revision. |
| NF-11 | Low | **Fixed (verified P2-101s)** | — | K1–K7 and R8 |
| F-2 / Q3 | Low | Parked on Q3 | Chandra | The (i) and (ii) evidence above |
| SEC-004, RG-016 | — | **Open** (not closed) | — | unchanged |
| All other rows | — | unchanged from TASK-P2-091s | — | — |

## Environment
- **Cluster:** pg used a private copy of QA's embedded-postgres in `/tmp`, on 55881, with a 0600 password file outside the repo. QA's 1023 files had the same sha256 before and after.
- **Guard log:** 23/23 entries on 55881, and 0 mentions of 5432 or rideguard_cloud.
- **Teardown:** the server was stopped (`pg_ctl stop`), the port was confirmed free, and the data dir and password file were removed (`pg-teardown.log`).
