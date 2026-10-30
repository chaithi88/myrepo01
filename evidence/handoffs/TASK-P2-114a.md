# TASK-P2-114a — Cross-visit QR validate while a reservation is live elsewhere (Architect analysis)

**Owner:** Architect. **Branch:** `task/P2-114a-cross-visit-validate-analysis`, from main `9988b283`. Local only: no push and no remotes. This is analysis only. No product, contract, migration or other agents' files were changed, and only synthetic data was used. **Q3 and PF-2 stay OPEN.**

- **Ancestry:** P2-097r `3158d0d3` **is an ancestor** of `9988b283` (checked with `git merge-base --is-ancestor`).
- **Product code:** `git diff e87e7be9 9988b283 -- services/ database/` is empty, so the product code is the same as at `e87e7be9`.
- **Line refs:** all refs below are at `9988b283`.
- **Abbreviations:** `aps` = `services/cloud-api/src/services/authorizationProtocolService.ts`; `ds` = `dismissalService.ts`; `vs` = `visitService.ts`; `schema` = `database/schema.sql`.

## The observation (QA P2-108f, c3)
Source: `evidence/handoffs/TASK-P2-108f.md` ("Observation c3"); raw data in `evidence/test-runs/2026-10-30-p2-108f/item2-journey-cases/observations.txt`.

- Riley's pass P is reserved, but not committed, on VR in the seeded session S.
- The same pass is then presented at VS. VS is a Riley visit in a second **active session S_same with the same school date**, and Riley's S_same dismissal is bound to VS.
- Result: 200 `valid: true`, with nothing written. QA's earlier F9 had already recorded (VS, Riley, P), so this was an idempotent re-validate.
- The 424f39e build behaves the same.

## 1. What D1-D9 and the other rules say

### D1-D9 (Chandra approved Oct 16 2026, 9:37 AM CT)
Approval is recorded at `docs/architecture/ENHANCED_GUARDIAN_RESERVE_COMMIT_PROPOSAL.md:3` and `docs/architecture/ARCHITECTURE_STATUS.md:60`. The clauses relevant here:

- **Invariant 2:** "The consumed party must be the **recorded visit_party party** (NF-1): … delegate path binds to `visit_party.delegation_id` = the delegation being consumed." (`ENHANCED_GUARDIAN_RESERVE_COMMIT_PROPOSAL.md:23`)
- **Invariant 3:** "One committed consumption per (session, student, visit) and per dismissal; no double commit." (`:24`)
- **Invariant 4:** "… no QR bypass (delegates still need QR validate) …" (`:25`)
- **Invariant 5:** "Fail closed; generic messages; no restriction detail." (`:26`)
- **D3:** "NF-2: is commit the final authority point? (a) Recheck eligibility at handoff …" (`:96`)
- **D4:** "NF-1 on existing delegation routes. (a) Require the consumed delegation to be the recorded visit_party delegate (QR-validated)" (`:97`)
- **D5:** "reuse 409 `VISIT_MISMATCH`" (`:98`)
- **D9:** "leave committed reservation, audit only" (`:102`)

None of D1-D9 or invariants 1-5 says that a **reservation** is exclusive, or that a pass reserved on one visit must be refused on another. Invariant 3 is scoped **per (session, student, visit) and per dismissal**. It is not per student per day.

### Spec 05 (Authorization, QR and offline)
- "Backend … verifies school/session/window/clock, grant state, delegate binding, and authorization revision. **Scanning alone does not consume the pickup authorization.**" (`docs/source-package/specs/05_Authorization_QR_and_Offline.md:15`)
- "… The cloud transaction locks the grant and checks revocation and consumption. Before staff is shown permission to physically hand over, a commit request **serializes consumption** … creates an immutable releaseCommitId." (`:24`)
- "**A reservation is not consumption and may expire safely.** A consumed authorization whose physical handoff did not occur enters an exception; never automatically reissue it." (`:26`)

### Spec 13 invariants
- "INV-01: At most one handoff commit for a student **in a session**." (`docs/source-package/specs/13_Test_Strategy_and_Acceptance.md:11`)
- "INV-02: At most one consumption of a delegation." (`:12`)

