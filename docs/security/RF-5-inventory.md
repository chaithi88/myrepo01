# RF-5 inventory — affected passes and every server use point

**Task:** P2-125s-prep  
**Author:** RG Security  
**Recorded:** Sat 2026-11-07 ~2:50 PM CT (America/Chicago)  
**Target main SHA:** `501fe3e29cfb9acdd33d28aadaed0c63aeaefac8` (local main tip; merge P2-109f / demo restart to `ff0554ab`)  
**Branch / worktree:** `task/P2-125s-prep-rf5-inventory` @ `/workspace/rideguard-wt-security-p2125prep`  
**Method:** code-read of local main (sql.js / PGlite / TCP pg behaviour cited from prior Security rechecks where noted). No product code changes. Local synthetic only. No production claims. **SEC-004 and RG-016 stay OPEN. No G1.**

---

## 1. Decision and prior RF-5 definition (quoted)

### Chandra decision batch 1–17 (Coordinator-reported, Sat 2026-11-07 2:45 PM CT)

Source (reported): `/workspace/rideguard-coord/CHANDRA_DECISIONS_2026-11-07.md`. Treat as **reported**, not independently verified with Chandra in this task.

**RF-5 (item 4) — exact text:**

> RF-5: keep affected passes unusable, no auto-void of history. Server-side rejection at every use point. Document exactly which passes; verify no replay/alternate route can make them usable.

**Related decisions this inventory must support (exact quotes):**

| Item | Topic | Exact text (abbrev where long) |
|------|--------|--------------------------------|
| 1 / Q3 | Second party on bound visit | `REFUSE with conflict (409). No silent overwrite. Takeover only via item 16.` |
| 2 / C1 | Standard per-person checks | `APPROVED = check recorded pickup party's current eligibility, per-child authorization, restrictions, holds. NOT mandatory driver-ID verification, NOT QR in Standard. …` |
| 12 / NF-14 | Driver person ID | `fix APPROVED. Replace placeholders with validated pickup-person identity bound to visit + verification. Never trust arbitrary client IDs. Security must verify before NF-14 closes.` |
| 14 / Q5 | Invitation acceptance | `guardian acceptance required before school-admin approval; 409 if missing. Atomic transitions; denial/revocation/concurrent changes cannot be overridden.` |
| 15 | Sessions & release / return-to-class | `At most one active dismissal session per school + school-local date; … APPROVED: return committed-but-not-handed-over student to class with recorded reason + named responsible staff. Before another pickup attempt: safely invalidate outstanding release permission; require fresh authorization checks. Never reset/erase an actual physical handoff. Actual releases in closed sessions still count. Absent and dismissed-another-way do NOT count as vehicle pickup releases but remain explicit dispositions and must NOT leave the student available for car pickup.` |
| 16 / O2 | Stuck guardian / takeover | `APPROVED explicit audited guardian takeover only after delegate's pass and any outstanding reservation/release permission can no longer complete pickup; verify no physical handoff occurred; atomic; revalidate guardian eligibility; fresh guardian authorization. No silent overwrite, auto takeover, or revival of delegate's old permission.` |

### Historical Security RF-5 (pre-decision)

Prior Security findings (P2-084s / P2-091s) defined **RF-5 / OPEN-A (Low)** narrowly as:

> A restricted creator can still read and revoke their own delegation by id (`getDelegation` / `revokeDelegation` creator-scoped; no eligibility gate). Tied to Q2/Q3. Lists hide restricted creators' rows; by-id does not. Existing delegations are not auto-voided.

Chandra's item 4 **broadens** the requirement: do **not** auto-void history; instead make **affected passes unusable** via **server-side rejection at every use point**, and **document exactly which passes**. This inventory is that document for Backend P2-123\* enforcement and later Security P2-125s recheck.

---

## 2. What "affected" means (inventory scope — not a new policy)

