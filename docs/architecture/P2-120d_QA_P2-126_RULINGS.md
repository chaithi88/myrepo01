# P2-120d — Architect rulings for QA P2-126 questions

**Owner:** Architect (RG). **Branch:** `task/P2-120d-qa-rulings` from main merge `880c6f1d` (docs/contracts on top of tested product `a2227ecb`).
**Recorded:** 2026-11-07 ~5:03 PM CT (America/Chicago). Local only; no push.
**Scope:** Rulings / docs only. No Backend, QA, Security, RCC, or Coordinator file edits. No new routes. Invitation-revoke HTTP is a Coordinator board proposal — **not designed here**.
**Oracle inputs:** QA evidence `/workspace/rideguard-wt-qa-p2126/evidence/test-runs/2026-11-07-P2-126/` (`QUESTIONS.md`, `SUMMARY.md`, `DEPENDENCIES.md`, `RF5-CROSSPRODUCT-GAPS.json`); OpenAPI on this tip; specs under `/workspace/RideGuard_AI_Agent_Build_Package/specs/`; `docs/security/RF-5-inventory.md` @ `ac6fc9a5`; Backend read-only at `a2227ecb`.

Still UNAPPROVED / fail-closed only: P2-076-Q1, Q2, Q4, custody, QR bypass, delegate-without-QR, **Q-RF5-A/B**, **PF-2 guardian-on-foot**. Do not invent policy.

---

## Ruling 1 — O2-expired: lazy expiry write on a refused old reserve

### Verdict

**Permitted time-based bookkeeping** (consistent with established lazy-expire-on-read). **Not** a forbidden business write of the refused reserve outcome. **No Backend fix required** for P2-126 O2-expired.

The 409 `VISIT_MISMATCH` on the old delegate reserve after item-16 takeover is correct and is the business refusal. The concurrent `active → expired` / `version 1 → 2` flip is the existing clock-driven grant transition when `window_end` is already past, run by `lazyExpireDelegation` while loading the grant. Item 16 is satisfied: the grant row and its prior state are kept (not deleted or rewritten) and the delegate permission is not revived (`grantRevived: false`). **P2-120f correction:** "history preserved" here means the row is kept, **not** that the expiry flip is audited; no `audit_event` is written for it as built.

### Facts (QA + code)

- QA O2-expired: takeover 200; old reserve 409 `VISIT_MISMATCH`; refused request also flips old delegation `active→expired` and bumps version; no permission revival (`SUMMARY.md`, `QUESTIONS.md` §1).
- Backend `a2227ecb` `delegationService.ts` `lazyExpireDelegation` (~L112–170): if `state === 'active'` and server clock is past `window_end`, conditional UPDATE to `expired` and `version + 1`. **Correction (P2-120f, 2026-11-12):** `system-lazy-expire` is only the `actorId` passed to the state-machine decision (`transitionAuthorization`); as built **no `audit_event` is written** for the expiry, and there is no `expired_at` / `updated_at` column. The state change and version bump are recorded **on the delegation row only** (Security P2-125s FINAL: "no audit row is written for the expiry"; P2-125s2 A1/A4). Proposed future coverage: `delegation.expired` / `guardian_invitation.expired` in `docs/architecture/P2-120f_AUTHZ_REVISION_AND_AUDIT_COVERAGE.md` (not built). Comment: “Lazy-expire: if grant is still `active` but backend clock is past window_end, transition to `expired`.”

### Paths that call `lazyExpireDelegation` at `a2227ecb` (not reserve-only)

| Path | Call site |
|------|-----------|
| `GET /delegations` list | `delegationService.listDelegations` → L238 |
| `GET /delegations/{id}` | `getDelegation` → L262 |
| `POST /delegations/{id}/revoke` | `revokeDelegation` → L388 (before decide) |
| Delegation-scoped reserve | `authorizationProtocolService.loadDelegation` → L100, used by `reserveRelease` ~L694 |
| Delegation-scoped commit | `commitConsumption` in-tx → L860 |
| Party-neutral reserve/commit (delegate party) | `loadDelegation` via ~L1151 / ~L1301 |
| `POST /qr-presentations/validate` | L536 (skipped on read-only replay; replay **synthesizes** expired from `window_end` without write — L534–535) |
| Claim resolve / mint / renew path | `claimPresentationService` → L339 |

So the flip is the shared load helper, not a special side effect invented for the refused O2 reserve.

### Contract / spec citations

