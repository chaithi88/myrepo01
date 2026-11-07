# TASK-P2-120a — Chandra decision batch 1–17 contract/ADR deltas

**Owner:** Architect. **Branch:** `task/P2-120a-decision-contracts` from `501fe3e2`. Local only: no push. Contracts, docs, fixtures, validators, ADR-013, this handoff only. Synthetic data. Standard/Enhanced only.

**Source of truth:** Chandra decisions 1–17, 2026-11-07 2:45 PM CT, as recorded by Coordinator in `/workspace/rideguard-coord/CHANDRA_DECISIONS_2026-11-07.md`. Cite as **Chandra decision N, 2026-11-07, as recorded by Coordinator**.

**RF-5 inventory (read-only):** `docs/security/RF-5-inventory.md` @ main `ac6fc9a5` (P1–P8, E1–E18). This branch does not rebase onto that commit; contracts cite path + SHA.

**Coordinator working rulings (integrator), 2026-11-07** (not Chandra decisions): Q-RF5-C, Q-RF5-D, Q-RF5-E. **OPEN pending Chandra (fail-closed):** Q-RF5-A, Q-RF5-B.

Still UNAPPROVED: Q1, Q2, Q4, custody, QR bypass, delegate-without-QR.

---

## Backend deltas (build these)

Numbered list of **(b) NEW** behaviours. Codes, statuses, check order, file:line hints at base `501fe3e2`.

### 1. Q3 — refuse second party on QR validate (Chandra decision 1) — E13
- **Route:** `POST /qr-presentations/validate`
- **Change:** When a `visit_party` row exists for (visit, student) naming a **different** party — including an **unbound** guardian row — return **409 `VISIT_PARTY_CONFLICT`** ("A different party is already recorded for this student on this visit"). **No silent overwrite.** Stop `visit_party.qr_validate_replace` for a different party.
- **Check order:** after same-delegation idempotent 200; after live-reservation 409; **before** any replace write.
- **Today:** `authorizationProtocolService.ts` `recordDelegateVisitParty` :389-402 still replaces unbound rows.
- **Takeover only via §16.**

### 2. C1 — Standard per-person checks (Chandra decision 2) — E9
- **Route:** `POST /dismissals/{id}/handoff` (and any Standard commit path that short-circuits authz)
- **Change:** Standard must check recorded pickup party eligibility (`guardianEligibility === 'eligible'` / active eligible delegate), per-child authorization, restrictions, holds. **Not** driver-ID, **not** QR.
- **Refusal:** 403 `AUTHORIZATION_INVALID` (ineligible/restricted, neutral); holds keep existing `RELEASE_HOLD` / transition codes.
- **Today:** `dismissalService.ts:570` `authorizationValid = mode === 'STANDARD'`.

### 3. Q5 — acceptance before approve (Chandra decision 14) — E15
- **Route:** `POST /invitations/{id}/approve`
- **Change:** If `accepted_at` is null → **409 `INVITATION_NOT_ACCEPTED`** ("Guardian must accept the invitation before school approval").
- **Check order:** after `INVITATION_EXPIRED`, `INVITATION_NOT_OPEN`; **before** `VERSION_CONFLICT`. Include in conditional UPDATE (`accepted_at IS NOT NULL`) and `throwLostInvitationTransition`.
- **Today:** `guardianService.ts` `decideInvitation` :637-718 does not read `accepted_at` on approve.

### 4. Sessions — one active per school+date (Chandra decision 15)
- **Route:** `POST /sessions/{id}/start`
- **Change:** If another session of this school with the same `school_date` is `active` → **409 `SESSION_DATE_ACTIVE`** ("An active session already exists for this school date"); write nothing.
- **Check order:** after NOT_FOUND / VERSION_CONFLICT / INVALID_STATE; before CAS to active.
- **Today:** `sessionService.ts` `startSession` :100-138 — no same-date guard.
- Reopen existing closed dated session; never create a replacement while one is active.