For this inventory, a pass is **affected** when any of the following make further **use** unsafe under Chandra's decisions / specs, while **history rows must remain** (no auto-void of past audit / past commits / past physical handoffs):

1. **Creator / recorded party becomes ineligible** — restricted, unlinked, or expired-only relationship (`guardianEligibility !== 'eligible'`).
2. **Delegation grant leaves `active`** — revoked, expired, or consumed.
3. **Claim / presentation expiry or rotation** — claim past `expires_at`; presentation past TTL or superseded by renew.
4. **Visit / party invalidation** — visit disassociated; recorded party overwritten (Q3 refuse); return-to-class (item 15) requiring invalidation of outstanding release permission; O2 takeover (item 16) requiring delegate pass + outstanding reservation/release to be unable to complete.
5. **Cross-scope misuse** — wrong school, wrong student, wrong visit, wrong session/date, wrong edge epoch, case/format variants of ids.

**Out of RF-5 "pass" scope (documented so Backend does not mis-scope P2-123\*):**

| Artifact | Why out of RF-5 pass inventory |
|----------|--------------------------------|
| Synthetic HS256 Bearer JWT (`auth/syntheticToken.ts`) | Actor identity for local synthetic auth (SEC-003), not a pickup/authorization pass. Rotation/revoke is account/session, not RF-5. |
| Display / RCC / Teacher UI sessions | Same Bearer; no separate display pass token in cloud-api. |
| Simulated RFID `credentialRef` / LPR plate | Explicitly **not** driver authorization (device-adapters). |
| Idempotency_record rows | Replay cache, not a pass; listed under each pass's **replay paths**. |
| Audit / invitation / relationship history rows | Must be preserved (AUD-R item 3; RF-5 "no auto-void of history"). |

---

## 3. Pass types RF-5 covers (exact list)

| ID | Pass type | Lifetime / form | Primary tables |
|----|-----------|-----------------|----------------|
| **P1** | Delegation grant | One student + school date + window; states `active` → `revoked` / `expired` / `consumed` | `delegation` |
| **P2** | Delegation claim token | Opaque SMS/deep-link secret; hash stored; expires with window | `delegation_claim` (`token_hash`, `expires_at`, `access_approved_at`) |
| **P3** | QR presentation opaque | Short-TTL rotating presentation; hash stored; renew invalidates priors | `qr_presentation` (`nonce_hash`, `expires_at`, `key_version`) |
| **P4** | Release reservation | Short-lived Enhanced reserve; not consumption | `release_reservation` |
| **P5** | Release commit / consumption | Immutable `releaseCommitId` after commit; binds grant or guardian party | `release_reservation.release_commit_id`; `delegation.consumption_release_commit_id` (delegate) |
| **P6** | Invitation accept token | Opaque invite accept secret; hash stored | `guardian_invitation.accept_token_hash` |
| **P7** | Guardian arrival / visit_party binding | Not a secret token; recorded party that enables guardian Enhanced path | `visit_party` |
| **P8** | Driver verification record | Enhanced prerequisite; free-text `person_ref` today (NF-14) | `driver_verification` |

P1–P5 are the core **pickup authorization passes**. P6 is relationship-establishment (Q5). P7–P8 are **binding/prerequisite artifacts** Chandra items 5/12/15/16 require to stay consistent when passes are invalidated.

---

## 4. Per-pass inventory

### P1 — Delegation grant

**Issuance:** `POST /v1/delegations` → `delegationService.createDelegation` (`delegationService.ts:263`). Requires `requireLinkedWithCreatePerm` (eligibility + `create_delegation` perm); restricted → `409 PICKUP_RESTRICTED`. Mints claim (P2) in same tx (P2-110).

**Storage:** `delegation` row (state, version, `authorization_revision`, window, creator). **No plaintext claim** on the grant row. Idempotency body strips `claimToken` (P2-105b / NF-15).

**Use / mutate endpoints:**