### Other rules
- **P2-059c family match and D4/NF-1 recorded party:**
  - `assertEnhancedVisitBinding` checks, in order: scope, date, disassociation, student link, then the recorded delegate (`aps:252-269`);
  - `resolveRecordedParty` is at `aps:174-…`;
  - the contract text is at `docs/architecture/RG016_GUARDIAN_ARRIVAL_PROPOSAL.md:9`.
- **P2-097h `VISIT_PARTY_CONFLICT`:**
  - The contract is at `packages/contracts/openapi/openapi.yaml:1300-1320`. It applies only when a **different party** row exists for **the same (visit, student)** and is bound to a live reservation.
  - The code is `partyHasLiveReservation` (`aps:308-325`), keyed on `visit_id = ? AND student_id = ?`.
  - VR's reservation is on a different visit, so it is never consulted at VS.
- **P2-111/112b binding on validate:** `validateVisitBindingOk` (`aps:482-504`) calls `assertVisitStudentLink` (`aps:122-148`), `assertVisitNotDisassociated`, and `assertDelegationDate` (`aps:151-161`).
- **Single use:**
  - `delegation` has no `session_id`; it is bound by `school_date` only (`schema:226-249`).
  - The consumption is a CAS `UPDATE delegation SET state='consumed' … WHERE … state='active'` (`aps:961-967` on the delegation route; `aps:1340-1344` on the party-neutral route).
  - It is backed by `delegation_one_active_consumption` (`schema:251-253`) and the domain `decideCommit` / `decideReserve` `ALREADY_CONSUMED` (`packages/domain/src/states/releaseCommit.ts:102-103`).
  - One commit per (session, student, visit) is enforced by `release_reservation_one_commit_per_visit_student` (`schema:372-374`) and `assertNoCommitForVisitStudent` (`aps:1035-1048`).

### Why the P2-112b "dismissal bound to another visit" check did not refuse VS
- `assertVisitStudentLink` reads `student_dismissal WHERE session_id = ? AND student_id = ?` (`aps:136-140`), using **VS's own session** (S_same). Riley has a **separate dismissal per session**:
  - `UNIQUE (session_id, student_id)`, INV-01 (`schema:392`);
  - `DISMISSAL_EXISTS` in `vs:566-577`.
- **When the dismissal is bound:** at **visit creation**. `POST /visits` inserts `student_dismissal.visit_id = <new visit>` (`vs:578-583`). It is **not** bound at reserve or at commit, which only read it.
  - It is later rewritten to the request `visitId` at authorize-release (handoff), `ds:606-608`.
  - So when VS was created, Riley's S_same dismissal was bound to VS. The VR binding lives on the other row (S, Riley).
- **Date check:** `delegation.school_date` equals S_same's date, so it passes.
- **Result:** the check did exactly what it was written to do. It is per session, and nothing in the binding (or in D1-D9) looks across sessions or at reservations.

## 2. Downstream trace

Probe: `/tmp/p2114a/probe.test.mts`, a throwaway test that is **not committed**. It ran on sql.js and PGlite against the worktree at `9988b283` (product code identical to `e87e7be9`), 8/8 passing. Synthetic setup:
- the seed plus a second active ENHANCED session S2 with the same `SEED_SCHOOL_DATE`;
- VR in S and VS in S2, each holding Jordan, each with its own dismissal bound to that visit;
- a fresh delegation with a synthetic eligible creator and a presentation.

**Both drivers gave identical results.**

Legend: **P** = probed; **R** = read from code.