- **RF-5 inventory** (`docs/security/RF-5-inventory.md` @ `ac6fc9a5`): P1 replay paths explicitly include **“lazy-expire on read”** (inventory ~L106); invalidating transitions include **“lazy expire past `window_end`”** (~L108). RF-5: keep passes unusable; **no auto-void of history**.
- **OpenAPI — invitation lazy sweep contrast (P2-120c):** approve path moves school-wide `expireOpenInvitations` **inside the write transaction** so `INVITATION_NOT_ACCEPTED` writes nothing (`openapi.yaml` ~L2595–2601). Deny / accept keep **pre-check** sweep that is **not** rolled back on 409 (~L2653–2677, ~L2726–2751). That distinction is about **unrelated** invitation rows on a **business** refusal, not about forbidding clock truth on the grant being loaded.
- **OpenAPI — O2 item 16:** `POST /visits/{visitId}/guardian-takeover` (~L2157–2196): no revival of the delegate’s old permission; grant history kept; fresh guardian authorization required. Response `grantRevived` always false (~L7464).
- **OpenAPI — Q3:** different party only via takeover, never silent QR overwrite (~L1665–1674, ~L1867).
- **specs/03** L11: authorization states include `active`, `revoked`, `expired`, `consumed`.
- **specs/05** L14–18, L26: presentations/grants expire; expired/revoked/consumed block release; reservation may expire safely; never automatically reissue a consumed authorization.
- **DECISIONS.md** ADR-013 row 16 / Q-RF5-E (~L167, ~L177): superseding party; keep grant row and history; never revive delegate permission.

### Consistency with “nothing written on refusal”

- The **business** outcome of the refused reserve is `VISIT_MISMATCH` because the recorded party is no longer that delegate (post-takeover). That refusal writes no reservation.
- The expiry UPDATE is **time-based state machine maintenance** on a grant already past `window_end`, identical to what `GET` / list / revoke / QR / claim would do on the same row. It does not revive permission and does not consume or mint authorization.
- Therefore it is **not** in the same class as the P2-120c approve fix (which stopped mutating **other** invitations on `INVITATION_NOT_ACCEPTED`).

### Expired-but-not-yet-swept must never be usable

**Ruled required (already as-built at `a2227ecb`; do not regress):**

- `rf5Eligibility.recordedPickupEligible`: for an `active` grant, requires `window_start ≤ now < window_end` even before any sweep write.
- O2 eligibility (`guardianArrivalService`): treats `active` + `window_end < now` as dead for takeover gating.
- QR validate read-only replay: synthesizes `expired` from `window_end` without writing.
- Claim `computeOutcome`: window / grant-state checks after lazy-expire.

An overdue row that still says `active` must fail closed at every use point **whether or not** the lazy UPDATE has landed.

### Backend fix scope

**None for O2-expired.** Keep the QA cell green on the `VISIT_MISMATCH` oracle; do not weaken to require zero lazy-expire rows. Optional (non-blocking) documentation-only follow-up: note in contract prose that delegation lazy-expire-on-read may bump version on any load of an overdue `active` grant, including on paths that later return 4xx — out of P2-120d scope if it would touch validators tonight.

If a future Chandra decision forbids **any** write on HTTP 4xx (including clock maintenance), that would be a **new** product decision (OPEN) — not current contract.

---

## Ruling 2 — Fresh delegate / new grant after return-to-class

### Verdict

**Supported only via existing flows below.** There is **no** contract path that clears an existing `visit_party` and binds a **different** new delegate in one step after return-to-class. That gap is **OPEN** (product decision), not a missing route for Architect to invent tonight.

### What return-to-class does (contract + as-built)

- **Route:** `POST /dismissals/{dismissalId}/return-to-class` (`openapi.yaml` ~L1044–1085).
- **Preconditions:** dismissal `release_authorized`; not `handed_over` (else 409 `HANDOFF_ALREADY_CONFIRMED`).
- **Effects:** invalidate outstanding release permission / reservations (`invalidated_at`); require **fresh authorization checks**; do not auto-void grant history; never erase physical handoff (Q-RF5-D; RF-5 **E11**).
- **As-built `a2227ecb` `dismissalService.returnToClass`:** clears/invalidates reservations; bumps `visit_party.recorded_at`; records invalidated verification ids in audit; **does not delete or replace** the `visit_party` row.

### Supported sequences (existing routes only)

**A. Same recorded party continues (guardian or same active delegate grant)** — QA’s “fresh guardian flow passes” fits here when party is already guardian.