| Method | Path | Handler | Service |
|--------|------|---------|---------|
| GET | `/v1/delegations` | `register.ts:1256` | `listDelegations` `:200` — eligibility-filtered list |
| GET | `/v1/delegations/:delegationId` | `register.ts:1303` | `getDelegation` `:233` — **creator-only, no eligibility** |
| POST | `/v1/delegations/:delegationId/revoke` | `register.ts:1312` | `revokeDelegation` `:354` — **creator-only, no eligibility** |
| POST | `/v1/delegations/:delegationId/reserve-release` | `register.ts:1380` | `reserveRelease` `authorizationProtocolService.ts:689` |
| POST | `/v1/delegations/:delegationId/commit-consumption` | `register.ts:1432` | `commitConsumption` `:831` |
| (party-neutral) | `/v1/visits/:visitId/students/:studentId/reserve-release` | `register.ts:1483` | `reserveVisitRelease` `:1136` — uses grant if party is delegate |
| (party-neutral) | `/v1/release-reservations/:reservationId/commit-consumption` | `register.ts:1514` | `commitReservation` `:1273` |
| POST | `/v1/qr-presentations/validate` | `register.ts:1349` | `validateQrPresentation` `:508` — reads grant state + creator eligibility |
| (claim path) | `/v1/claims/:claimToken*` | `register.ts:1854+` | `computeOutcome` — grant state + creator eligibility |

**Alternate routes:** delegation-scoped reserve/commit **and** party-neutral reserve/commit; Standard handoff does **not** consume the grant (no QR required — C1). RCC override is Hold/Retain on dismissals, not a grant consume path (item 10). Offline/edge: Enhanced new commits stop when cloud unavailable (spec 05); edge uses signed Bearer only.

**Replay paths:** idempotency on create (201 without `claimToken` on replay); reserve/commit same-key replay with `replay:true`; lazy-expire on read; second session/date refused by date/session checks; after revoke → `GRANT_REVOKED` / revoke `already_committed` if consumed; cross-school → 404/WRONG_SCOPE; cross-student → `STUDENT_MISMATCH` / `VISIT_MISMATCH`.

**Invalidating transitions:** revoke; lazy expire past `window_end`; consume at commit; creator ineligible (use-point rejection, row untouched — D9); return-to-class / O2 must leave grant unable to complete (item 15–16) — **enforcement TBD in P2-123\***.

**Spec / decision:** specs/05 lifecycle steps 1–8; RF-5 no auto-void; lists already hide restricted (RF-4).

**Current behaviour (code-read @ 501fe3e2):** create/list gated; **by-id get/revoke still usable by restricted creator** (classic RF-5 gap). Reserve/commit/validate/claim outcome reject when creator ineligible (P2-082/086 R-3). History not voided.

---

### P2 — Delegation claim token

**Issuance:** minted once in `createDelegation` (`mintDelegationClaimToken`, hash `sha256` into `delegation_claim`). Returned only on first 201; stripped from idempotency_record (P2-105b). Cleanup script `stripDelegationClaimTokens` (dry-run unless approved).

**Storage:** `delegation_claim.token_hash` (+ `expires_at`, `access_approved_at`). Plaintext only in first HTTP response (and historically in some idempotency bodies — cleanup pending Chandra item 13).

**Use endpoints:**

| Method | Path | Handler | Service |
|--------|------|---------|---------|
| GET | `/v1/claims/:claimToken` | `register.ts:1854` | `resolveClaim` `:345` |
| POST | `/v1/claims/:claimToken/approve-access` | `register.ts:1863` | `approveAccess` `:354` |
| POST | `/v1/claims/:claimToken/presentations` | `register.ts:1871` | `mintOrRenewPresentation` `:416` |
| POST | `/v1/claims/:claimToken/presentations/renew` | `register.ts:1887` | same |

Public/light gate: possession of opaque token + rate limit (`claimsRateLimit.ts`). No staff Bearer.

**Alternate routes:** none other than mint vs renew (same function). No offline mint.