### 5. Return-to-class (Chandra decision 15) — E11; Q-RF5-D
- **Route:** `POST /dismissals/{id}/return-to-class` (**new**)
- **Body:** `{ expectedVersion, reason, responsibleStaffId }`
- **Roles:** `classroom_staff`, `pickup_staff` (as contracted)
- **Preconditions:** state `release_authorized`; if `handed_over` → **409 `HANDOFF_ALREADY_CONFIRMED`**
- **Effects:** invalidate outstanding release permission; every later attempt re-runs full checks (**Q-RF5-D**); never erase physical handoff; audit actor/time/reason/staff.

### 6. O2 guardian takeover (Chandra decision 16) — E12; Q-RF5-E
- **Route:** `POST /visits/{visitId}/guardian-takeover` (**new**)
- **Body:** `{ studentId, guardianUserId }`
- **Roles:** `pickup_staff`, `enhanced_verifier`
- **Errors:** `TAKEOVER_NOT_ELIGIBLE` (delegate can still complete); `HANDOFF_ALREADY_CONFIRMED`; `PICKUP_RESTRICTED`; etc. (see OpenAPI)
- **Effects:** superseding guardian party; keep grant row + history; **never revive** delegate permission (**Q-RF5-E**); fresh guardian authz required after.

### 7. STUDENT_UNAVAILABLE for absent / dismissed_other_method (Chandra decision 15)
- **Routes:** reserve, both commits, handoff, confirm-physical
- **Change:** If student disposition blocks car pickup (`absent` or `dismissed_other_method`) → **409 `STUDENT_UNAVAILABLE`** ("Student is not available for car pickup").
- Does not count as a vehicle release for P2-115b accounting.

### 8. NF-14 driverPersonId binding (Chandra decision 12) — E16 / P8
- **Route:** `POST /visits/{visitId}/driver-verifications` (+ handoff consume)
- **Change:** `driverPersonId` must match recorded pickup person on the visit; else **422 `DRIVER_PERSON_MISMATCH`**. Never trust arbitrary client IDs.
- **Today:** `verificationService.ts:36-74` free-text `person_ref`; `dismissalService.ts:500-501` no person compare.
- **Security must verify before NF-14 closes.**

### 9. Reopen reasons enum + Other (Chandra decision 11)
- **Route:** `POST /sessions/{id}/reopen`
- **Change:** `reason` enum = RCC `REOPEN_REASONS` + `Other`. Other requires `reasonExplanation` else **422 `REASON_EXPLANATION_REQUIRED`**. **Superseded minimum by P2-120b:** trimmed length ≥ 10 (was OpenAPI minLength 3).
- **Today:** `sessionService.ts:774` any non-empty string.

### 10. RF-5 use-point enforcement (Chandra decision 4; inventory E1–E18)
- Enforce rejection when `guardianEligibility !== 'eligible'` (**Q-RF5-C**) at every use point already gated; close gaps per inventory.
- **E1/E2 (Q-RF5-A)** and **E10 (Q-RF5-B):** implement **fail-closed** until Chandra decides; do not invent final by-id / replay policy.
- No auto-void of history.

### 11. PF-2 identity binding (Chandra decision 5) — product write path missing
- Enhanced: recorded pickup-person identity + applicable `authorized_driver`. Guardian bound to guardian; delegate to delegate+grant.
- **Flag:** `authorized_driver` write path still seed-only (`seed.ts:312-319`). Do not invent a write API in this task; schedule Backend follow-on. Until then gate remains as-built any-active-row (does not yet match person).

### 12. P2-097t (as-built docs) — already implemented
- Delegation commit already returns 404 `RESERVATION_UNKNOWN` / `GRANT_UNKNOWN`. Contract now declares 404. No product change.

### As-built only (no Backend change for behaviour)
- Item 6: no Standard confirm split.
- Item 10: keep `DISMISSAL_HOLD_RETAIN_ROLES`; **document conflicts** with ROLE_PERMISSIONS / access-matrix (server grants more). Do not broaden or narrow.
- Item 15 closed-session accounting: already P2-115b.
- c3 clarification: reservations not exclusive; first commit wins (already true).

---

## Error-code table