1. `POST /dismissals/{id}/return-to-class` → 200 (release invalidated).
2. Enhanced: `POST /visits/{visitId}/students/{studentId}/reserve-release` **or** `POST /delegations/{delegationId}/reserve-release` (same party/grant as current `visit_party`) → then matching commit.
3. Optional Enhanced: `POST /visits/{visitId}/driver-verifications` with server-resolved `driverPersonId` (NF-14 / P2-123b).
4. `POST /dismissals/{id}/handoff` then `POST /dismissals/{id}/confirm-physical-handoff`.

**Errors along the way (non-exhaustive):** `RESERVATION_EXPIRED` if reusing an invalidated reservation; `DRIVER_VERIFICATION_REQUIRED` / `AUTHORIZATION_INVALID` if verification/eligibility stale; `VISIT_MISMATCH` if party/grant no longer matches; `HANDOFF_ALREADY_CONFIRMED` if physical already done; `STUDENT_UNAVAILABLE` for absent / dismissed_other_method (item 15).

**B. Switch stuck delegate → guardian (O2), then guardian fresh path**

1. When delegate pass + outstanding release can no longer complete: `POST /visits/{visitId}/guardian-takeover` (~L2157–2196) → superseding guardian party; `grantRevived: false`.
2. Then sequence **A** on the guardian party (reserve/commit/handoff/confirm).

**C. Same student, brand-new delegate grant while an old party row still names someone else**

- `POST /qr-presentations/validate` for a **different** party → 409 `VISIT_PARTY_CONFLICT` (Q3; ~L1652–1674, ~L1862–1867). **No silent overwrite.** Takeover only via item 16 (guardian), not “swap to another delegate.”
- Creating a new delegation (`POST /delegations`) does not by itself replace `visit_party`.

### OPEN (product decision — do not invent a route)

**Decision needed (Chandra / Coordinator):** after return-to-class, how may staff bind a **new different delegate** (new grant) when `visit_party` still names the prior party?

Options are **not** chosen here. Until decided, QA should treat “fresh different-delegate after RTC” as **blocked / OPEN**, not as a Backend defect against current contract.

Invitation-revoke HTTP remains a **Coordinator board proposal** — out of scope; not designed in this ruling.

---

## Ruling 3 — 177 RF-5 terminal-state cross-product cells

### Source

`RF5-CROSSPRODUCT-GAPS.json` — **exactly 177** not-run cells. Pattern: `RF5-crossproduct-{state}-{route}-{fresh|replay}`.

| Dimension | Values (counts) |
|-----------|-----------------|
| States | `revoked` 23, `expired` 23, `consumed` 23, `rotated` 27, `claim-expired` 27, `wrong-school` 27, `disassociated` 27 |
| Routes | get 14, revoke 14, claim-* 43, qr 8, reserve-* 28, commit-* 28, verification 14, handoff 14, physical 14 |
| Modes | fresh 79, replay 98 |

Inventory mapping: pass types **P1–P8**, enforcement **E1–E18** in `docs/security/RF-5-inventory.md` @ `ac6fc9a5`. QA’s executed RF5 group (77) already covers **restriction + expired-link × 14 consumers × fresh/replay**; this ledger is the extra Cartesian expansion (`DEPENDENCIES.md`).

### Class counts (sum = 177)

| Class | Count | Meaning |
|-------|------:|---------|
| **required for acceptance** | **21** | Fresh use-point cells for grant terminals (`revoked`/`expired`/`consumed`) at reserve (delegation + neutral), commit (both), verification, handoff, physical — keep P1 unusable; not inferred from the 77 restriction/expired-link matrix alone |
| **redundant with a covered E-line** | **106** | Already proven by named E-line / suite (below) |
| **not applicable** | **50** | Cell does not bind that artifact to that consumer, or has no RF-5 usable-pass replay semantics |
| **not-applicable-pending-decision** | **0** *(inside this 177)* | See mapping note |

**Total: 21 + 106 + 50 + 0 = 177.**

### Required (21) — list

`revoked|expired|consumed` × `{reserve-delegation,reserve-neutral,commit-delegation,commit-neutral,verification,handoff,physical}` × `fresh`.

Themes: **E5–E9, E16** (and Enhanced confirm under **E8** for `physical`). Backend P2-123c implements related guards; QA should still execute these 21 for the expansion ledger rather than infer from restriction/expired-link alone (`DEPENDENCIES.md` instruction).

### Redundant (106) — grouping