**Replay paths:** resolve is read-only; approve-access idempotent if already approved; mint rotates presentations; unknown/empty → `invalid`; expired claim → `expired`; creator ineligible → `unavailable` (neutral, no restriction leak); revoked/consumed grant → matching outcome. Cross-school claim/grant mismatch → `denied`.

**Invalidating transitions:** claim `expires_at`; grant revoke/expire/consume; creator ineligible; window wrong; active reservation → `already-in-progress` (mint blocked).

**Spec / decision:** specs/05 steps 3–4; RF-5 unusable at every use point.

**Current (code-read):** eligibility checked in `computeOutcome` (`claimPresentationService.ts:218-229`). Pass does not void on restriction.

---

### P3 — QR presentation opaque

**Issuance:** `mintOrRenewPresentation` after `access_approved_at`; invalidates prior presentations (`invalidatePriorPresentations` `:382`); stores `sha256(opaque)` in `qr_presentation`.

**Storage:** hash only in DB; plaintext opaque returned to client for QR encode.

**Use endpoints:**

| Method | Path | Handler | Service |
|--------|------|---------|---------|
| POST | `/v1/qr-presentations/validate` | `register.ts:1349` | `validateQrPresentation` `:508` |

Validate ≠ consume. On success records delegate `visit_party` (`recordDelegateVisitParty`). Roles: `QR_VALIDATE_ROLES`.

**Alternate routes:** none. Teacher Enhanced verifier and RCC do not bypass validate. Standard mode: **no QR required** (C1 / decision 2).

**Replay paths:** expired → `QR_EXPIRED`; unknown → `QR_UNKNOWN`; revoked/expired/consumed grant → matching codes; creator ineligible → neutral `GRANT_NOT_ACTIVE`; wrong visit/student/date/disassoc → `WRONG_SCOPE` (P2-111/112); non-canonical visitId → `422` before DB (P2-112b/c); idempotency stores only 200s — failed validates not cached as success.

**Invalidating transitions:** TTL expiry; renew; grant state change; creator ineligibility; visit binding failure; O2/return-to-class must prevent further successful validate that enables pickup (item 16).

**Spec / decision:** specs/05 steps 5–8; validate≠consume; RF-5.

**Current (code-read):** creator eligibility at `:635-655`; visit binding before expiry/state (`:561-566`).

---

### P4 — Release reservation

**Issuance:**

1. **Delegation-scoped:** `POST /v1/delegations/:delegationId/reserve-release` → `reserveRelease` `:689` (requires `visitId`, Enhanced checks, party binding).
2. **Party-neutral:** `POST /v1/visits/:visitId/students/:studentId/reserve-release` → `reserveVisitRelease` `:1136` (guardian or delegate recorded party).

**Storage:** `release_reservation` (+ `guardian_user_id` / `visit_party_id` from 0018). Scoped idempotency keys `p2088:` / `p2088d:`.

**Use → commit:** see P5.

**Alternate routes:** two reserve paths above; both Enhanced-only (`MODE_NOT_ENHANCED`). Standard has no reservation. Batch endpoints do **not** reserve. Offline: new Enhanced reserves stop without cloud.

**Replay paths:** same scoped idempotency key → stored reservation with `replay:true`; unique-violation loser replays winner (NF-8); different actor/student/visit with same raw key does not cross-replay (NF-5); expired reservation fails at commit; after party change → `VISIT_MISMATCH` at commit; cross-school scoped by `actor.schoolId`.

**Invalidating transitions:** TTL; party change; visit disassociation; creator/party ineligibility at commit; per-student-per-date lock (P2-115b); return-to-class must invalidate outstanding reservation (item 15) — **gap until Backend implements**.

**Current (code-read):** party eligibility via `resolveRecordedParty` (guardianEligibility / delegate creator eligibility) at reserve; commit re-checks party identity + eligibility path through grant decideCommit / party match.

---

### P5 — Release commit / consumption

**Issuance (linearization):**

