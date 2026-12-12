# RG-016: Guardian arrival recording (decision proposal, P2-064)

**Status:** ACCEPTED, Option A as written (Chandra, ~9:30 PM CT 2026-10-15; overrides an earlier reject). Contracts in TASK-P2-076 (ADR-012: `POST /visits/{visitId}/guardian-arrival`). **Implemented in cloud-api in P2-077** (with P2-077b list read), merged to main at `fececc5`, and refined by later merges (P2-081/082/083/084/084b). Not in the running demo. Local synthetic build only. RG-016 and SEC-004 stay open. P2-076-Q1–Q4 in §7 remain open.

**Grounded in:** `docs/architecture/RG016_SESSION_CLOSE_AND_RESOLUTIONS.md` (P2-059c §1), `evidence/handoffs/TASK-P2-059c.md`, `database/migrations/0016_p2_059c_visit_party.sql`, `services/cloud-api/src/services/authorizationProtocolService.ts` (`assertVisitFamilyMatch`, `recordDelegateVisitParty`), `services/cloud-api/src/auth/roles.ts`, `services/cloud-api/src/db/seed.ts`, specs 03, 05, 07, 08, 09, 18.

## 1. Problem

Enhanced reserve-release and commit-consumption pass the family match (P2-059c (c)) only when a `visit_party` row names an arriving party for the visit and student: (c1) a guardian with an active `guardian_student_relationship` or (c2) an active delegation whose creator passes (c1). Today only a successful `POST /qr-presentations/validate` writes a row, and it writes only the delegate case (c2). **Nothing writes a guardian row (c1)**, so whenever a guardian arrives in person, reserve and commit fail closed with 409 `VISIT_MISMATCH`. We need a way to record guardian arrival that doesn't turn arrival into pickup authority.

## 2. Options

| | Option | Summary | Verdict |
|---|---|---|---|
| A | **Staff-confirmed checkpoint** | An on-site staff member at the pickup checkpoint (pickup_staff or enhanced_verifier) confirms "guardian G is here for student S on visit V". The server writes the guardian `visit_party` row after the same checks reserve already runs. | **Recommended** |
| B | Parent self-report counts | A guardian taps "I'm here" in ParentView and that writes the guardian `visit_party` row. | Rejected. Spec 09: parent self-reported arrival "is not a trusted sensor observation or authorization proof." Anyone with the guardian's phone could satisfy the match. |
| C | Parent self-report + staff confirm | Parent tap creates a pending signal and staff confirm it. | Not now. Same trusted write as A plus a new parent write route and pending state. It could be added later as an informational hint on top of A. |

## 3. Recommendation: Option A, staff-confirmed checkpoint arrival

At the pickup checkpoint, a staff member who can see the person confirms a linked guardian is present for a specific student on a specific visit. The server re-derives every link (school, session, visit-student, active guardian relationship, no disassociation, no restriction) and writes a guardian `visit_party` row stamped with the staff actor. That row only satisfies the family-match (c1) input. It grants no authority, doesn't reserve or commit anything, doesn't confirm handoff, and doesn't clear any hold. Delegates keep the existing QR validate path; there is no QR-less delegate path.

Why A: it uses the trust boundary the system already relies on (in-person staff, the same roles that run QR validate), reuses `visit_party` as built, needs no new mode, hardware, GPS or geofence, and keeps parent signals out of authorization, as spec 09 requires.

### 3.1 Who records and who may confirm