| Group | Approx. | Covered by |
|-------|--------:|------------|
| get/revoke × terminal × fresh | 14 | **E1/E2** lifecycle / by-id of terminal grant is not pickup “use” (inventory P1 use table); creator-ineligibility by-id is Q-RF5-A (separate) |
| Use-point × terminal × **replay** | many | **E10** — P2-123c cached-success fail-closed (`assertCachedReleaseUsable`); QA RF5 replay on 14 consumers |
| qr × grant terminal × fresh | few | **E4** — P2-123c QR revocation/expiry/rotation (+ P2-111 / P2-112c) |
| claim-* × grant terminal × fresh | few | **E3** — P2-123c claim resolve/approve/mint/renew |
| rotated / claim-expired × qr/claim-* | | **E3/E4** presentation/claim lifecycle |
| wrong-school × all | 27 | **E17** — P2-123c E17 + P2-111 / P2-112c |
| disassociated × visit-bound consumers | | **VISIT_DISASSOCIATED** as built (P2-059a/c); E4/E5–E8 |

### Not applicable (50) — grouping

| Group | Reason |
|-------|--------|
| get/revoke × **replay** | No RF-5 E10 “usable pass” replay on GET; revoke idempotency is ordinary key replay, not pass revival |
| rotated / claim-expired × reserve/commit/handoff/physical/verification | Those consumers use grant/party/reservation (P1/P4/P5), not the claim/presentation artifact directly |
| disassociated × claim-* | Claim routes are not visit-bound |

### Pending Chandra flows (outside the 177)

These appear in QA `DEPENDENCIES.md` / not-run lists, **not** as rows in `RF5-CROSSPRODUCT-GAPS.json`:

| Flow | Class for QA planning | Notes |
|------|----------------------|-------|
| absent / dismissed_other car-pickup | **not-applicable-pending-decision** | Item 15 dispositions; races not-run |
| invitation-revoke HTTP | **not-applicable-pending-decision** | Coordinator **board proposal** — do not design here; DB-writer tests remain |
| PF-2 guardian-on-foot write path | **not-applicable-pending-decision** | No `authorized_driver` API; seed-only gate |
| Q-RF5-A / Q-RF5-B | **not-applicable-pending-decision** | Fail-closed working rule only; final policy OPEN |

Do **not** add those five into the 177 arithmetic; they are a separate applicability ledger.

### Contract / inventory cites for ruling 3

- Chandra RF-5 (inventory §1): keep affected passes unusable; no auto-void of history; reject at every use point.
- Inventory E1–E18 table (~L264–285); P1–P8 (~L65–78).
- OpenAPI RF-5 / Q-RF5-A/B fail-closed note on validate (~L1676–1691 area on tip); O2/RTC as above.
- Backend mapping handoff: `evidence/handoffs/TASK-P2-123c.md` E1–E18 → tests.

---

## OPEN summary (Chandra / Coordinator)

1. **Optional future policy:** whether **any** DB write (including lazy-expire clock maintenance) is forbidden on HTTP 4xx — not current contract; O2-expired does **not** require a fix under today’s rules.
2. **After return-to-class, binding a different new delegate** while prior `visit_party` remains — **OPEN**; no route invented.
3. **Q-RF5-A/B**, **PF-2 guardian-on-foot**, **absent/dismissed_other** race policy depth, **invitation-revoke HTTP** (board proposal) — pending; fail-closed / out of scope as noted.

## Could not verify

- Did not re-run Backend or QA suites; code paths cited from read-only `git show`/`git grep` on `a2227ecb`.
- Specs cited from `/workspace/RideGuard_AI_Agent_Build_Package/specs/` (not vendored as `specs/` inside this worktree tip).
- Exact QA matrix row diffs for O2-expired beyond SUMMARY/QUESTIONS (attempts-matrix not fully re-parsed).
- Security P2-125s NF-14 closure — QA question 4; out of Architect scope.

---

## Amendment — P2-120e (2026-11-12)

Ruling 3's **required** cell `RF5-crossproduct-consumed-verification-fresh` stands (**not** over-strict). QA P2-126b found the as-built mismatch (201 after return-to-class on a consumed grant; no release bypass). Verdict and Backend scope: `docs/architecture/P2-120e_CONSUMED_VERIFICATION_RULING.md`. Class counts (21 / 106 / 50 / 0 = 177) are unchanged.

---

## Amendment — P2-120f (2026-11-12): lazy-expiry audit wording

Ruling 1 stands (permitted bookkeeping; no revival). Wording corrected above: **as built the lazy-expiry state change and version bump are recorded on the `delegation` row only; no `audit_event` is written** (delegation or invitation). Security P2-125s FINAL (`TASK-P2-125s-security-recheck.md` L27) agrees with ruling 1 and flags exactly this; P2-125s2 §3 (AU-1 Low, AU-2 Medium) conditions its acceptance on auditing. Proposed (not built) coverage: `docs/architecture/P2-120f_AUTHZ_REVISION_AND_AUDIT_COVERAGE.md` §B.