| Method | Path | Handler | Service |
|--------|------|---------|---------|
| POST | `/v1/delegations/:delegationId/commit-consumption` | `register.ts:1432` | `commitConsumption` `:831` |
| POST | `/v1/release-reservations/:reservationId/commit-consumption` | `register.ts:1514` | `commitReservation` `:1273` |

Delegate path CAS-updates grant → `consumed` + `consumption_release_commit_id`. Guardian path: consumption **is** `release_commit_id` on the reservation (no grant).

**Downstream use:**

| Method | Path | Service |
|--------|------|---------|
| POST | `/v1/dismissals/:dismissalId/handoff` | `authorizeRelease` `dismissalService.ts:544` — Enhanced requires `findCommittedConsumption` + bound driver verification; re-checks guardianEligibility for committed party (D3/NF-2) |
| POST | `/v1/dismissals/:dismissalId/confirm-physical-handoff` | `confirmPhysicalHandoff` `:631` — matches `releaseCommitId`; does not re-open consumption |

**Alternate routes:** Enhanced handoff only accepts matching commit (R-1 closed). Standard handoff sets `authorizationValid = true` without commit (**C1 gap** — decision 2 APPROVED eligibility checks; code-read still skips). Hold/Retain do not consume. RCC Advance disabled on ALREADY_CONSUMED (P2-118r) is UI-only.

**Replay paths:** commit idempotency / already-committed → `ALREADY_CONSUMED` or replay body; malformed reservationId → `422` before DB (OBS-13); concurrent losers → `409 ALREADY_CONSUMED` (OBS-12); per-date second release → refused (NF-18 / P2-115b); closed-session releases still count (item 15).

**Invalidating transitions:** item 15 return-to-class must **safely invalidate outstanding release permission** before another pickup — committed-but-not-handed-over needs explicit Backend behaviour (not auto-erase physical handoff). Item 16: no revival of delegate's old permission after takeover.

**Current (code-read):** Enhanced handoff eligibility re-check present; Standard handoff **no** per-person eligibility (C1 not implemented). Return-to-class invalidation **not** present as a dedicated pass-kill API in this tip (await Backend P2-123\*).

---

### P6 — Invitation accept token

**Issuance:** `POST /v1/invitations` → `guardianService` create (`:451`); hash in `accept_token_hash`; plaintext once; stripped from idempotency (P2-105 / NF-13).

**Use:**

| Method | Path | Service |
|--------|------|---------|
| POST | `/v1/invitations/accept` | `acceptInvitation` `:496` |
| POST | `/v1/invitations/:id/approve` | `decideInvitation` `:637` — Q5: must not approve without guardian acceptance |
| POST | `/v1/invitations/:id/deny` | same |

**RF-5 relevance:** not a pickup QR, but an **affected credential** for relationship establishment. After deny/revoke/expiry/accept, token must not establish a link via replay. Q5 (item 14) requires acceptance before approve.

**Current (code-read):** hash lookup; TTL lazy-expire; atomic decide (P2-107). Full Q5 matrix is for P2-125s after Backend P2-123\*.

---

### P7 — Guardian arrival / visit_party

**Issuance:** `POST /v1/visits/:visitId/guardian-arrival` → `confirmGuardianArrival` (`:152`); or successful QR validate → `recordDelegateVisitParty`.

**Use:** enables party-neutral reserve/commit; Enhanced handoff party binding (NF-10); blocks Q3 silent overwrite (item 1 — refuse 409; takeover only item 16).

**Invalidation:** visit disassociation; O2 takeover after delegate pass unusable; return-to-class. **Stale party after restriction:** arrival POST checks eligibility; existing row path / reserve uses `resolveRecordedParty` eligibility. Exact O2 takeover API is Backend P2-116b / P2-123\* territory.

---

### P8 — Driver verification

**Issuance:** `POST /v1/visits/:visitId/driver-verifications` → `verificationService` (stores client `driverPersonId` as `person_ref`).