### Scenario A: VR reserved (live), then VS validate, reserve and commit, then VR commit
| Step | Result | Code |
|---|---|---|
| Validate VR | P: 200 valid; party (VR, del) inserted | `aps:664-671` → `aps:346-…` INSERT … ON CONFLICT |
| Reserve VR (delegation route) | P: 200 | `aps:688-815` |
| **Validate VS while VR is live** | P: **200 valid**; inserts a **new** party (VS, del); VR's row is **untouched** (parties are VR:del, VS:del). On a repeat it is idempotent with no write (QA c3) | R: the party write is keyed on (visit, student) (`aps:357-367`); the same delegation is a no-op (`aps:381-383`); `partyHasLiveReservation` only looks at the same visit (`aps:316-319`) |
| Reserve VS (delegation route) while VR is live | P: **200** | R: no per-delegation or per-student cross-visit reservation check exists. `decideReserve` checks only mode, epoch, scope, revision and grant state (`releaseCommit.ts:74-113`). No unique index on `release_reservation` covers live reservations (`schema:345-374`) |
| Reserve VS (party-neutral route) | P: **200**; 3 live uncommitted reservations now exist for one delegation | R: `reserveVisitRelease` `aps:1122-1245`; same checks |
| **Commit VS** | P: **200**; delegation `consumed` | `commitConsumption` `aps:830-1011`; CAS at `aps:961-967` |
| **Commit VR after VS committed** | P: **409 `ALREADY_CONSUMED`** "Grant already consumed"; nothing consumed | R: `decideCommit` on a consumed grant (`releaseCommit.ts:161`) |
| Commit of the VS party-neutral reservation | P: 409 `VISIT_MISMATCH` (recorded delegate no longer active) | `resolveRecordedParty` at `aps:1301` |
| Commits for this delegation | P: **1**. **No double release** (INV-02 holds) | |
| Validate VR after the VS commit | P: 200 `valid: false` `ALREADY_CONSUMED` | `aps:609-620` |
| Handoff (authorize-release) at VS, then confirm-physical | P: 200 / 200 | `ds:543-625`, `findCommittedConsumption` `ds:427-…`, `ds:626-…` |
| Handoff at VR | P: **403 `AUTHORIZATION_INVALID`** (no commit for VR) | `ds:427-460`, keyed on session + student + visit |

### Scenario B: VR committed first
- Reserving VS before a VS validate: P: 409 `VISIT_MISMATCH` "No arriving party recorded". The NF-1 recorded party is required.
- After validating VS, reserve VS: P: 200.
- Commit VR: P: 200.
- Commit VS: P: **409 `ALREADY_CONSUMED`**.
- Validate VS: P: 200 `ALREADY_CONSUMED`.
- Reserve VS again: P: 409 `VISIT_MISMATCH`. `resolveRecordedParty` needs an active delegate, so a consumed grant fails here before `decideReserve`.

### Scenario C: VR's reservation expires
- Reserve with `ttlMs: 1`, then commit: P: **409 `RESERVATION_EXPIRED`**; the grant stays `active`.
- Re-validate VR: P: 200 valid.
- Re-reserve and commit: P: 200.
- An expired reservation is simply dead. Per spec 05:26 it "may expire safely", and nothing needs cleaning up. R: `aps:896-898` → `decideCommit` `releaseCommit.ts:140-141`.

### Scenario D (Architect extension): guardian party, no grant, two same-date sessions
- Guardian arrival at VR (S) and at VS (S2): P: 200 / 200.
- Reserve VR, then reserve VS: P: 200 / 200.
- Commit VR, then commit VS: P: **200 / 200**.
- Handoff VR, then handoff VS: P: **200 / 200**.
- Confirm-physical VR, then confirm-physical VS: P: **200 / 200**.
- P: the **same student is `handed_over` twice on one school date**.
- R: the guardian path has no grant to consume. Uniqueness is only per (session, student, visit) (`schema:372-374`, `aps:1035-1048`) and per (session, student) dismissal (`schema:392-397`).
- This literally satisfies invariant 3 and INV-01, because both are per session. **The same exposure exists for the delegate case only up to commit**, because the grant CAS stops it there.

### Can a school have two active sessions for one date?
**Yes. Nothing forbids it.**
- **DB:** `dismissal_session` has only `UNIQUE (school_id, school_date, id)` (`schema:281-292`). Because `id` is included, it does not constrain the date.
- **Service:**
  - `createSession` has no date or overlap check (`services/cloud-api/src/services/sessionService.ts:46-97`);
  - `startSession` checks only version and status (`:99-136`).
- **Spec:**
  - "Operator opens a dated session …" (`docs/source-package/specs/03_Domain_State_and_Workflows.md:23`) does not say whether one or several sessions are allowed per date;
  - no ADR or OPEN_DECISIONS row covers it (checked `docs/architecture`, `DECISIONS.md` ADR-001..012, `docs/delivery/OPEN_DECISIONS.md`).