- **May confirm (write):** `pickup_staff` and `enhanced_verifier` at the visit's school. This is the same set as `QR_VALIDATE_ROLES`. Spec 18: pickup staff confirm handoff and enhanced verifiers do driver verification, so they're the people physically at the checkpoint.
- **May not write:** `rcc_operator` (remote; spec 07 RCC "inspects arrival" but can't see the person; read only), `classroom_staff`, `school_admin`, `exception_operator`, `guardian`, delegate, `device_adapter`, display. These get 403 `ROLE_DENIED`. A user holding several roles (for example Oak RCC, who also has `pickup_staff`) confirms only through the pickup_staff role. The actor's role is recorded.
- **How staff verify the person:** the school's existing in-person practice (the guardian roster shown to the checkpoint). This proposal defines no new identity method. See open question P2-076-Q1.
- **Proposed route (not added to OpenAPI):** `POST /v1/visits/{visitId}/guardian-arrival` with body `{ studentId, guardianUserId }` and `X-School-Id`. The server stamps actor and time; additional properties are rejected. No `expectedVersion`; `visit_party (visit_id, student_id)` uniqueness makes it idempotent.

### 3.2 Parent-reported vs confirmed checkpoint arrival

| | Parent-reported | Confirmed checkpoint (this proposal) |
|---|---|---|
| Source | Guardian's own device | On-site staff (`pickup_staff` / `enhanced_verifier`) |
| Trust | Supporting signal only (spec 09) | Staff attestation, audited |
| Writes `visit_party` | **Never** | Yes (guardian row) |
| Satisfies family match (c1) | **No** | Yes, as one input among (a), (b), date, disassociation |
| Grants pickup / handoff / clears hold | No | **No** |

This proposal adds **no** parent write. If a parent "I'm here" signal is ever added (Option C), it must stay informational and never write `visit_party`.

### 3.3 Linking (reuse `visit_party`)

One guardian row: `visit_party(tenant_id, school_id, visit_id, student_id, guardian_user_id, delegation_id = NULL, recorded_at, actor_id)`. The existing exactly-one-party CHECK and the unique `(visit_id, student_id)` key apply unchanged. Each link is derived on the server, never trusted from the client:

- **school:** `vehicle_visit.school_id` = `X-School-Id` = actor's school = `student.school_id`.
- **session:** the visit belongs to an open (not `closed`) `dismissal_session`.
- **student ↔ visit:** an existing `visit_student` row for (visit, student), the same check reserve runs as P2-059a (b).
- **guardian ↔ student:** an active `guardian_student_relationship` (same school, `effective_from <= now`, `effective_to` null or later), the same function as `guardianActiveForStudent`.

**Proposed additive columns (optional, not implemented):** `source TEXT CHECK (source IN ('qr_validate','checkpoint_confirm'))` and `actor_role TEXT`. `actor_id`/`recorded_at` already cover who and when. Without `source`, audit can't tell a QR-written row from a staff-confirmed one except by party type. Recommended, but not essential.

> **Update P2-097h (Oct 25 2026, as built by Backend P2-101 NF-9 at `25e89fa`):** QR validate now stamps `actor_id`, `actor_role` (`pickup_staff` preferred, else `enhanced_verifier`) and `source = 'qr_validate'` on every party write. It also writes one `audit_event` (`entity_type = visit_party`): `visit_party.qr_validate_record` for a new row, or `visit_party.qr_validate_replace` when an unbound row is replaced (`before_state` = the replaced party, including its old `actor_role`/`source`). A row bound to a pending or committed reservation is never re-pointed: QR gets 409 `VISIT_PARTY_CONFLICT` and nothing is written. Q3 (QR over an unbound guardian row) is unchanged and stays OPEN for Chandra. See `validateQrPresentation` in openapi.yaml.

### 3.4 Error handling (proposed)

Order: role → school → visit/session → student link → disassociation → guardian link → restriction → existing row.

| Case | Status / code | Reuse? | Effect |
|---|---|---|---|
| Caller lacks pickup_staff / enhanced_verifier | 403 `ROLE_DENIED` | existing | nothing written |
| Visit, student or guardian at another school | 403 `CROSS_SCHOOL_DENIED` | existing | nothing written; no detail leaked |
| Unknown visit / student | 404 `NOT_FOUND` | existing | nothing written |
| Session closed | 409 `SESSION_CLOSED` | existing | nothing written |
| Visit terminal (`exited`, `cancelled`, `pickup_resolved`) = **stale** | 409 `INVALID_TRANSITION` | existing | nothing written |
| No `visit_student` row for (visit, student) | 409 `VISIT_MISMATCH` | existing | nothing written |
| Visit has a recorded disassociation | 409 `VISIT_DISASSOCIATED` | existing | nothing written; no re-link (P2-048a limitation stands) |
| Guardian has no active relationship to the student | 409 `VISIT_MISMATCH` | existing | nothing written |
| Relationship carries a `restriction_ref` or lacks pickup permission (**restricted pickup**) | 409 `PICKUP_RESTRICTED` | **new (proposed)** | nothing written; generic message, no restriction detail (E1); staff are directed to the office/exception flow |
| **Duplicate**, same guardian already recorded | 200, existing row returned | n/a | idempotent; no new write, no new audit beyond a read |
| Different party already recorded for (visit, student) | 409 `VISIT_PARTY_CONFLICT` | **new (proposed)** | nothing written; existing row kept |
| Body over 1 MiB / malformed / extra fields | 413 / 400 / 422 `VALIDATION` | existing | nothing written |

Every successful write emits an audit record (actor, role, visit, student, guardian, time). A proposed event, `visit.party_recorded`, would follow the outbox conventions; its shape is deferred to the contract task after approval.

**Existing QR behavior to align (flag, not changed here):** `recordDelegateVisitParty` currently **overwrites** an existing row (it sets `delegation_id` and clears `guardian_user_id`). For consistency with the `VISIT_PARTY_CONFLICT` rule, QR validate should not silently replace a guardian row. See Q3.

### 3.5 UI changes (proposal level only, no screen builds)

- **TeacherView / pickup checkpoint (pickup_staff, enhanced_verifier):** on an Enhanced visit card, a "Confirm guardian present" action listing only the linked, active guardians for that student (name only). A clear state: "Guardian arrival confirmed — verification still required before handoff." A restricted guardian appears as "See office" with no detail. Holds remain visible and unaffected (consistent with the separately authorized hold visibility on /pickup).
- **RCC (read only):** the queue card shows party status for each student: none / guardian confirmed (by whom, when) / delegate QR validated. RCC sees `VISIT_MISMATCH`-pending visits so it can direct staff. No write control.
- **ParentView:** none required. At most a broad read-only status ("Arrival confirmed by school") for the guardian's own child, per spec 09's broad-status rule. No "I'm here" button in this proposal.

### 3.6 What must be true

**Before Enhanced reserve-release / commit-consumption (unchanged, plus this row):** `visitId` present; same school and session (a); `visit_student` link (b); delegation `school_date` = session date; visit not disassociated; a `visit_party` row satisfying (c1) **or** (c2); then the existing protocol decisions. Commit re-runs all of these inside its transaction. Arrival alone satisfies only (c).

**Before physical handoff (unchanged):** every existing handoff precondition still holds: dismissal state, no active hold/retain, visit not disassociated (P2-048a / P2-059a rule 6), Enhanced verification and a committed consumption where Enhanced applies, and the pickup_staff confirmation itself. A guardian `visit_party` row never substitutes for any of these.

## 4. Worked synthetic Oak example (seed actors)

Oakridge Elementary (synthetic), Enhanced Security, today's Chicago session. Seed: guardian **Avery Quinn (demo)** has active relationships to **Jordan Quinn** and **Riley Quinn**; **Oak Pickup Staff (exception cover)** holds `pickup_staff`; **Oak Enhanced Verifier** holds `enhanced_verifier`.

1. Avery's vehicle arrives; visit V1 is queued with `visit_student` rows for Jordan and Riley. Reserve for Jordan now returns 409 `VISIT_MISMATCH` (no party).
2. Avery reports "I'm here" by phone or app. Nothing is written; reserve still fails. *(Parent signal ≠ arrival.)*
3. At the checkpoint, Oak Enhanced Verifier confirms Avery for Jordan on V1 → 200, a `visit_party(V1, Jordan, guardian=Avery, actor=Verifier)` row. Repeating the call → 200, same row.
4. Reserve-release for Jordan on V1 now passes (c1), and all other checks pass as before. Riley has no party row yet, so Riley's reserve still gets `VISIT_MISMATCH` until a row is confirmed for Riley.
5. Jordan has an active hold. Handoff still returns the existing hold refusal; arrival didn't clear it.
6. Negative cases: Pine Guardian confirmed for Jordan → `VISIT_MISMATCH` (no relationship; at Pinecrest also `CROSS_SCHOOL_DENIED`). Oak Classroom Staff attempts the confirm → `ROLE_DENIED`. Casey Quinn confirmed after Avery's row exists → `VISIT_PARTY_CONFLICT`. V1 disassociated → `VISIT_DISASSOCIATED`.

## 5. Acceptance criteria (for Chandra to approve or reject)

1. Only `pickup_staff` or `enhanced_verifier` at the visit's school can record guardian arrival; every other role gets 403 `ROLE_DENIED`.
2. A cross-school visit, student or guardian gets 403 `CROSS_SCHOOL_DENIED` and nothing is written.
3. A guardian row is written only if the guardian has an active `guardian_student_relationship` to the student; otherwise 409 `VISIT_MISMATCH`.
4. The student must already be linked to the visit (`visit_student`); otherwise 409 `VISIT_MISMATCH`.
5. A disassociated visit gets 409 `VISIT_DISASSOCIATED`; there is no re-link and nothing is written.
6. A closed session gets 409 `SESSION_CLOSED`; a terminal visit gets 409 `INVALID_TRANSITION`.
7. A restricted relationship gets 409 `PICKUP_RESTRICTED` with no restriction detail in the response.
8. Confirming the same guardian again is idempotent (200, one row); a different existing party gets 409 `VISIT_PARTY_CONFLICT`, and the existing row is unchanged.
9. Parent self-report never writes `visit_party` and never satisfies the family match.
10. A guardian row does not reserve, commit, confirm handoff, clear or bypass a hold, or grant any role.
11. Enhanced reserve and commit pass (c) with a guardian row and keep every other existing check; commit re-checks in-transaction.
12. Delegates still need a successful QR validate; there is no staff-confirm path for delegates.
13. Every successful write is audited with actor, role, visit, student, guardian and time.
14. Standard mode behavior is unchanged; no GPS, geofence, hardware or new mode is introduced.

## 6. Non-goals

- No QR bypass for delegates. Delegate confirmation without QR stays **DEFERRED**.
- Arrival ≠ authority: no pickup authority, no handoff confirmation, no hold bypass.
- No GPS, geofencing, hardware replacement or architecture expansion.
- No new security modes (Standard / Enhanced only).
- No parent write route in this proposal.
- Real data: synthetic only.
- Out of scope, separately authorized (not part of arrival): 500-character cap on close-session `reasonForRemainingOpen` / `nextFollowUp` (contract P2-065a); hold visibility on /pickup for Teacher (visibility only).

## 7. Open questions

- **P2-076-Q1 Identity method:** what in-person check does staff perform before confirming (roster name, photo, ID)? This proposal assumes the school's existing practice and defines none.
- **Q2 Restriction semantics:** which `guardian_student_relationship.permissions` value means "may pick up", and does any non-null `restriction_ref` block arrival recording, or only specific ones?
- **Q3 QR overwrite:** should `POST /qr-presentations/validate` stop overwriting an existing guardian row (return `VISIT_PARTY_CONFLICT`), to match this proposal? That would change existing behavior and needs approval.
- **Q4 Correction:** if staff confirm the wrong guardian, who may clear the row (for example school_admin with a reason)? Not proposed here; until decided, the visit stays as recorded.

## 8. Decision

- [x] Approve recommended approach (Option A)
- [ ] Approve with edits: ______________________
- [ ] Reject: ______________________

Decided by: Chandra (relayed by RG Coordinator) Date/time (CT): ~9:30 PM 2026-10-15