**Use:** Enhanced handoff `boundDriverVerification` (NF-10) — bound to committed party timing/revision; **person identity not compared** today → **NF-14 OPEN** (item 12 APPROVED fix; Security must PASS before close).

**RF-5 overlap:** when outstanding release is invalidated (item 15), old verification context must not authorize a new handoff without fresh checks (spec 03 / INV-04 cited in code).

---

## 5. Enforcement checklist (Backend P2-123\* ↔ Security P2-125s probes)

One line per use point. Probe asserts refusal + **no write** + **no history void** unless noted.

| # | Use point | Backend must enforce | Recheck probe will assert |
|---|-----------|----------------------|---------------------------|
| E1 | `GET /v1/delegations/:id` when creator restricted/ineligible | **Chandra call:** gate vs allow revoke-only read — see Q-RF5-A. If gate: 404/403 indistinguishable; no student leak beyond today's behaviour | Restricted creator by-id read matches decided policy; list still hides |
| E2 | `POST .../revoke` when creator restricted/ineligible | Same as E1; revoke of own grant may remain desirable — **Q-RF5-A** | Policy-matched; no void of other rows; consumed → `already_committed` unchanged |
| E3 | Claim resolve / approve / mint/renew when creator ineligible | Outcome not `eligible`; no presentation mint; neutral copy | `unavailable` (or decided code); no `qr_presentation` insert |
| E4 | QR validate when creator ineligible | `valid:false`; no successful visit_party write for that pass | Neutral reason; party row unchanged for this attempt |
| E5 | Delegation reserve when creator/party ineligible | Refuse; no reservation row | 409 family; reservation count unchanged |
| E6 | Party-neutral reserve when recorded party ineligible | Same | Same |
| E7 | Either commit when party/grant ineligible or grant non-active | Refuse; no `release_commit_id`; grant not newly consumed | 409; DB unchanged |
| E8 | Enhanced handoff when committed party now ineligible | No match → `AUTHORIZATION_INVALID`; commit row retained (no auto-void) | 403; reservation/grant history intact (D9) |
| E9 | Standard handoff with restricted recorded party | **C1 APPROVED:** check eligibility/restrictions/holds | Refuse; no handoff write (**currently FAIL code-read** — `authorizationValid=true` for STANDARD) |
| E10 | Idempotency replay after ineligibility | Must not return a **fresh** success that bypasses E3–E8; cached prior success only if that success was legitimate at the time — **Q-RF5-B** | Replay of old 200 does not mint new presentation / new commit |
| E11 | Return-to-class (item 15) | Invalidate outstanding reservation + unconsumed grant permission; require fresh authz; never erase physical handoff | Outstanding reserve/commit/validate/handoff fail; `handed_over` untouched |
| E12 | O2 takeover (item 16) | Only after delegate pass + outstanding release cannot complete; atomic; revalidate guardian; no revival of old delegate permission | Pre-takeover: delegate paths fail; post: guardian fresh path only; 409 if handoff occurred |
| E13 | Q3 second party | 409 conflict; no silent overwrite | Probe Q3 cases |
| E14 | Invitation accept after deny/expiry/consume | No active relationship from stale token | 409/404; no relationship insert |
| E15 | Q5 approve without guardian acceptance | 409; atomic | Approve missing accept → 409; concurrent deny wins |
| E16 | NF-14 driver person at handoff | Bound validated pickup-person identity; never trust arbitrary client IDs | Forged `driverPersonId` does not authorize (**currently OPEN**) |
| E17 | Cross-school / cross-student / bad id variants | Existing WRONG_SCOPE / 422 / VISIT_MISMATCH | No leak; no write |
| E18 | Per-student per-date release | At most one release; losers ALREADY_CONSUMED | NF-18 / OBS-12 / OBS-13 regressions |

---

## 6. Gaps and open questions for Chandra (no policy decided here)

Flagged where spec and decision disagree, are silent, or code and decision diverge. **Chandra decides.**