- QA created S_same through the public API (`POST /v1/sessions` + `/start`).

## 3. Classification

**(a) Delegate cross-visit validate (QA c3): not a defect. It needs a contract clarification only.**
- It is consistent with spec 05:15 ("scanning alone does not consume"), spec 05:24-26 (commit is the serialization point; "a reservation is not consumption and may expire safely"), D1-D9 and invariant 3, and INV-02.
- Probed: one commit per delegation, the loser gets 409 `ALREADY_CONSUMED`, the other visit's handoff gets 403 `AUTHORIZATION_INVALID`, and there is no double release.
- Suggested contract text (for a later contracts task; not written here): on validate and both reserve routes, "Reservations are not exclusive. A live reservation for this delegation on another visit does not change validate or reserve. The first commit consumes the grant; any other commit is 409 `ALREADY_CONSUMED`, and validate then returns `ALREADY_CONSUMED`. Another visit's handoff is 403 `AUTHORIZATION_INVALID`."
- **Optional hardening** (only if Chandra wants a reservation to act as a lock): refuse reserve when the delegation has another live uncommitted reservation on a different visit, with **409 `ALREADY_RESERVED`** (a new code) in `reserveRelease` and `reserveVisitRelease`, inside the transaction. I do **not** recommend it: it adds a code, and spec 05:26 treats reservations as safe to abandon.

**(b) Two active sessions for one school date: a policy question for Chandra.** It enables a probed double handoff on the guardian path.

> **Question for Chandra:** May one school have more than one *active* dismissal session on the same school date? If yes, may the same student be released (committed and handed over) in more than one of those sessions on the same date?
>
> **Architect recommendation:**
> - **Preferred:** No. Allow one active session per (school, school_date). Enforce it at `startSession`, refusing a second start with 409 (reuse `INVALID_STATE`, or a new `SESSION_DATE_ACTIVE`) and no write. Optionally add a partial unique index on `dismissal_session (school_id, school_date) WHERE status = 'active'`.
> - **If several sessions per date are legitimate** (for example early and late dismissal), keep them, but add a per-student per-date commit guard on both commit routes: 409 `ALREADY_CONSUMED` when a committed `release_reservation` already exists for the same school, student and school date in any session. Then restate invariant 3 and INV-01 as "per student per school date".
>
> **What it blocks:** closing QA c3. The wording of invariant 3 and INV-01 (per session or per date). Any Backend fix. The guardian-path double-release finding (scenario D).

**Minimal fix if Chandra picks "one active session per date"** (Backend, after approval; not done here): `sessionService.ts` `startSession`. Inside the update, check `SELECT 1 FROM dismissal_session WHERE school_id = ? AND school_date = ? AND status = 'active' AND id <> ?`. If one exists, return 409 with no write.

## For Security to probe
1. **Guardian double release across two same-date sessions** (scenario D, probed on sql.js and PGlite). Re-run on pg. Also check the Standard mode handoff path, which has no reservation protocol, for the same per-date double release.
2. Several live reservations for one delegation (3 probed): check that nothing other than commit treats a reservation as authority, including RCC and teacher views and edge display.
3. On pg, concurrent commits for one delegation from two visits (VR and VS). Expect exactly one 200 and one 409 `ALREADY_CONSUMED`, with no 5xx (CAS at `aps:961-967` plus the unique index at `schema:251`).
4. A stale party row: after the VS commit, (VR, Riley) still names the consumed delegation. Check that it cannot be used through any route other than the party-neutral reserve, which refuses it with 409 `VISIT_MISMATCH` (probed).

## Findings (reported, not edited)
- **(Policy, for Chandra)** Two active sessions per school per date are possible; question above.
- **(Security/Backend, Medium pending policy)** Guardian-path double handoff across same-date sessions (probed).
- **(Contracts, Info)** The contract does not state that reservations are non-exclusive; suggested text above. That would be an Architect contracts task after Coordinator agrees.
- Q3 and PF-2 unchanged and OPEN.