| Code | Status | Route(s) | Check position | Kind |
|------|--------|----------|----------------|------|
| `VISIT_PARTY_CONFLICT` | 409 | QR validate | After live-reservation conflict; before replace | (b) broaden to unbound |
| `INVITATION_NOT_ACCEPTED` | 409 | invitation approve | After NOT_OPEN; before VERSION_CONFLICT | (b) NEW |
| `SESSION_DATE_ACTIVE` | 409 | session start | After INVALID_STATE; before CAS | (b) NEW |
| `HANDOFF_ALREADY_CONFIRMED` | 409 | return-to-class, takeover | When physical handoff exists | (b) NEW |
| `TAKEOVER_NOT_ELIGIBLE` | 409 | guardian-takeover | When delegate can still complete | (b) NEW |
| `STUDENT_UNAVAILABLE` | 409 | reserve/commit/handoff/confirm | When absent / dismissed_other_method | (b) NEW |
| `REASON_EXPLANATION_REQUIRED` | 422 | session reopen | Other without explanation | (b) NEW |
| `DRIVER_PERSON_MISMATCH` | 422 | record driver verification | Before insert | (b) NEW |
| `RESERVATION_UNKNOWN` / `GRANT_UNKNOWN` | 404 | delegation commit | As built decideCommit | (a) P2-097t |
| `AUTHORIZATION_INVALID` | 403 | Standard handoff (C1) | When party ineligible | (b) NEW use |
| `ALREADY_CONSUMED` | 409 / 200 validate | commits / validate after first commit | c3 / P2-115b | (a) |

---

## Security verification points
- E1–E18 per `docs/security/RF-5-inventory.md` @ `ac6fc9a5`.
- NF-14 (E16) before closing NF-14.
- Q3 refuse (E13); C1 Standard (E9); Q5 (E15); return-to-class (E11); O2 (E12); SESSION_DATE_ACTIVE; STUDENT_UNAVAILABLE.
- Confirm item 10 role conflict is documentation-only (no silent role change).

---

## Clarification questions (items 2 / 3 / 5)

### Item 5 (PF-2) — recommended to ask Chandra
**Question:** For Enhanced **guardian** pickup on foot (no vehicle), does "applicable authorized_driver record" still require an active `authorized_driver` row for that student, or only when a lasting vehicle/driver identity is in play?

**Recommendation:** Require recorded guardian identity + NF-14-bound driver verification for Enhanced guardian handoff. Keep `authorized_driver` as an additional gate when a lasting driver record exists for vehicle pickup; until a product write path exists, do not invent one. If Chandra wants today's any-active-row gate for every Enhanced handoff, say so explicitly.

**Blocks:** Final PF-2 guardian-on-foot contract; Backend product write path for `authorized_driver`; whether seed-only rows remain mandatory for guardian-only Enhanced demos.

### Item 2 (C1)
No clarification. Chandra: eligibility/restrictions/holds; **not** mandatory identity verification. Contract matches; Backend implements E9.

### Item 3 (AUD-R)
Out of P2-120a (proposal P2-122a). No question from this task.

---

## Conflicts flagged (item 10)
- Server: `DISMISSAL_HOLD_RETAIN_ROLES` = `pickup_staff`, `rcc_operator` (`roles.ts:52-55`).
- Docs: `ROLE_PERMISSIONS.md` lists retain under Pickup staff only; omits Hold/Retain for `rcc_operator`. `access-matrix.csv` has no Hold/Retain rows for `rcc_operator`.
- Chandra: keep as built; flag before changing. **Do not resolve by editing product roles in this task.**

---

## Findings
1. Q3 overwrite path still live at `recordDelegateVisitParty` :389-402 — must become 409.
2. C1 not implemented (`authorizationValid = STANDARD`).
3. Approve does not check `accepted_at`.
4. `startSession` allows multiple active same-date sessions.
5. Return-to-class and O2 takeover routes do not exist.
6. `driverPersonId` still free text.
7. RF-5 by-id get/revoke still ungated (Q-RF5-A OPEN).
8. `authorized_driver` seed-only — product write missing under PF-2.
9. Upper-case/malformed id residuals remain backlog P2-113.

---

## Commits / tests
See Architect report for SHAs. `npm test` in `packages/contracts` must be green.