| ID | Question | Why it matters |
|----|----------|----------------|
| **Q-RF5-A** | After restriction, may the creator still **read** and/or **revoke** their own delegation **by id**? Lists already hide (RF-4). Item 4 says keep passes unusable at every **use** point — is by-id revoke a "use" of the pass, or a safety control that should remain? | Classic RF-5/OPEN-A; Backend E1/E2 |
| **Q-RF5-B** | May idempotency replay return a **prior** successful mint/reserve/commit body after the creator later becomes ineligible, or must replays also fail closed? | E10; lost-ack vs RF-5 |
| **Q-RF5-C** | Exact set of "affected" triggers beyond restriction: expired-only link, admin disassociation, family transfer, school leave — confirm all map to `guardianEligibility !== 'eligible'` (Q2 still UNAPPROVED for which restriction **values** count). | Scope of server rejection |
| **Q-RF5-D** | Return-to-class (item 15): should outstanding **presentations** and **claim links** also become unusable immediately, or only reservation/release permission? | E11 breadth |
| **Q-RF5-E** | O2 takeover (item 16): required terminal state of the delegate grant (`revoked` vs leave `active` but unusable via eligibility) — item 4 forbids auto-void of **history**; does flipping grant state count as voiding history or as a normal revoke? | E12 implementation shape |
| **Q-C1-impl** | Decision 2 APPROVED Standard eligibility checks; code still authorizes Standard handoff without them. Confirm no further contract change before Backend implements. | E9 |
| **Still UNAPPROVED (batch header):** | P2-076-Q1, Q2, Q4, custody policy, QR bypass, delegate-without-QR | Do not implement; inventory only |

---

## 7. Top risks seen on code-read (501fe3e2)

1. **Classic RF-5 residual:** `getDelegation` / `revokeDelegation` still have **no** eligibility gate (`delegationService.ts:233-250`, `:354-372`).
2. **C1 not implemented:** Standard `authorizeRelease` sets `authorizationValid = mode === 'STANDARD'` (`dismissalService.ts:570`) — conflicts with Chandra item 2 APPROVED.
3. **Return-to-class / O2 pass-kill:** decisions 15–16 approved; dedicated invalidation of outstanding reservation/presentation/grant-use not located as a completed API on this tip (Backend P2-123\* / P2-116b).
4. **NF-14 still OPEN:** `person_ref` not bound to pickup-person identity at handoff (`dismissalService.ts:500-501`, `verificationService.ts`).
5. **Idempotency vs later ineligibility (Q-RF5-B):** claim routes are not idempotent-cached the same way; reserve/commit **are** — needs an explicit rule.
6. **Positive controls already present (do not regress):** creator eligibility on claim outcome, QR validate, reserve party resolution, Enhanced handoff D3; presentation rotation; claimToken/acceptToken stripped from new idempotency bodies; per-date release guard; OBS-12/13 on commit path.

---

## 8. Evidence and next steps

| Artifact | Path |
|----------|------|
| This inventory | `docs/security/RF-5-inventory.md` |
| Handoff | `evidence/handoffs/TASK-P2-125s-prep-rf5-inventory.md` |
| Chandra decisions (reported) | `/workspace/rideguard-coord/CHANDRA_DECISIONS_2026-11-07.md` |
| Prior RF-5 notes | `evidence/handoffs/TASK-P2-084s-findings-summary.md`, `TASK-P2-091s-security-assessment.md`, `TASK-P2-106s-security-final-recheck.md` |

**Next:** Backend P2-123\* implements enforcement against §5. Later **P2-125s** independently rechecks NF-14, RF-5, Q5, Q3/O2, session uniqueness/return-to-class. NF-14 closes only on Security PASS. DevOps P2-127 token-cleanup dry-run reviewed for scope when it lands (item 13).

**Readiness:** **specified** (inventory). Not a recheck PASS/FAIL. Local synthetic only.
