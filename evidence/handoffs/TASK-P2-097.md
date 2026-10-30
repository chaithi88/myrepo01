# TASK-P2-097 — Architect completion wave (Oct 25)

Authorization: Chandra, Oct 25 2026 2:15 PM CT, as reported by Coordinator.
Rules: local only, no remotes, no push, synthetic data; contracts/docs/handoffs only, no product code.
Branch: `task/P2-097-architect-completion` from main `1a6d0f5` (expected 1a6d0f5 — matched; no intervening commits).

## Part 1 — Delegate-pass timezone contract (for Backend P2-094, Parent P2-095)

### What I read
- `task/P2-095-parent-school-tz` and `task/P2-094-delegate-pass-tz`: both at `1fe6030` (an ancestor of main), with **no commits beyond main** and clean worktrees. Parent had no work to read yet, so the contract is derived from main.
- `database/schema.sql:19`: `school.timezone TEXT NOT NULL -- IANA` (already exists).
- `services/cloud-api/src/db/seed.ts:73,77`: both synthetic schools use `America/Chicago`.
- `openapi.yaml`: `resolveClaim`, `approveClaimAccess`, `mintClaimPresentation` and `renewClaimPresentation` all return `DelegatePassSnapshot` (additionalProperties false; no timezone before this change).
- Existing convention: the field is named `timezone` (IANA) on ParentTodayResponse, the pickup-plan list/detail responses and PickupPlanChangeRequestListResponse. `apps/delegate-web/src/lib/dateDisplay.ts` (P2-069, a copy of the parent-web file) already reads a field called `timezone` and falls back to the device zone with a zone abbreviation.
- `claimPresentationService.ts:98-112`: `formatWindowLabel` hard-codes `America/Chicago` and a "CT" suffix.

### Contract (additive)
| Item | Decision |
|---|---|
| Source | Existing `school.timezone` column of the grant's school (`delegation.school_id`). **No migration.** |
| Field | `DelegatePassSnapshot.timezone`. I used the existing name rather than `schoolTimeZone` because the same field is already called `timezone` on four responses and the shared `dateDisplay` helper expects that name. |
| Routes | All four claim routes (resolve, approve-access, mint, renew). No other delegate-facing response returns times. |
| Required / nullable | Optional in the schema, so older servers stay conformant. Nullable. Backend SHOULD always send it for snapshots built from a grant. It is `null` only when the school cannot be determined (for example, outcome `invalid` or an unknown school). Empty string is rejected (`minLength: 1`). |
| Fallback | **Amended (see below).** If the field is absent, `null` or not a valid IANA zone, the client shows an explicit "time zone unavailable" state and does **not** substitute device time. |
| Authority | Display only. Instants stay UTC. The server stays the sole authority on presentation validity and expiry (validated server-side against `expiresAt`). The device clock and this field never extend or shorten a pass. |

### Files
- `packages/contracts/openapi/openapi.yaml`: the `DelegatePassSnapshot.timezone` property, plus a note on `resolveClaim`.
- `packages/contracts/fixtures/responses/delegate-pass-snapshot.*.json` (4 files): with-timezone, school-unknown/null, legacy without the field (accepted), and empty string (rejected).
- `packages/contracts/scripts/validate-schemas.mjs`: P2-097 block with 3 tests.
- `docs/architecture/ARCHITECTURE_STATUS.md`: note appended.
- Validator (`npm test` in packages/contracts, normal node_modules): **passed=172 failed=0** (169 before).

### Notes for Backend P2-094 (not edited by me)
- Select `school.timezone` along with `school.name` in `buildSnapshot` and emit it as `timezone`. Emit `null` in `emptyInvalidSnapshot`.
- `formatWindowLabel` should format in the school's timezone instead of the hard-coded `America/Chicago` / "CT". The output is the same for both seeded schools.

### Flags for Chandra
1. **Pre-existing contract drift (not caused by this change):** `emptyInvalidSnapshot` (`claimPresentationService.ts:238-255`) emits `""` for `schoolDate`, `windowStart` and `windowEnd`. These fields are declared `format: date` / `date-time` and required, so the current invalid-token response does not validate against the OpenAPI. Options are to make those fields nullable in the contract or have Backend emit placeholders. This is a contract and product decision, so I have not resolved it.
2. **Field name:** I chose `timezone` over the brief's example `schoolTimeZone` for consistency with the existing responses. If you prefer `schoolTimeZone`, it is a rename before Backend and Parent implement.
3. **Should the field become required later?** I recommend making it required once P2-094 ships. That would be a follow-up contract change.

Remotes: none configured; nothing pushed.

### Part 1 amendment (Coordinator decisions relayed Oct 25 2026 ~2:22 PM CT)
- **Null dates on the invalid-token snapshot only.** `schoolDate`, `windowStart` and `windowEnd` are now `nullable` but still required. The schema-level `allOf` `if outcome ≠ invalid then type: string` rule makes null legal **only** for outcome `invalid`, the same if/then style already used by GuardianArrival and the dismissal schemas. Backend sends `null` there, never `""` and never placeholder values. Valid snapshots keep non-null, well-formed values. Empty strings already fail `format: date` / `date-time`. This resolves Part 1 flag 1.
- **New fixtures:** `delegate-pass-snapshot.invalid-token.null-dates.response.json` (passes); `…invalid-token.empty-string-dates.invalid.json`, `…eligible.null-dates.invalid.json` and `…eligible.empty-string-dates.invalid.json` (all fail). A new test checks that all 8 non-invalid outcomes reject a null `windowStart`.
- **Name:** stays `timezone`. Making it required is a separate later step. This resolves flags 2 and 3.
- **Fallback reversed:** missing, null or invalid `timezone` means the client shows an explicit "time zone unavailable" state and does not use device time. The field is still display only, and the server's `expiresAt` is still the authority.
- **Impact (not edited by me):** `emptyInvalidSnapshot` in `claimPresentationService.ts` (Backend P2-094) must send `null` instead of `""` for the three fields. The P2-069 helper on main (`apps/delegate-web/src/lib/dateDisplay.ts:1-17` and its parent-web copy) still falls back to the device zone. Under this decision, that fallback is wrong for the delegate pass, so Parent P2-095 needs to change it.
- Validator: **passed=173 failed=0**.

## Part 2 — Teacher P2-093 conformance review (Architect, read-only on Teacher code)
- **Reviewed:** Teacher branch `task/P2-093-teacher-enhanced-guardian-pickup` at tip `ab7828b` (base `1fe6030`, impl `10a052b`). The worktree was clean, and I read it only; no Teacher file was edited. I read the Backend code on main without editing it.
- **My branch:** `task/P2-097b-architect-teacher-review` from main `25dd4a0`, as briefed.
  - Main has since moved to `ab75ae7`. I checked the commits in between: they are P2-092 and P2-100 evidence, `infra/DEMO_REFRESH_RUNBOOK.md` and `docs/delivery`. None touches contracts or code.
- **Approvals:** P2-087 D1-D9 were approved by Chandra on Oct 16 2026 at 9:37 AM CT, as reported by Coordinator (proposal :3). Chandra's Oct 25 mandate is that arrival, authorization, commit and handoff stay distinct, as reported by Coordinator.
- **Line numbers:** OpenAPI lines marked "base" refer to `25dd4a0`. Teacher lines refer to `ab7828b`.

### Verdict: **PASS** for the P2-093 diff
- **Blocking:** none in the P2-093 diff.
- **Required Teacher follow-up:** (e). This is the older ready-card on `/pickup`, which predates P2-093, so it is not in the P2-093 diff. Coordinator should decide whether (e) gates RG-016 Enhanced guardian acceptance. My recommendation is that it does gate it.
- **Non-blocking:** N1–N4 below. Gaps (a) and (b) also carry OPEN items for Chandra.

### Contract conformance (client vs main `openapi.yaml`)
| Area | Teacher | Contract | Result |
|---|---|---|---|
| Paths | `api.ts:391` `/v1/visits/{v}/students/{s}/reserve-release`; `:406` `/v1/release-reservations/{r}/commit-consumption`; `:223` handoff; `:237` confirm-physical | spec paths have no `/v1`; `/v1` is the runtime prefix (convention) | conform |
| Headers | `api.ts:88` `authorization: Bearer`, `:89` `x-school-id`, `:96` `idempotency-key` (per-step key, `GuardianPickupPanel.tsx:126`) | `SchoolIdHeader`, `IdempotencyKey` required (base :3884-3893) | conform |
| Reserve body | `GuardianPickupPanel.tsx:152` `{sessionId, edgeEpoch}` | `ReserveVisitReleaseRequest` closed; required `sessionId`, `edgeEpoch`; `authorizationRevision` optional and ignored for a guardian | conform (edgeEpoch source: gap b) |
| Commit body | `api.ts:397-409` `{}` | `CommitReservationRequest` empty, closed | conform |
| Authorize / physical bodies | `GuardianPickupPanel.tsx:176-181` `{expectedVersion, visitId}`; `:193-198` `{expectedVersion, releaseCommitId}` | `AuthorizeHandoffRequest` (`verificationId` and `delegationId` optional), `ConfirmPhysicalHandoffRequest` | conform. With no `verificationId`, the server accepts any verification on the visit (`dismissalService.ts:506-511`). |
| Response identity (D7) | `types.ts:169-193` mirrors schemas; kept: `guardianPickup.ts:75-97` (ids + `partyType`), shown: `:100-102` (`partyType` only) | `partyType` only; no guardian id | conform |
| `replay:true` | `guardianPickup.ts:252-271` treats a replay as the same success, with no double-advance; note shown at `GuardianPickupPanel.tsx:158,169` | reserve/commit `replay` (base :2622, :2716) | conform |
| Error codes | `guardianPickup.ts:199-233`: VISIT_MISMATCH :207, ALREADY_CONSUMED :209, PICKUP_RESTRICTED :210, AUTHORIZATION_INVALID :211, DELEGATION_MISMATCH :214, NOT_ASSOCIATED :225; any 404 → generic "Not found or unavailable for this school." :205 | reserve/commit/handoff code lists | conform |
| 404 for another school | live run: reserve 404 `NOT_FOUND`, authorize 404 `DISMISSAL_NOT_FOUND` (Teacher handoff) | authorize 404 said `NOT_FOUND` (base :1000), but the server emits `DISMISSAL_NOT_FOUND` (`dismissalService.ts:214`) / `VISIT_NOT_FOUND` (`visitService.ts:807`) | **contract drift (ours), fixed** below. Teacher was unaffected because it handles any 404 generically. |

The client has no mismatch against the contract. The only drift is contract vs server on the authorize 404 code, now documented as built.

### P2-087 D1–D9, item by item (`docs/architecture/ENHANCED_GUARDIAN_RESERVE_COMMIT_PROPOSAL.md`)
| D | Decision (line) | Teacher evidence | Result |
|---|---|---|---|
| D1 | guardian-only Enhanced path (a) (:94) | Enhanced + `pickup_staff` only (`guardianPickup.ts:59-68`). Reserve needs a recorded guardian party (`:149`), and arrival itself is never treated as authority. | conform |
| D2 | R-A party-neutral routes (:95) | `api.ts:380-409` | conform. The panel drives only guardian parties (`guardianPickup.ts:149`); delegates stay on the existing delegate flow. This is acceptable. |
| D3 | recheck eligibility at handoff (:96) | Server-side. The 403 `AUTHORIZATION_INVALID` copy is at `guardianPickup.ts:211-212`, and a refusal after commit is live-tested. | conform |
| D4 | delegation routes refuse a non-recorded party (:97) | Copy `DELEGATION_MISMATCH` at `guardianPickup.ts:214-215`; live-tested | conform |
| D5 | reuse 409 `VISIT_MISMATCH` (:98, table :70) | Generic copy at `guardianPickup.ts:207-208`, with no `PARTY_MISMATCH` handling | conform |
| D6 | schema S-A (:99) | Server only. Client types allow `delegationId: null` (`types.ts:172,187`). | n/a / conform |
| D7 | `partyType` only (:100) | `guardianPickup.ts:75-102`; `GuardianPickupPanel.tsx:244-250` | conform |
| D8 | audit only (:101) | No event consumption added | conform |
| D9 | no auto-void (:102) | No void/cancel call; an expired reservation re-enables reserve (`guardianPickup.ts:151`) | conform |

### Gap rulings
**(a)/(1) Driver verification and an active `authorized_driver` row at authorize (guardian path)**
- **Driver verification is by design.**
  - specs/03 :17 says Enhanced "additionally requires valid driver verification".
  - specs/05 :7 says "Only authorized Enhanced verifiers can record driver verification".
  - The OpenAPI authorize 403 guard list includes `DRIVER_VERIFICATION_REQUIRED` (base :987), and the text says "A driver verification alone … is not enough" (base :959-960), which implies verification is also required.
  - Server: `dismissalService.ts:499-522`. Owner: none.
  - **OPEN for Chandra:** whether a walk-up guardian with no vehicle needs a *driver* verification. specs/05 :16 leaves the ID check to school policy.
- **The `authorized_driver` row is an undocumented gate as built.**
  - `dismissalService.ts:513-517, 519` requires any active `authorized_driver` row for the student at the school. The row is not bound to the committed party, and only the seed writes it (`seed.ts:313-317`; no API).
  - The contract listed only committed consumption, the D3 recheck and `delegationId` as `AUTHORIZATION_INVALID` causes. Leaving the gate out was our omission, so I documented it in the contract as built (below).
  - **OPEN for Chandra:** keep the gate for a guardian party, or rely on D3 `guardianEligibility` alone. If Chandra drops it, the owner is a Backend fix.
  - Not ruled a Backend defect today, because no approved document excludes it.

**(b)/(2) No API exposes edgeEpoch; the client hardcodes 1**
- **This is a contract gap and the owner is us.**
  - The server compares the value with the school's `edge_controller_epoch`, defaulting to 1 (`authorizationProtocolService.ts:311-316, 959-960`). The seed sets 1 for Oak and Pine (`seed.ts:321-322`).
  - specs/05 :24 assumes the *edge* supplies the epoch. specs/18 :49 makes it server-managed.
  - A cloud-direct browser client therefore has no contracted source.
- **Done now:** I documented the source and the known gap (below).
- **Not done:** exposing the epoch (or retiring it for cloud-direct clients) is a future versioned contract change that needs an Architect proposal. It is not decided here.
- **Teacher:** `GuardianPickupPanel.tsx:38-39` (`= 1`) is acceptable for local synthetic only (N3). It is not a Backend defect.

**(c)/(3) Restricted party at reserve → `VISIT_MISMATCH`, not `PICKUP_RESTRICTED`**
- **By design.** Primary citation: proposal §6, row :64, "no/ineligible arriving party, party not linked, **restricted guardian** → 409 `VISIT_MISMATCH` (existing family-match code)". It was approved with D1-D9 (:3).
- It is also in the OpenAPI reserve check order (base :2612-2616), and the server implements it at `authorizationProtocolService.ts:186-193`.
- `PICKUP_RESTRICTED` is an arrival-only code: ADR-012 (`DECISIONS.md:134`) and the RG-016 proposal :69.
- **Coordinator's "D5 reuse" is partly refuted.**
  - D5 (:98; table :70) decides the *party-mismatch* code, i.e. a delegation that is not the recorded party.
  - The restricted case is settled by §6 :64, not by D5.
  - Both reuse `VISIT_MISMATCH`, so the outcome is the same, and the server comment (`authorizationProtocolService.ts:171-172`) labels it D5 too.
- **Owner:** none.

**(d)/(4) Authorize and physical responses carry no `replay` flag**
- **By design / as built.** On a replay the server returns the stored status and body verbatim (`register.ts:706` handoff, `:737` physical).
- The `replay` field is defined only on the P2-088c/delegation protocol schemas. The contract was silent here, and that gap is ours; I documented it (below).
- **Backend:** no change. **Teacher:** fine as is, because it applies the returned `DismissalDto` state either way.

**(e) Ready-card runs authorize then physical in one dialog**
- **Enhanced: it must be split into two separate user actions**, which may share one guided screen. The docs settle this:
  - specs/05 :24: "Staff separately confirms actual physical handoff … Both actions may share one guided screen; electronic authorization alone never means collected".
  - ADR-008 (`DECISIONS.md:80`, status *proposed*): "staff confirms physical handoff separately".
  - specs/08 :27 says the screen distinguishes "release commit pending, and physical handoff completed".
  - specs/18 :23 requires the response to distinguish electronic from physical.
- **Teacher code:**
  - `apps/teacher-web/src/app/pickup/page.tsx:131-207` (`commitHandoff`) calls `authorizeHandoff` at `:157`, then `confirmPhysicalHandoff` at `:184` after one confirm in `HandoffConfirmDialog` (`:535-541`).
  - It is reachable in Enhanced from the ready list (`:422`) and from `EnhancedVerifierPanel` `onRequestPhysicalHandoff` (`:355-368`).
  - The code predates P2-093 (same chain at `1fe6030`). The P2-093 panel itself is compliant: each step is its own click (`GuardianPickupPanel.tsx:212-216`, `data-auto-chain="false"`).
- **Owner: Teacher change** (follow-up task).
- **Standard: OPEN for Chandra.**
  - specs/08 :18 describes one "confirms the actual handoff … and commits the action".
  - specs/18 :23 requires only that the response distinguish the two, and C1 is open.
  - The documents do not require two user actions in Standard. Whether the Oct 25 mandate extends to Standard is Chandra's call.

### Non-blocking items (Teacher unless noted)
- **N1:** `guardianPickup.ts:220` says `CROSS_SCHOOL_DENIED` means "this visit belongs to another school". That code is the `X-School-Id` membership check; another school's resource is an opaque 404. Suggested copy: "Not a member of this school."
- **N2:** the physical step requires the in-memory commit (`guardianPickup.ts:159-164`). After a reload the panel cannot confirm physical handoff, so staff fall back to the ready-card, which is item (e). Recommend deriving it from `dismissal.releaseCommitId`/state.
- **N3:** the `edgeEpoch` hardcode (`GuardianPickupPanel.tsx:39`) is synthetic only, pending the gap (b) contract follow-up (owner: us).
- **N4 (us, done):** the authorize 404 code drift is documented as built.

### Contract change on this branch (documentation only; no schema, fixture or behaviour change)
- **`authorizeHandoff`:** new P2-097b block covering:
  - the driver-verification gate (OPEN item noted);
  - the `authorized_driver` gate as built (OPEN for Chandra);
  - 404 codes as built (`DISMISSAL_NOT_FOUND`, `VISIT_NOT_FOUND`);
  - replay verbatim with no `replay` flag.
- **`confirmPhysicalHandoff`:** replay as built, with a note that it is a separate staff action (specs/05 :24, ADR-008).
- **`reserveVisitRelease`:** the edgeEpoch source (server-managed, default 1, `STALE_EPOCH`) and the known gap. The future change is not decided.
- **Validator:** 5 new `P2-097b` tests, including guards that the 200 responses and `ReserveVisitReleaseRequest` stay unchanged and that reserve never lists `PICKUP_RESTRICTED`. Result: **passed=182 failed=0** (was 177).

RG-016 and SEC-004 stay open. Local only, no remotes, no push.

## Part 3 — RG-016 acceptance matrix
Written to `docs/architecture/RG016_ACCEPTANCE_MATRIX.md`, as of main `1a6d0f5`.

Criteria source: `docs/delivery/tasks.csv:17` (RG-016 acceptance), linked requirements PRD-006 and PRD-009 (`docs/source-package/specs/01_Product_Requirements.md:14,17`), and T41/T42 (`13_Test_Strategy_and_Acceptance.md:26`, mapped to PRD-009 by `docs/product/REQUIREMENTS_TRACEABILITY.md:18`). All quoted verbatim. Multi-sentence PRDs are split into rows without changing the text.

Counts: **Met 3** (RG-016 disposition-at-close, PRD-006.1 RCC workspaces, T42 held at close). **Not met 2** (PRD-009.1 bus/walker dismissal, T41). **Unverified 5** (PRD-006.2–.4, PRD-009.2–.3).

RG-016 and SEC-004 stay open; no closure is claimed.

## Part 4 — RG-016 PRD-009.2: remaining students on session-close 409

Shape frozen by Coordinator (already sent to Backend P2-094 and RCC), plus two tightenings at 2:28 PM CT. Contracts, fixtures and tests only.

### Contract
- `POST /sessions/{sessionId}/close` 409 now has explicit content: `oneOf` [`DispositionIncompleteError`, `ErrorBody` with `code ≠ DISPOSITION_INCOMPLETE`]. Every other 409 code keeps the plain `ErrorBody`. `ErrorBody` itself is unchanged.
- `DispositionIncompleteError` = `allOf` [`ErrorBody`, { `code: DISPOSITION_INCOMPLETE`, required `details` }]:
  - `details.remainingCount`: integer, at least 1.
  - `details.remainingStudents`: at least 1 item. Each item is `{ studentId: uuid, displayName: string (minLength 1), dismissalId: uuid, state }` with `additionalProperties: false`.
  - `state`: an enum of exactly the non-terminal `StudentDismissalState` values (`expected`, `staging_requested`, `staging_acknowledged`, `ready_for_pickup`, `release_authorized`). Terminal values are invalid.
- Rules in the description:
  - one entry per non-terminal dismissal;
  - the list is **never truncated**, and `remainingCount == remainingStudents.length`; any future cap is a new versioned contract change;
  - order is `displayName` ascending (case-insensitive), then `studentId`;
  - `school_admin` only, matching the close route, and school-scoped (403/404 unchanged, with no list);
  - names only (no guardian, contact, restriction or custody data);
  - `message` is generic (no names or ids);
  - `HELD_STAFF_REQUIRED` is unchanged and evaluated only after completeness passes.

### Fixtures and tests
- Valid: `close-session.disposition-incomplete.error.json` (3 synthetic students; one pair shares a displayName and is tie-broken by studentId; mixed-case ordering).
- Invalid:
  - `…count-mismatch` (schema-valid, fails the count rule);
  - `…missing-display-name`;
  - `…guardian-contact-leak` (an extra `guardianPhone` on an item);
  - `…empty-list`;
  - `…terminal-state` (`state: handed_over`).
- Validator: new block `P2-097p4` (3 tests). Count, order and generic-message are checked in code because JSON Schema can't express them. I also checked ad hoc that the 409 `oneOf` accepts a plain `STALE_VERSION` or `HELD_STAFF_REQUIRED` body and rejects `DISPOSITION_INCOMPLETE` without `details`.
- `npm test`: **passed=176 failed=0** (173 before); **177/0** after the `details` follow-up.

### Notes for Backend P2-094 (not edited by me)
- `sessionService.ts:415-447` throws on the **first** non-terminal row, with message `Dismissal <id> is <state> …`, and checks held staff in the same loop. To conform it must:
  - collect all non-terminal rows first and return the full sorted list;
  - use a generic message;
  - run the `HELD_STAFF_REQUIRED` check only after completeness passes;
  - read `displayName` from `student.display_name`.

### Follow-up: `details` closed (Architect technical call, Oct 25 2026 ~2:29 PM CT)
- `DispositionIncompleteError.details` now has `additionalProperties: false`, so its only keys are `remainingCount` and `remainingStudents`. Items were already closed. The **top-level body stays open**, like every `ErrorBody`.
- New invalid fixture: `close-session.disposition-incomplete.details-extra-key.invalid.json` (`details.guardianPhone`).
- New test: an extra key under `details` is rejected, while an extra top-level key is still accepted.
- This resolves the earlier flag.

### Matrix
- PRD-009.2 row updated: contract defined (P2-097 Part 4), Backend P2-094 pending. It stays **UNVERIFIED**.

## Part 5: school timezone on GET /me (Architect, Oct 25 2026 ~2:40 PM CT)
Branch `task/P2-097c-me-timezone` (separate worktree `/workspace/rideguard-wt-architect-p5`), base main `25dd4a0`. Local only, not pushed.

### Contract (additive)
- `MeResponse.memberships[].timezone`: `type: string`, `nullable: true`, `minLength: 1`, **optional** (not in `required`). Inline on the membership item, since `MeResponse` has no nested school object (location decided by Architect and already sent to Backend).
- Same name and meaning as `DelegatePassSnapshot.timezone` (P2-097 Part 1): IANA name from the existing `school.timezone` column (`database/schema.sql:19`, NOT NULL, IANA), so **no migration**. Display only; never an authorization input; instants stay UTC. `null` only when the school row can't be read. If absent, `null` or not a valid IANA zone, clients show an explicit "time zone unavailable" state with **no device fallback**. Empty string is rejected.
- The separate admin `Membership` component (assign shape) is unchanged.

### Fixtures and tests
- `fixtures/responses/me.with-timezone.response.json` (valid, `America/Chicago`), `me.legacy-no-timezone.response.json` (valid), `me.null-timezone.response.json` (valid), `me.empty-timezone.invalid.json` (rejected).
- Validator block `P2-097p5` (3 tests): shape/optionality/description wording and parity with `DelegatePassSnapshot.timezone`; admin `Membership` has no `timezone`; the 4 fixtures.
- `npm test`: **passed=180 failed=0** (177 before).

### Backend source (read-only pointer, not edited)
- cloud-api `GET /v1/me` handler: `services/cloud-api/src/routes/register.ts:122-136`. It builds the single membership from `resolveActor` (`services/cloud-api/src/auth/actor.ts:62`, which selects from `membership` only). Backend should select `school.timezone` for `actor.schoolId` (e.g. join `school` in the actor query or a separate lookup) and emit it as `memberships[0].timezone`.
- Consumers: RCC (P2-096) and Parent `cloudClient.ts:148`, so neither hard-codes Chicago.

## Part 6: Backend clarifications (P2-097d, Architect, Oct 25 2026 ~3:10 PM CT)
Branch `task/P2-097d-backend-clarifications` (worktree `/workspace/rideguard-wt-architect-p5`), base main `909bdee`. Local only, not pushed.

### (1) DelegatePassSnapshot: null dates also for `denied`
- `schoolDate`, `windowStart` and `windowEnd` may now be `null` when outcome is `invalid` **or `denied`** (no trustworthy grant); never `""`. The `allOf` guard is now `if outcome not in enum [invalid, denied] then the three are strings`.
- Why: cloud-api returns `denied` when a claim's grant is missing or belongs to another school (`services/cloud-api/src/services/claimPresentationService.ts:266-286`, built from `emptyInvalidSnapshot`). Returning the other school's values would leak data.
- Updated the descriptions of the three fields, the block, and `timezone` (`null` for `invalid` or `denied`, and the other school's timezone is never returned).
- Fixtures: `delegate-pass-snapshot.denied.null-dates.response.json` (valid) and `delegate-pass-snapshot.denied.empty-string-dates.invalid.json` (rejected). The existing `delegate-pass-snapshot.eligible.null-dates.invalid.json` is still rejected.
- The existing amendment test now checks that the 7 grant-backed outcomes reject null (`denied` is no longer one of them).

### (2) DispositionIncompleteError ordering pinned
- Sort by `displayName` lowercased with JS `String.prototype.toLowerCase` (no locale), compared by UTF-16 code units (plain `<` and `>`, with no `localeCompare`, Intl or collation). Ties go by `studentId` ascending using the same plain comparison. Example: `zoe` sorts before `Ébert`.
- `validate-schemas.mjs` P2-097p4 `rules()` used `localeCompare`. It now uses the plain code-unit comparison.
- Fixtures: `close-session.disposition-incomplete.code-unit-order.error.json` (valid order) and `…locale-order.invalid.json`. Both are schema-valid, and the second fails the pinned order (the locale order puts `Ébert` before `zoe`).
- Backend: if you sort in JS, use `a < b` on `toLowerCase()` keys, not `localeCompare`. SQL `ORDER BY` is collation-dependent, so sort in code or use an explicit binary/`C` collation.

### Rulings
- **(Q4)** Only the 5 non-terminal states (`expected`, `staging_requested`, `staging_acknowledged`, `ready_for_pickup`, `release_authorized`) can appear in `remainingStudents`. Backend must not filter or map states. A state that is neither terminal nor one of the 5 is an internal error: fail with **500** and **don't close** the session.
  - **Correction to the premise (Architect check, read-only):** at `909bdee` there is **no** DB CHECK on `student_dismissal.state`. In `database/schema.sql:376-393` and the SQLite schema it is plain `TEXT NOT NULL`, and no migration adds a CHECK. The 5-state guarantee therefore rests on the application state machine, not the database, which makes the 500 guard required rather than defensive. Adding a CHECK would need a new migration; that's for Coordinator and DevOps/Backend to decide, and it's out of Architect scope.
- **(Q3)** Decided by Coordinator (Oct 25 2026, as reported by Coordinator): **keep the in-place idempotency edit** to merged migration `0018_p2_088_release_reservation_party.sql`, because 0018 was never applied to a persistent DB (demo at 0017). Today `migrate.mjs` re-runs every file and requires idempotency; there's no ledger or checksum runner. If a migration ledger is introduced, migrations become forward-only from then on (no in-place edits of applied files). Recorded as a future ADR item in `docs/architecture/ARCHITECTURE_STATUS.md` ("Future ADR items"); not a decision. (Supersedes the earlier Architect recommendation of a new 0019.)
- **(Q5)** `GuardianDelegation.parentStatus` maps `active` to `completed` (`openapi.yaml` ~4592). That's a parent-facing wording and policy question: **OPEN for Chandra via Coordinator**, and the contract is unchanged. Adding a new enum value (e.g. `active`) would break clients that switch exhaustively on `parentStatus`, so any change needs a coordinated, versioned client update.

### Tests
- New validator block `P2-097d` (3 tests). `npm test`: **passed=188 failed=0** (185 on main before).

## Part 7: `MeResponse.authMode` deprecated and optional (P2-097e, Architect, Oct 25 2026 ~3:25 PM CT)
Branch `task/P2-097e-me-authmode` (worktree `/workspace/rideguard-wt-architect-p5`), base main `f720621`. Local only, not pushed.

- `authMode` was removed from `MeResponse.required`, which is now `[actorId, memberships]`. The property stays, as `type: string` with `deprecated: true`; `const: synthetic` was dropped.
- New description: "Deprecated, optional. Not returned by cloud-api. The server's local auth is AUTH_MODE signed-synthetic (an HS256 JWT, sub=app_user.id) with a legacy-user-id debug mode (syntheticToken.ts:23); the mode is not advertised in responses. Clients must not rely on this field."
- Why: cloud-api `GET /v1/me` (`services/cloud-api/src/routes/register.ts:123-140`) returns `actorId`, `displayName` and `memberships` and has no `authMode`, so the real body failed the old schema.
- Stale wording fixed: the `info.description` line and the `/me` operation description said "Bearer app_user.id". Both now say the Bearer is a signed-synthetic HS256 JWT with sub=app_user.id (see `bearerAuth`, which was already correct).
- Fixtures:
  - New `me.server-shape.no-auth-mode.response.json` (valid), modelled on the real server body: `actorId`, `displayName`, and `memberships[{schoolId, tenantId, roles, version, timezone}]`.
  - The existing `me.*` fixtures carrying `authMode: "synthetic"` stay valid, and `me.empty-timezone.invalid.json` is still rejected.
- Not changed: the server also sends `memberships[].classroomAssignments`, which isn't declared on the `MeResponse` membership item. The item is open, so it validates. Declaring it would be a separate additive change.
- Validator block `P2-097p7` (2 tests). `npm test`: **passed=190 failed=0** (188 on main before).

## Part 8: lockBatch 409 `VISIT_DISASSOCIATED`, plus PF-3 findings (P2-097f, Architect, Oct 25 2026 ~3:45 PM CT)
Branch `task/P2-097f-lockbatch-409` (worktree `/workspace/rideguard-wt-architect-p5`), base main `0be3c8d`. Local only, not pushed.

### CD-1 (QA P2-091 dry run): lockBatch now documents `VISIT_DISASSOCIATED`
- Server, as built by Backend P2-099 `525aa9b` (merged `c1ff2c8`):
  - `services/cloud-api/src/services/batchService.ts:251` calls `assertBatchHasNoDisassociatedVisit` (defined at `:91-104`), and `:276` repeats the call as the first statement inside the write transaction.
  - The check refuses when any `batch_visit` visit has a `visit_disassociation` row at the actor's school (`:78-89`). It returns 409 `VISIT_DISASSOCIATED` with the message "Visit <id> has a recorded disassociation; it cannot be batched or released".
  - Order: 400 `ORDER_NOT_CONFIRMED` → scoped batch 404/403 → disassociation → session, version and transition. So it wins over a stale version or an already-locked batch.
  - A refusal writes nothing.
  - Tests: `services/cloud-api/test/lock-batch-disassociated-p2-099.test.ts`.
- Contract:
  - `lockBatch` gains a description with that order, the no-write rule and the in-transaction re-check.
  - `VISIT_DISASSOCIATED` is listed first in the 409 description, next to `VERSION_CONFLICT`, `STALE_VERSION` and `INVALID_TRANSITION`.
  - The 409 has an ErrorBody `example`, and there's a new fixture `lock-batch.visit-disassociated.error.json` (synthetic).
- This supersedes the earlier "lock stays without the check" Coordinator ruling (`RG016_SESSION_CLOSE_AND_RESOLUTIONS.md:139/:150/:409`, now updated). The old validator guards that forbade the code on lock (P2-048a and P2-059a blocks) now require it, and lock was added to the P2-041d placement table.
- New validator block `P2-097f` (1 test). `npm test`: **passed=191 failed=0** (190 on main before).

### PF-3 (findings only; contract NOT changed, so Coordinator can align with Backend)
Route `POST /batches/{batchId}/stage` (`stageBatch`): `register.ts:507-536` → `batchService.ts:289-385`. There's no body validation for `studentIds`. Probed read-only with in-memory sql.js against a throwaway app, on a locked batch as rcc_operator:

| body `studentIds` | today | writes? | declared in contract? |
|---|---|---|---|
| missing | **500 `INTERNAL`** (TypeError in `for (const studentId of body.studentIds)`, `batchService.ts:335`) | no (the batch UPDATE rolls back) | **No.** stageBatch declares only 200/400 (malformed JSON)/409/413. |
| `null` | **500 `INTERNAL`** | no | **No** |
| `[]` | **200**: batch `locked → staging` (version +1), `dismissals: []` | **yes** (batch staged with nobody requested) | 200 is declared, but `StageBatchRequest.studentIds` has no `minItems`, so the contract allows it |
| non-array string (e.g. `"ab"`) | **403 `CROSS_SCHOOL_DENIED`** ("Student a has no dismissal…"; it iterates characters) | no | 403 isn't declared on stage either, and the code is misleading |

- What a declared fix would look like: the contract convention is in `components/responses/MalformedJsonBody` ("`VALIDATION` has two statuses"). **400 `VALIDATION` means the body can't be parsed; 422 `VALIDATION` means a field in a parsed body is invalid.** A missing, null, non-array, empty or non-uuid `studentIds` is field-level, so the convention points to **422 `VALIDATION`**, checked before any lookup or write, with nothing written. If Backend prefers 400, that departs from the convention and needs a ruling. Alternatively a specific code (for example `STUDENTS_REQUIRED`, following the existing `*_REQUIRED` family) could be used.
- The contract change that would follow: `StageBatchRequest.studentIds` gets `minItems: 1` (and possibly `uniqueItems`), plus a declared 422 `VALIDATION` and the existing 401/403/404 on stage.
- **OPEN (Coordinator with Backend):** whether an empty list is a client error at all (the specs don't say). If it is, use 400 or 422. Not decided here.

## Part 9: stageBatch `studentIds` validation contract (P2-097g, Architect, Oct 25 2026 ~3:55 PM CT)
Backend agreed to the PF-3 contract (as reported by Coordinator). Branch `task/P2-097g-stage-validation` was cut from main `8b22595`, which already includes P2-097f (`91affd4`).

- `StageBatchRequest.studentIds`: required, `minItems: 1`, `uniqueItems: true`, items `string`/`uuid`.
- stageBatch responses now declare:
  - 401 `UNAUTHENTICATED`.
  - 403 `CROSS_SCHOOL_DENIED` / `ROLE_DENIED`, plus a per-student `CROSS_SCHOOL_DENIED` inside the transaction.
  - 404 `BATCH_NOT_FOUND` / `SESSION_NOT_FOUND`.
  - 422 `VALIDATION`, inline with ErrorBody and an example, following the per-route 422 convention. The repo has no shared 422 component.
  - The 400 description now also lists `SCHOOL_SCOPE_REQUIRED` and `IDEMPOTENCY_KEY_MISSING`.
- Server codes checked read-only:
  - `auth/actor.ts`: 401 `UNAUTHENTICATED` at :32, :36 and :52; 400 `SCHOOL_SCOPE_REQUIRED` at :44; 403 `CROSS_SCHOOL_DENIED` at :66-71; 403 `ROLE_DENIED` in `requireRole` at :152-159; 400 `IDEMPOTENCY_KEY_MISSING` at :115.
  - `batchService.ts:154`: 404 `BATCH_NOT_FOUND`, scoped to school and tenant.
  - `sessionService.ts:145`: 404 `SESSION_NOT_FOUND`.
- Order documented in the route description:
  1. 401.
  2. Caller checks (400 school scope, 403 membership, 403 role, 400 idempotency key).
  3. 422 body.
  4. 404 batch, then 409 `VISIT_DISASSOCIATED`, then 404 session.
  5. 409 version/state, at pre-check and then in the transaction.
  6. Per-student 403/409 inside the transaction, which rolls back everything.
- A refusal writes nothing.
- **Deviation from the brief's order:** the brief put 422 before all 403/404. The caller-level 403s (`CROSS_SCHOOL_DENIED` membership, `ROLE_DENIED`) come from `resolveActor`/`requireRole`, which run before the handler on every school-scoped route (`register.ts:512`). So I placed them before 422, and 422 comes before any batch, session or dismissal lookup. If Coordinator wants 422 ahead of the role gate, that's a one-line change. **OPEN for Coordinator/Backend.**
- **Server gap until Backend P2-103:** missing or null studentIds gives 500 `INTERNAL` (no write); `[]` gives 200 **with a write**; a string gives 403 `CROSS_SCHOOL_DENIED` (no write). Duplicates and non-uuid elements aren't body-checked. This is noted in the route and in the 422 description.
- Related precedent, not changed: `createBatch` returns 400 `VISITS_REQUIRED` for an empty `visitIds` (`batchService.ts:165-166`). This differs from the 422 convention. **OPEN** if Coordinator wants it aligned.
- Fixtures:
  - `stage-batch-request.valid.json`
  - `stage-batch-request.{missing,null,empty,duplicate,string}-student-ids.invalid.json`
  - `stage-batch-request.non-uuid-element.invalid.json`
  - `stage-batch.validation.error.json`
- Validator block `P2-097g` (3 tests). ajv-formats enforces uuid. `npm test`: **passed=194 failed=0** (191 on main before).

## Part 10: Backend P2-101 (NF-9/10/11) as built, documented (P2-097h, Architect, Oct 25 2026 ~4:10 PM CT)
- Branch `task/P2-097h-p2101-contract`, cut from the P2-097g tip `11e0899` because P2-097g isn't merged into main yet (main is `8b22595`).
- Backend P2-101 is already on main (merge `050d719`); `services/cloud-api/src` is identical at `25e89fa` and main. Everything below was read only, with `git show 25e89fa:…`. Documentation only; no behaviour decided.

### What changed and where
1. **QR validate 409 `VISIT_PARTY_CONFLICT`**
   - Server, `authorizationProtocolService.ts` at `25e89fa`: `partyHasLiveReservation` :308-325, `recordDelegateVisitParty` :346-414, the 409 at :385-386 via `visitPartyConflict` :287-289.
   - The 409 fires when the existing (visit, student) row names a different party and a reservation for that row (or a legacy null `visit_party_id`) is committed, or is uncommitted and unexpired. Nothing is written. The same delegation re-validating gets 200 with no write.
   - Contract: `validateQrPresentation` now has a description and a declared 409 with an example.
   - The note states that QR overwrite of an unbound guardian row is unchanged. That includes a row whose reservation expired uncommitted. **Q3 stays OPEN for Chandra**; this 409 only protects bound rows.
2. **Delegation commit-consumption `IDEMPOTENCY_KEY_REUSE`**
   - Server: `authorizationProtocolService.ts:800-809`. A prior commit for the key that belongs to a different delegation or reservation (or a guardian-party commit) gets 409 and nothing is written.
   - Contract: the `commitDelegationConsumption` 409 lists it explicitly and has an example.
3. **Enhanced handoff binding (NF-10)**
   - Applies to **`authorizeHandoff`** only (server `authorizeRelease`). `confirmPhysicalHandoff` doesn't check verification.
   - Server, `dismissalService.ts`: `boundDriverVerification` :502-541; the pre-check at :582-587; the in-transaction re-check at :616-619. `recordedAt` comes from the app clock (`verificationService.ts:60-74`).
   - Contract: the P2-097b "any verification on that visit" text is replaced. With a committed consumption, a verification counts only if all of these hold:
     - it's on the visit (and is the named one);
     - the current `visit_party` row names the committed party, and is the same row when the reservation is bound;
     - `recordedAt` is at or after the party's `recordedAt`;
     - for a delegate, it matches the reservation's revision.
   - Exact semantics for a missing row: a guardian or bound commit fails; an unbound delegate commit is checked on visit and revision only.
   - Without a commit, the old visit-level check stays, so the outcome is `AUTHORIZATION_INVALID` as before. Failure is 403 `DRIVER_VERIFICATION_REQUIRED`, and the order is unchanged.
   - `recordDriverVerification` got a description.
4. **Audit actions**
   - `visit_party.qr_validate_record` (no before state) and `visit_party.qr_validate_replace` (`before_state` = the replaced party, including the old `actor_role`/`source`).
   - Both use `entity_type=visit_party`, `source=qr_validate` and `reason=actor_role=<role>` (`auditVisitParty` :416-446).
   - The contract and docs have no central list of audit actions. I documented them in the `validateQrPresentation` description and added an update note to `docs/architecture/RG016_GUARDIAN_ARRIVAL_PROPOSAL.md` §3.3, which covers the `source`/`actor_role` columns.
5. **OPEN (Architect + Chandra): person binding**
   - `driverPersonId` is stored as free-text `person_ref` and has no contracted link to the party, so the server can't check it against the actual person.
   - Recorded in `recordDriverVerification`, on the `DriverVerificationRequest.driverPersonId` description, and as a row in `ARCHITECTURE_STATUS.md` "Future ADR items". No fix designed.

### Files, tests and notes
- Fixtures: `validate-qr.visit-party-conflict.error.json`, `commit-consumption.idempotency-key-reuse.error.json`.
- Validator block `P2-097h` (3 tests). `npm test`: **passed=197 failed=0** (194 at P2-097g).
- Not changed: Part 3's row at line 72 above ("any verification on the visit") is a historical P2-097b finding. The contract text it described has now been superseded.
- Backend's demo note (P2-101 follow-up 4: the seeded verification predates the party, so the demo needs a fresh verification) applies to apps and seed, which are outside my scope. Listed only.

## Part 11: stage duplicates case-insensitive + BACKLOG consistency item (P2-097i, Architect, Oct 25 2026 ~4:05 PM CT)
- Branch `task/P2-097i-stage-dup-backlog` from main `f5e33e1`, as instructed. Main has since moved to `75b8c78` (Backend P2-103 merge); I didn't rebase.
- Server check, read-only at `75b8c78`: `assertStageStudentIds` compares duplicates case-insensitively (`batchService.ts:300` comment, `:315-316` `id.toLowerCase()`). It's called at `register.ts:517`, after `resolveActor` (:511), `requireRole` (:512) and `requireIdempotencyKey` (:513), and before `beginIdempotent`.
- openapi: the `StageBatchRequest.studentIds` and stageBatch descriptions now say duplicates are case-insensitive (UUIDs are case-insensitive). Ids that differ only in case are 422 `VALIDATION`, which is stricter than `uniqueItems`.
- JSON Schema can't express this rule. The new fixture `stage-batch-request.case-duplicate-student-ids.invalid.json` is checked by a code-side test: the schema accepts it, which documents the gap, and a lowercase dedupe in the test rejects it. The test also asserts the description wording.
- Order check: the documented order already reads 401 → 400 scope / 403 membership / 403 role / 400 key → 422 → 404 `BATCH_NOT_FOUND` → 409 `VISIT_DISASSOCIATED` → 404 `SESSION_NOT_FOUND` → 409 version/state (pre-check, then in the transaction) → per-student 403 `CROSS_SCHOOL_DENIED` / 409. It matches the requested order and the server (register.ts:514-516 comment), so I didn't change the wording. The 400s and `SESSION_NOT_FOUND` are extra detail in the same order.
- `docs/delivery/BACKLOG.md`: I added one consistency bullet (createBatch 400 `VISITS_REQUIRED` vs stage 422 `VALIDATION`; kept this wave per Coordinator, Oct 25, as reported by Coordinator) at the end of the "P2-100 refresh (2026-10-25 2:26 PM CT)" list, matching its bullet format. No other entries were edited. Editing this file is outside my usual path scope; it was done on explicit instruction.
- Not changed (stale): the stageBatch paragraph "Server gap until Backend P2-103 lands (as built at `8b22595`)" is now out of date, since P2-103 is merged at `75b8c78`. It should be rewritten or removed in a follow-up.
- `npm test`: **passed=198 failed=0** (197 on main).

## Part 12: Invitation fields, ImportJob schema, Session schoolDate (P2-097j, Architect, Oct 25 2026 ~4:35 PM CT)
- Branch `task/P2-097j-invitation-importjob`, cut from main `b474535` (Backend P2-104 merged). Main's baseline is 198/0.
- **How I checked.** Read-only server reads at `b474535`, plus a throwaway in-memory sql.js probe (`/tmp/p97j/probe.mts`; nothing persisted, no demo ports or DBs). The probe ran create, replay, accept, guardian list, school list and approve on invitations; create, get, preview, commit and replay on imports, plus a rejected CSV; and a session create. Fixtures are copied from those bodies. The plaintext token is replaced with a synthetic placeholder.

### (1) Invitation (as built: `guardianService.ts:240-258` `InvitationDto`, `mapInvitationRows` :260-297)
- **Fields added:**
  - `expiresAt`: date-time, nullable. Set at create (`:444`) and null only on a legacy row with no expiry.
  - `acceptedAt`: date-time, nullable. Null until accepted.
  - Both keys are always sent, so both are now in `required`.
  - `acceptToken`: optional, `minLength: 28`. Its secret description says: one-time plaintext token; returned only in the 201 body of `createInvitation`, including an Idempotency-Key replay of it; stored only as a SHA-256 hash; never logged; clients must not persist, cache or display it beyond the invite hand-off.
- **Routes covered:**
  - `createInvitation` 201 (has the token).
  - `acceptInvitation` 200: newly typed as Invitation; no token.
  - `approveInvitation` and `denyInvitation`: no token.
  - GET `/invitations`, both the school and the guardian branch (`InvitationListResponse`): no token.
  - `listPendingRelationships` (`PendingRelationshipListResponse`): no token.
- **List/GET exposure: none.** The token is added only at `guardianService.ts:479` (`createInvitation`). List and GET routes go through `mapInvitationRows`, which has no token, and the probe confirmed this. Roster-import invitations hash a random token and discard it (`importService.ts` `createPendingInvitation`, ~:617); it is never returned.
- **FINDING (for Security and Backend): plaintext accept token at rest in the idempotency store.**
  - `POST /v1/invitations` passes the full 201 body, token included, to `completeIdempotent` (`register.ts:947-955`). That function stores it as `JSON.stringify(opts.body)` in `idempotency_record.response_body` (`idempotency.ts:67-77`).
  - Probe: the stored row contains the plaintext token. A same-key, same-body replay returns it again, even after the token has been used. There's no retention or cleanup in `idempotency.ts`.
  - This contradicts "stored hashed / never stored" (the DTO comment at `guardianService.ts:256`). The contract documents the replay behaviour as built and does **not** legitimise at-rest storage.
  - Not a policy call. Options for the owners: strip or redact the token before `completeIdempotent`, or keep a hash and re-mint on replay. ~~OPEN for Security and Backend.~~ **Status (P2-097l, 2026-10-25 ~4:45 PM CT): fixed by P2-105 once merged** (Backend branch `task/P2-105-invitation-token-idempotency`, provisional tip `aa0a49e`; see Part 14).
  - Accept is clean: the token is only in the request, and `beginIdempotent` stores just a hash of the request body (`idempotency.ts:21`). The probe confirmed this.

### (2) ImportJob (as built: `importService.ts` `ImportJobDto` :66-82, `mapJob` :492-514)
- **New schemas:** `ImportJob`, `ImportPreviewCounts`, `ImportCommitResult`. All are `additionalProperties: false`, because `mapJob` fixes the shape and only the server writes the preview and commit JSON.
- **Fields:**
  - All 14 keys are required.
  - `idempotentReplay` is optional and `const: true`.
  - `createdAt` is date-time; `validatedAt` and `committedAt` are date-time, nullable.
  - `status` enum matches the server type. `uploaded` and `failed` are not written today.
- **Routes now referencing `ImportJob`:**
  - `createRosterImport` 201
  - `getRosterImport` 200
  - `previewRosterImport` 200: it returns the full job, not just counts.
  - `commitRosterImport` 200
- **Commit replay by school and checksum** can return an **earlier job, whose `importId` differs from the path**. This is documented on the commit route.
- **Secrets / PII:**
  - No secrets: `csv_text` is never returned, and there are no tokens.
  - PII: `sourceFilename` is client-supplied free text, and `errorMessage` can quote a column name.

### (3) Session.schoolDate
- `Session` (an open schema) didn't declare `schoolDate`, though the server returns it from `toSessionDto` (`sessionService.ts:21-32`, `schoolDateOnly`).
- I added it, optional, as `format: date`, with the P2-104 note: `YYYY-MM-DD` on every driver, matching `CreateSessionRequest.schoolDate`. `schoolId` is also returned but still undeclared; it's allowed because the schema is open.

### Fixtures and tests
- **Invitation:** `invitation.created.json`, `invitation.accepted.json`, `invitation-list.school.json`, plus the invalid `invitation.token-hash-field.invalid.json`.
- **ImportJob:** `import-job.{validated,committed,committed-replay,rejected}.json`, plus the invalid `import-job.csv-text.invalid.json`.
- **Session:** `session.school-date.json`, plus the invalid `session.school-date-datetime.invalid.json` (a pre-P2-104 Date string).
- Validator block `P2-097j` (6 tests). `npm test`: **passed=204 failed=0** (198 on main).

## Part 13: P2-097k, 409 `INVITATION_EXPIRED` named on accept/approve/deny (2026-10-25, CT)

Branch `task/P2-097k-invitation-expired` from main `3186fb1`. Contract-only. Server read-only (`git show`, grep). Synthetic data only. Local commit, nothing pushed or sent.

### Sources
- `evidence/handoffs/TASK-P2-014.md:70`: expired → `INVITATION_EXPIRED` (P2-014 tightened in QA P2-091 `aa9725b`).
- `evidence/handoffs/TASK-P2-104.md:24`: the boundary `expires_at == now` is 409 `INVITATION_EXPIRED` on every driver after P2-104, with no writes.

### 409s as built at `3186fb1` (`services/cloud-api/src/services/guardianService.ts`)
`services/cloud-api/src` is byte-identical between `b474535` and `3186fb1`. Only `test/guardian-isolation-p2-014.test.ts` changed.

- **acceptInvitation** (:486). These checks run after `expireOpenInvitations` (:338-349), 400 `INVITE_TOKEN_INVALID` (:84-87), 404 `INVITATION_NOT_FOUND` (:513) and the 403s `CROSS_TENANT_DENIED`, `CROSS_SCHOOL_DENIED` and `INVITATION_NOT_YOURS` (:516-522):
  1. `INVITATION_TOKEN_CONSUMED` (:524-526): `accepted_at` is set. This is checked before expiry.
  2. `INVITATION_EXPIRED` (:528-530): `isAtOrPast(expires_at)`, `util/dbTime.ts:28-31` (`ms <= now`; an unparseable value counts as expired).
  3. `INVITATION_NOT_OPEN` (:531-535).
- **decideInvitation** (:568, used by both approve and deny). These checks run after the lazy sweep, 404 `INVITATION_NOT_FOUND` (:597), 403 `CROSS_TENANT_DENIED` (:600) and 403 `SELF_APPROVE_FORBIDDEN` (:603-609):
  1. `INVITATION_EXPIRED` (:612-614).
  2. `INVITATION_NOT_OPEN` (:615-619).
  3. `VERSION_CONFLICT` (:620-626). The code comment at :610 says semantic expiry and not-open errors are reported before the version check, because the sweep bumps the version.
- **All three routes:** `IDEMPOTENCY_KEY_REUSE` (`idempotency.ts:34-40`).
- No other 409 is reachable on these routes. The guarded UPDATEs do not check the affected row count, so they produce no 409.
- **Note:** the lazy sweep runs before the checks and is not rolled back on a 409. It marks overdue open invitations `expired` and bumps their version. "No writes" in TASK-P2-104 refers to accept/decide writes.

### Contract changes (`openapi.yaml`)
- **acceptInvitation 409:** the bare description is replaced by the ordered code list with file:line, the at-or-past boundary, ErrorBody content and the example `expired`.
- **approveInvitation / denyInvitation 409:** the `$ref: Conflict` is replaced inline with the same structure, so the example has somewhere to live. It still uses ErrorBody.
- **Fixtures:** `invitation-accept.expired.error.json` and `invitation-decide.expired.error.json`.
- **Validator block `P2-097k`** (2 tests):
  - the codes are present and in server order on all 3 routes;
  - the boundary wording is present;
  - the ErrorBody examples and fixtures are valid;
  - a body with no code is rejected.
- `npm test`: **passed=206 failed=0** (204 at `3186fb1`).

### P2-105 (acceptToken stripped from idempotency storage): NOT on `3186fb1`
- `4fa255d` "P2-105 (NF-13) …" (2026-10-25 4:24 PM CT) exists only on `task/P2-105-invitation-token-idempotency`, and `git merge-base --is-ancestor 4fa255d 3186fb1` is false.
- At `3186fb1`, `register.ts:947-955` still passes the full 201 body (including `acceptToken`) to `completeIdempotent`. A same-key replay therefore still returns the original plaintext token, as described in Part 12.
- **Per the brief, nothing about the replay was changed.** The `acceptToken` and createInvitation replay wording and the `invitation.created.json` fixture are untouched.
- **Part 12 finding status: still OPEN** for Security and Backend. A fix exists on a branch but has not been merged.
- **Read-only preview of the unmerged branch, not contracted yet:**
  - The route stores `guardians.invitationIdempotencyBody(body)`, the DTO without `acceptToken`.
  - The first 201 is unchanged.
  - A same-key replay returns the stored 201 for the same invitation with no token, not a fresh token.
  - `IDEMPOTENCY_KEY_REUSE` and the request hash are unchanged.
- **Follow-up when it merges:**
  - Re-word the `acceptToken` and createInvitation replay text to "first 201 only; a replay omits it".
  - Add a replay fixture without the token.
  - Re-cite the guardianService lines: P2-105 adds 10 lines at about :260, which moves the :338+ citations above by 10.

## Part 14: P2-097l, createInvitation replay without `acceptToken`, paired with P2-105 (2026-10-25 ~4:45 PM CT)

Branch `task/P2-097l-invite-replay`. P2-097k had already been merged into main (`366b657`), so per the brief I branched from main `6e95e91`, not from `0412174`. Contract-only work. The server was read only with `git show aa0a49e:...` and grep. Synthetic data only. Committed locally; nothing was pushed or sent.

### Merge gate
**This contract must merge together with Backend P2-105 or after it, never before.**
- On main `6e95e91`, `register.ts` still stores the full 201 body, token included.
- Merged alone, this contract would describe behaviour that main does not have.

**Provisional basis.** Every line reference and claim below was checked against Backend's provisional tip `aa0a49e`, as reported by Coordinator. P2-105 is being rebased and the final tip may differ. **Recheck all references against the rebased tip before merging.**

### Server facts at `aa0a49e`
P2-105 is commits `31c8bf7` (fix), `82ef7cb` (cleanup) and `aa0a49e` (evidence), on top of `6e95e91`.

**createInvitation**, `routes/register.ts`:
- **:937-944:** `beginIdempotent`. On a stored record it sends the stored status and body unchanged.
- **:947-956:** `completeIdempotent`, which stores `guardians.invitationIdempotencyBody(body)`.
- **:957:** the first response sends the full `body`, token included.

**Supporting functions:**
- **`guardianService.ts:265-268`:** `invitationIdempotencyBody` drops only `acceptToken`.
- **`idempotency.ts:42-50`:** a replay returns the parsed `response_body`. The `replay: true` flag stays internal and never reaches the HTTP body. There is no replay header: grep for a replay header in `src` finds nothing.
- **`idempotency.ts:34-40`:** same key with a different body returns 409 `IDEMPOTENCY_KEY_REUSE`.

**Other createInvitation 409s:**
- `RELATIONSHIP_EXISTS` (`guardianService.ts:435`)
- `INVITATION_OPEN` (`guardianService.ts:445`)

**Legacy rows:** `db/cleanup/stripInvitationAcceptTokens.ts` is a one-off UPDATE that removes `acceptToken` from existing `POST /v1/invitations` idempotency rows. Running it twice is safe, and it deletes nothing. The script is `src/scripts/strip-invitation-accept-token.ts`.

**Line shift.** `guardianService.ts` is +10 lines from line 338 onward, because of the inserted helper. Lines :84-87 and `util/dbTime.ts` / `idempotency.ts` are unchanged.

### Contract changes
**`Invitation.acceptToken` description, rewritten:**
- Returned only in the first 201.
- A same-key, same-body replay returns 201 with the same invitation and no token.
- The token can't be recovered from the API; if it is lost, issue a new invitation.
- The server keeps only `accept_token_hash`.
- Kept from before: never log it, and clients must not persist or display it beyond the invite flow.
- Removed: the "including an `Idempotency-Key` replay" wording and the plaintext-in-idempotency-record note.

**Invitation schema description:** "first 201 only carries `acceptToken`".

**createInvitation responses:**
- **201:** describes the first response and the replay as built (no token, no replay flag), cites file:line, and notes that the same key with a different body is 409.
- **409:** the old `$ref: Conflict` is replaced inline with `IDEMPOTENCY_KEY_REUSE`, `RELATIONSHIP_EXISTS` and `INVITATION_OPEN` (ErrorBody), plus a `keyReuse` example.

**Line references:** the P2-097k accept/approve/deny 409 descriptions are re-cited to `aa0a49e` line numbers:

| Route | Code or step | Lines at `aa0a49e` |
|---|---|---|
| accept | `acceptInvitation` (function) | :496 |
| accept | `INVITATION_NOT_FOUND` | :523 |
| accept | the three 403s | :526-532 |
| accept | `INVITATION_TOKEN_CONSUMED` | :534-536 |
| accept | `INVITATION_EXPIRED` | :538-540 |
| accept | `INVITATION_NOT_OPEN` | :541-545 |
| approve/deny | `decideInvitation` (function) | :578 |
| approve/deny | `INVITATION_NOT_FOUND` | :607 |
| approve/deny | `CROSS_TENANT_DENIED` | :610 |
| approve/deny | `SELF_APPROVE_FORBIDDEN` | :613-619 |
| approve/deny | `INVITATION_EXPIRED` | :622-624 |
| approve/deny | `INVITATION_NOT_OPEN` | :625-629 |
| approve/deny | `VERSION_CONFLICT` | :630-636 |
| both | lazy sweep `expireOpenInvitations` | :348-359 |

**Fixture:** new `invitation.created-replay.response.json`, which is the first 201 minus `acceptToken`. No existing fixture or test asserted the old replay behaviour; the P2-097j keyword test still passes as written.

**Validator block `P2-097l` (3 tests):** new wording and stale-wording guard; 201 replay text and 409 `IDEMPOTENCY_KEY_REUSE` example; replay fixture equals the first 201 minus the token.

**`npm test`: passed=209 failed=0** (206 on main `6e95e91`).

### Delegation `claimToken` (read-only, P2-097l item 6)
The same pattern exists, on main `6e95e91` and at `aa0a49e` alike.

**Create path:**
- `delegationService.ts:253`: `createDelegation`.
- :325: mints `claimToken`.
- :331: stores only `sha256(claimToken)`.
- :337: returns `toDto(row, { claimToken, claimExpiresAt })`, which adds the token at :101-102.

**Route, POST `/v1/delegations`** (`register.ts`, line numbers at `aa0a49e`, main is 1 lower):
- **:1274:** the route.
- **:1281-1288:** `beginIdempotent`, which replays the stored body.
- **:1291-1298:** `completeIdempotent` stores the full `body`, so the plaintext `claimToken` ends up in `idempotency_record.response_body`.
- **Consequence:** a same-key, same-body replay returns the same `claimToken` again.

This is from reading the code; I did not run a live probe.

**Contract wording unchanged**, per the brief: `GuardianDelegation.claimToken` still reads "returned only on create (hash stored)".

**Status:** in progress (Backend P2-105b). claimToken wording pairs with it once the gate result is known. As reported by Coordinator, P2-105b is assigned to Backend, gated on no client relying on replay to recover the token. It is not recorded as OPEN.

## Part 15: P2-097m, `claimToken` first-201-only and invitation lost-race 409s, as built on main (2026-10-30 ~1:55 PM CT)

Branch `task/P2-097m-claim-token-approve-atomic` from main `e1ca55d`. Contract-only (`packages/contracts`, this handoff). Server read only on main (`/workspace/rideguard`, `nl`/grep); focused server tests run read-only. Synthetic data only. Committed locally; nothing pushed, no remotes.

### Status: built, on main
P2-105 (`31c8bf7`, NF-13 acceptToken), P2-105b (`f84f90e`, NF-15 claimToken) and P2-107 (`c1a2614` approve/deny, `25f4509` accept; NF-16) are all ancestors of `e1ca55d`. The Part 14 merge gate and "provisional `aa0a49e`" basis are superseded. **`claimToken` is no longer "in progress"**: P2-105b gate PASS (TASK-P2-105b.md:6-13), fix merged. (Security still records NF-13/15 "open pending recheck" in the `e1ca55d` merge subject; that is Security's call, not changed here.)

### Verified line refs at main `e1ca55d`
| What | Ref |
|---|---|
| createDelegation route: beginIdempotent / replay | `register.ts:1281-1288` |
| createDelegation: completeIdempotent stores `delegationIdempotencyBody(body)` | `register.ts:1291-1300` |
| createDelegation: full body (token) only on first 201 | `register.ts:1301` |
| `delegationIdempotencyBody` drops only `claimToken` | `delegationService.ts:258-261` |
| token mint / hash insert into `delegation_claim.token_hash` / return | `delegationService.ts:335`, `:337-342`, `:347` |
| `toDto` adds `claimToken`+`claimExpiresAt` only with extras (GET/list never) | `delegationService.ts:79-104` (:101-103) |
| createInvitation replay / store / first 201 (unchanged from Part 14) | `register.ts:937-944`, `:947-956`, `:957`; `guardianService.ts:265-268` |
| approve / deny / accept route key check (`beginIdempotent`) | `register.ts:970-977` / `:1008-1015` / `:1045-1052` |
| `IDEMPOTENCY_KEY_REUSE` | `idempotency.ts:34-40` |
| lazy sweep `expireOpenInvitations` | `guardianService.ts:348-359` (called :502 accept, :635 decide) |
| accept: 400 / 404 / 403s | `:84-87` / `:522-524` / `:525-533` |
| accept: TOKEN_CONSUMED / EXPIRED / NOT_OPEN | `:534-536` / `:538-540` / `:541-545` |
| accept: conditional UPDATE + row-count gate + re-read classification | `:558-566`, `:566-579` |
| decide (`decideInvitation` :628): 404 / CROSS_TENANT / SELF_APPROVE | `:656-658` / `:659-661` / `:663-669` |
| decide: EXPIRED / NOT_OPEN / VERSION_CONFLICT | `:672-674` / `:675-679` / `:680-686` |
| decide: transaction + conditional UPDATE + gate | `:697-741` (UPDATE :699-706, gate :707-709) |
| decide: lost-race re-read `throwLostInvitationTransition` (404 if gone :619) | `:609-626` |
| decide: unique-violation backstop | `:742-748` (`isUniqueViolation` :598-603) |

### Contract changes (`openapi.yaml`)
- **`Delegation.claimToken`:** description set to the agreed text ("Secret. Returned only in the first 201 of createDelegation. An Idempotency-Key replay returns the same delegation without claimToken (claimExpiresAt still present). Never in GET responses; only the hash is stored. Clients must keep it from the first response."). It was already optional (not in `required`), same as `acceptToken`; no schema shape change.
- **createDelegation 201:** first-201 vs replay wording with the refs above. **409:** `IDEMPOTENCY_KEY_REUSE` named (route-level, before the 403/restriction checks) with a `keyReuse` ErrorBody example; `PICKUP_RESTRICTED` text unchanged.
- **approve / deny 409:** re-cited to main; `IDEMPOTENCY_KEY_REUSE` moved first (it is checked by the route before the service; the old text listed it last under "checked in this order", which was wrong); added the lost-race sentence verbatim (all three codes are reachable from `throwLostInvitationTransition`), plus how it is built, the 404-on-vanished-row case, and the unique-violation backstop. Deny text says it inserts no relationship.
- **accept 409:** re-cited to main; key reuse first; lost-race sentence adjusted to what is built: `INVITATION_TOKEN_CONSUMED`, `INVITATION_EXPIRED`, `INVITATION_NOT_OPEN` (no `VERSION_CONFLICT` on this route). States that since `25f4509` a lost race is a 409, not a 200. No wording implying the old 200 existed in the contract (the 200 description was already "accepted, never includes acceptToken").
- **createInvitation 201/409, `Invitation.acceptToken`:** "provisional `aa0a49e`" replaced by main `e1ca55d` / P2-105 `31c8bf7`; lines unchanged.
- Scan: no remaining `aa0a49e`, "provisional P2-105", "merge with or after P2-105" or "as built at `3186fb1`" in `openapi.yaml` or `docs/architecture` (the validator now guards this for openapi.yaml). Historical text in earlier handoff Parts is left as history.

### Fixtures
- `delegation.created.response.json` (first 201; `claimToken` is the obvious placeholder `claim_SYNTHETIC_P2097M_PLACEHOLDER_NOT_A_TOKEN`).
- `delegation.created-replay.response.json` (same minus `claimToken`; `claimExpiresAt` kept).

### Validator / tests
- P2-097k `want` order updated (key reuse first) to match the corrected text.
- New block `P2-097m` (4 tests): claimToken optional + exact description; createDelegation 201/409; replay fixture equals first minus token (key order ignored, JSONB reorders); lost-race sentences per route, main SHA cited, stale-wording guard.
- `npm test` (packages/contracts): **passed=213 failed=0** (209 on main `e1ca55d`). Mutation check: replay fixture with `claimToken` → that test FAILs (212/1), restored.
- Read-only server confirmation (services/cloud-api, sql.js/PGlite, no product edits): `delegation-parent-status-p2-094`, `pg-iso-dto-p2-103`, `delegation-claim-token-{idempotency,cleanup}-p2-105b`, `invitation-token-{idempotency,cleanup}-p2-105`, `invitation-decide-atomic-p2-107`: **54 pass / 0 fail**.

### Contradictions / caveats found in the code (documented, not papered over)
1. **Accept misclassifies a version-only bump as `INVITATION_NOT_OPEN`.** `importService.ts:608-611` (roster import on an open invitation) bumps `version` without changing state/acceptance. An accept that loses to it re-reads an open, unaccepted, unexpired row and falls through to `INVITATION_NOT_OPEN` ("Invitation state is pending_school_approval", :578). Documented as a caveat in the accept 409. Backend: consider retrying once or a distinct code (product decision, not made here).
2. **"Only the hash is stored" holds for new writes.** Pre-P2-105b `POST /v1/delegations` idempotency rows (and pre-P2-105 invitation rows) keep the plaintext until the cleanup runs with `--apply` (dry run by default, `src/scripts/strip-invitation-accept-token.ts`, both routes). Operator/Security decision whether the demo DB has been cleaned.
3. **"Never 5xx" is scoped to the lost race.** Decide's backstop handles unique violations only; any other DB error still surfaces as 5xx, and "Invitation updated but not readable" (`:761-763`) is a 500. If the unique violation comes from the winner's own relationship insert (concurrent relationship from elsewhere), the rollback leaves the invitation at `expectedVersion`, so the re-read returns `VERSION_CONFLICT` with "expected N but invitation is at N" (misleading message, still 409).

### New findings for Security / Backend
- **(Backend, Low) Concurrent same-key createDelegation / createInvitation can 500 after writing.** Both routes use `completeIdempotent` (plain INSERT), not the NF-8 `completeIdempotentOrReplay` (`idempotency.ts`). Two concurrent same-key requests both miss `beginIdempotent`; for delegations both create a grant + claim, and the second INSERT into `idempotency_record` hits the unique key → 5xx with an extra live delegation and claim hash left behind (invitations: second likely 409 `INVITATION_OPEN`, but a check-then-insert race could also reach the PK). From reading code only; no probe run.
- **(Security, Info) Approve does not require prior guardian accept.** `decideInvitation` never checks `accepted_at`, so a school admin can approve an invitation whose token was never accepted. Not a contract change; flagged so the SEC-013 possession-step intent can be confirmed (policy, not decided here).
- **(Backend, Info) createDelegation writes `delegation` and `delegation_claim` outside a transaction** (`delegationService.ts:310-342`); a failure between them leaves a grant without a claim.
- createDelegation/getDelegation/listDelegations descriptions still say "Contract ahead of implementation — not in Backend P2-002 provisional routes", which is stale (the routes are built). Not changed here (out of this brief); candidate for a later Architect pass.

## Part 16: P2-097n, RG-016 acceptance matrix status refresh (Coordinator P2-097n, docs-only, 2026-10-30 ~2:10 PM CT)

Same branch, second commit. Only status/evidence cells (and the derived Counts) in `docs/architecture/RG016_ACCEPTANCE_MATRIX.md`; criteria text, Rules and Notes unchanged. Pre-check: before the edit the matrix had PRD-009.2 **Unverified** (pending P2-094), PRD-006.4 **Unverified**, PRD-009.1 and T41 already **Not met**, so only 009.2 and 006.4 change status; 009.1/T41 get re-verified evidence.
- **PRD-009.2 → Met.** P2-096e at main `51f7956` (`evidence/test-runs/2026-10-25-p2-096-rcc-completion-verify/main-51f7956-*.log`, 52/52 real-API) and P2-096v at main `b474535` (`evidence/test-runs/2026-10-25-verify-b474535/SUMMARY.md`, 58/58 real-API, 266/266 vitest); test `apps/rcc/realapi/p2096pending.realapi.test.ts` (B). Caveat kept: sql.js-only harness.
- **PRD-006.4 → Blocked**, per P2-098 (`evidence/handoffs/TASK-P2-098.md`, `evidence/test-runs/2026-10-25-p2-098-display-staging-scope/`). "Blocked" is not one of the matrix's three defined statuses (Rules section unchanged, per the brief); flagged to Coordinator.
- **PRD-009.1 / T41 → Not met** (unchanged), re-verified at main `9077a89`: no bus/walker dismissal route; no route writes `absent`, visit `exited` or batch `closed` (refs in the cells).
- Counts now Met 4 / Not met 2 / Blocked 1 / Unverified 3. Header "as of main `1a6d0f5`" left as is (not a status cell); refreshed cells carry their own SHA.

## Part 17: P2-097o (Blocked status rule in the RG-016 matrix)

Docs-only, branched from `3d90f9a`. Adds **Blocked** to the matrix "Rules used" section, defined as "not met, because it cannot be verified while a required component is not built", using the definition Coordinator approved as integrator, as reported by Coordinator. A Blocked row counts as not met for closure and must never loosen any criterion. The PRD-006.4 cell now points to this rule instead of noting that the status was undefined. No criteria text, other status, or count changed. The delegation routes' "Contract ahead of implementation" text stays as it is; Coordinator is tracking it as a backlog item.

## Part 18: P2-097p, QR validate student-not-on-visit refusal (Backend P2-111 NF-17) + `ValidateQrResult`; `authorized_driver` seed-only (2026-10-30 ~3:15 PM CT)

Branch `task/P2-097p-qr-validate-student-visit` from main `efce4fd` (contains Backend P2-111 `349b14d` and P2-097o `94d3a07`, so Part 17 is already on main). Contracts, docs and this handoff only; no product code.

### Decision (contract owner)
For `POST /qr-presentations/validate`, a valid active pass whose delegation's student has no `visit_student` row for the target visit is **200 `valid: false`, `reasonCode` `WRONG_SCOPE`**, message "Pass is not for a student on this visit". No `visit_party`, audit or outbox write; pass not consumed; `delegationId`/`studentId`/`state`/`authorizationRevision` null, `consumed` false. **Not `VISIT_MISMATCH`**: validate refusals are 200 reason codes; `VISIT_MISMATCH` stays the 409 `ErrorBody` code on reserve/commit, which still enforce the link (`assertVisitStudentLink`). A new code would fail open in teacher-web (`enhanced-verification.ts:113-117` maps `WRONG_SCOPE` to blocked, unknown codes to pending). Backend code needs no change.

### Verified check order at main `efce4fd` (`authorizationProtocolService.ts` `validateQrPresentation` :457-661; route `register.ts` :1349-1378)
1. Route: 401 / 403 `ROLE_DENIED` (`QR_VALIDATE_ROLES` = enhanced_verifier, pickup_staff, `roles.ts:107-110`) / 400 `BAY_FORBIDDEN` / 400 `IDEMPOTENCY_KEY_MISSING` / idempotency replay or 409 `IDEMPOTENCY_KEY_REUSE`; then 422 `VALIDATION` (missing opaqueToken or visitId, :462-464).
2. `WRONG_SCOPE` "Visit not found in school scope" (:466-481).
3. `QR_UNKNOWN` (:492-503).
4. `QR_EXPIRED`, echoes `delegationId` only (:505-516).
5. `WRONG_SCOPE` "Grant school/session mismatch" (grant missing or other school; no session check despite the message) (:518-533).
6. Lazy expiry (:535-538), then `GRANT_REVOKED` (:540-551).
7. `GRANT_EXPIRED` (:552-563).
8. `ALREADY_CONSUMED`, `consumed: true` (:564-575).
9. `GRANT_NOT_ACTIVE` other state (:576-587); `GRANT_NOT_ACTIVE` "Grant is not currently valid" (creator ineligible, P2-086 R-3) (:589-610).
10. **P2-111** `WRONG_SCOPE` "Pass is not for a student on this visit" (:612-631).
11. `recordDelegateVisitParty` (:640-647): 409 `VISIT_PARTY_CONFLICT`, else 200 `valid: true` with `visitId`, `sessionId` (:649-660).

### Contract changes (`packages/contracts/openapi/openapi.yaml`)
- validate description: P2-097p bullet (decision, not-VISIT_MISMATCH rationale, shared `WRONG_SCOPE` distinguished only by message, clients must not parse message, full check order with line refs, Q3 unchanged and OPEN).
- 200 now `$ref: ValidateQrResult` with two examples; new 422 `VALIDATION` response.
- New `ValidateQrResult`: closed (`additionalProperties: false`, like `ReserveVisitReleaseResponse` / `CommitReservationResponse`), 8 required fields, optional `visitId`/`sessionId`; `reasonCode` open nullable string (known codes listed). Conditionals: `valid: true` → reasonCode null, ids set, visitId+sessionId required; `valid: false` → no visitId/sessionId; `reasonCode: WRONG_SCOPE` → valid false, ids/state/revision null, consumed false. (A blanket "all ids null when valid:false" was not used: QR_EXPIRED echoes delegationId and checks 6-9 echo ids, ALREADY_CONSUMED has consumed true.)
- authorizeHandoff authorized_driver bullet: write path seed-only (below).

### authorized_driver seed-only (Coordinator extra scope; PF-2, decision 5, as reported by Coordinator)
`rg -i authorized_driver` across `services/cloud-api/src`, `database/` and the repo at `efce4fd`: only writers are `services/cloud-api/src/db/seed.ts:312-319` (two `active` rows) and the e2e harness fixture `tests/e2e-journeys/p2-091/lib/common.ts:113` (INSERT) and `:123` (UPDATE status), direct DB, not an API. No migration, route or service writes it; the only read is `dismissalService.ts:573-577`. Recorded in the authorizeHandoff description and `docs/architecture/ARCHITECTURE_STATUS.md`. Note: `docs/delivery/OPEN_DECISIONS.md` row 5 (PF-2) is still listed as unanswered by Chandra (Rec "Keep both"); the text records the as-built fact only. The guardian gate and walk-up driver verification stay OPEN for Chandra.

### Fixtures and tests
- Positive: `qr-validate.valid.response.json`, `qr-validate.wrong-scope-student-not-on-visit.response.json`, `qr-validate.wrong-scope-visit-not-in-school.response.json`, `qr-validate.qr-expired.response.json`, `qr-validate.already-consumed.response.json`; ErrorBody `qr-validate.validation.error.json`.
- Negative: `qr-validate.wrong-scope-student-echo.invalid.json`, `qr-validate.refusal-visit-echo.invalid.json`, `qr-validate.valid-with-reason.invalid.json` (+ inline extra-property check).
- Validator block `P2-097p` (6 tests). `npm test` (packages/contracts): **passed=219 failed=0** (213 on main). Mutation: removing the WRONG_SCOPE conditional → the echo negative FAILs (218/1), restored.
- Read-only server confirmation: `qr-validate-student-visit-p2-111`, `restricted-creator-p2-082`: **36 pass / 0 fail**.

### Findings (reported, not edited)
- **(Teacher, Low) Copy.** `formatEnhancedDenial` shows `WRONG_SCOPE` as "Out of school scope — not verified, nothing recorded — <message>" (`enhanced-verification.ts:132-133`). For the P2-111 case the student is in the school but not on this visit, so "Out of school scope" misleads; the appended server message clarifies only because the UI displays it. Suggest neutral copy (e.g. "Not valid for this visit — not verified, nothing recorded"), without parsing the message.
- **(Teacher, Info)** Unknown reason codes map to `pending`, not blocked (`enhanced-verification.ts:116-117`); fail-closed would be safer for future codes.
- **(Backend, Info)** Message "Grant school/session mismatch" (check 5) mentions session but no session check is made; check 5 also covers a missing grant.
- **(Backend, Info, unverified)** `visitId` is not format-checked before the `vehicle_visit` lookup; on pg a non-UUID value may surface as 5xx rather than 422. Read from code only; not probed.
- **(Info)** "Nothing written" for refusals excludes the idempotency record: every 200 (including refusals) stores one, so a same-key replay returns the same refusal. Stated in the contract.

## Part 19: P2-097q, QR validate binding order, neutral `WRONG_SCOPE`, `visitId` uuid 422 (Backend P2-112b) (2026-10-30 ~3:40 PM CT)

Branch `task/P2-097q-qr-validate-binding-order` from main `b2e01c1f` (`b2e01c1fdabad39f0bc8e40e95f1fda21e071615`, "Merge Backend P2-112b"). P2-112b tip `4e7ba52` **is an ancestor of `b2e01c1f`** and `services/` + `packages/` are identical between them, so this contract is **built at `b2e01c1f`**, not provisional; no pairing note needed. P2-097p (`760276b`) is also on main. Contracts, docs and this handoff only.

### Backend claims vs code at `b2e01c1f` (`authorizationProtocolService.ts`)
1. **Non-UUID `visitId` → 422 `VALIDATION` "visitId must be a uuid" before any DB read: confirmed** (:518-520, after the missing-field 422 :512-514; `UUID_RE` :1015, `isUuid` :1016-1018). The route stores no idempotency record for a 422.
2. **Binding before expiry/grant state: confirmed.** `validateVisitBindingOk` :482-504 (`assertVisitStudentLink` :122-149 = visit_student :129-135 + dismissal bound elsewhere :136-148; `assertVisitNotDisassociated` `visitService.ts:781-797`; missing session → false :493-497; `assertDelegationDate` :152-161 at :498; only `VISIT_MISMATCH`/`VISIT_DISASSOCIATED`/`DELEGATION_DATE_MISMATCH` caught, :475 / :500-503) is called at :557-562 on the raw grant, before `QR_EXPIRED` :564-575 and lazy expiry :577-580. **`QR_UNKNOWN` sits at :528-548: after the visit-in-school check (:522-526) and before the grant-school check (:550-555) and binding**, so an unknown token on an in-scope visit is still `QR_UNKNOWN`.
3. **Single neutral message: confirmed.** All three `WRONG_SCOPE` returns (:526, :555, :562) use `validateWrongScope()` :461-472.
4. **New causes: confirmed** (dismissal bound to another visit, visit disassociated, delegation date mismatch), plus one not listed by Backend: **visit's session missing** (:497) → `WRONG_SCOPE`, fail closed.

### Discrepancy
- **Upper-case UUID.** Backend's handoff says an upper-case `visitId` "now returns neutral WRONG_SCOPE on every driver". The format check is case-insensitive (`/i`), so it is **not** a 422, and Backend's own test only asserts "not 422, < 500". Architect probe (throwaway in-memory DBs, script in `/tmp/p2097q/probe.test.mts`, not committed; seeded Jordan pass on seeded `visitOakEnhanced`): **sql.js 200 `WRONG_SCOPE`; PGlite 200 `valid: true` with a `visit_party` row written** (bound or unbound dismissal), lower-case control `valid: true` on both. TCP pg was not probed; it likely behaves like PGlite (uuid column). The outcome depends on the driver. Contract says clients must send lower-case and does not add an upper-case 422 fixture, because that would be inaccurate. Backend should decide whether to normalise or reject (not a contract decision).

### Contract changes
- validate description: P2-097p bullet kept as decision rationale (not `VISIT_MISMATCH`; nothing written; no echo; Q3 OPEN), its message marked superseded. New P2-097q bullet: neutral `WRONG_SCOPE`, causes (a)-(g), binding parity, **documented difference** (reserve/commit keep 409 `VISIT_MISMATCH`/`VISIT_DISASSOCIATED`/`DELEGATION_DATE_MISMATCH` via `assertEnhancedVisitBinding` :252-269; validate reports them as 200 `WRONG_SCOPE`; not a change), binding before expiry/grant state, `visitId` format incl. case, full check order with `b2e01c1f` line refs. Route `register.ts` :1349-1378 unchanged.
- 422: both messages, case-insensitivity, two examples (`missing`, `visitIdNotUuid`).
- 200 example renamed `wrongScope`, neutral message.
- `ValidateQrResult`: refs now :507-682 at `b2e01c1f`; WRONG_SCOPE rule adds `message` const "Visit not found in school scope" (all ids null, consumed false, valid false were already there). Verified every as-built `WRONG_SCOPE` return satisfies it.
- `ARCHITECTURE_STATUS.md`: P2-097q paragraph.

### Fixtures and tests
- `qr-validate.wrong-scope-student-not-on-visit.response.json` (+ the two P2-097p invalid echo fixtures) now carry the neutral message.
- New: `qr-validate.wrong-scope-{grant-other-school,dismissal-bound-elsewhere,visit-disassociated,date-mismatch,revoked-pass-wrong-visit}.response.json`, `qr-validate.wrong-scope-specific-message.invalid.json`, `qr-validate.visitid-not-uuid.error.json`.
- Validator: P2-097p tests 2, 4, 5 updated (message, rationale only, 422 examples); new `P2-097q` block (6 tests): all WRONG_SCOPE fixtures byte-identical to the neutral body (7 causes); schema rejects 8 non-neutral WRONG_SCOPE variants; QR_EXPIRED / ALREADY_CONSUMED shapes kept; 422 uuid fixture + example + case note; 200 examples valid, no stale messages; check order with line refs. `npm test`: **passed=225 failed=0** (219 on main).
- Read-only server confirmation at `b2e01c1f` (sql.js + PGlite): `qr-validate-visit-binding-p2-112b`, `qr-validate-visitid-format-p2-112b`, `qr-validate-student-visit-p2-111`: **56 pass / 0 fail**.

### Findings (reported, not edited)
- **(Backend, Low)** Upper-case UUID driver divergence above (sql.js refuses, PGlite accepts and writes `visit_party`).
- **(Teacher, Info)** Every `WRONG_SCOPE` message is now "Visit not found in school scope", so teacher-web copy that appends the server message (P2-112t) will show that text for wrong-student/wrong-date/disassociated cases too. Backend already flagged this; Teacher decides.
- **(Info)** The binding predicate's order (link → disassociation → date) differs from reserve's (date → disassociation → link, :264-267); harmless on validate because every cause maps to the same body.
- Q3 and PF-2 unchanged and OPEN.

---

## Part 20 — TASK-P2-097r: QR validate `visitId` is canonical lower-case only (Architect, Oct 30 2026)

**Base:** main `e87e7be9` (Backend P2-112c merged; it contains P2-097q `0ff74793`). Branch `task/P2-097r-visitid-canonical-lower`, local only, not pushed. This is merged as-built behavior, not provisional or paired. Decision: P2-112c option (b), as reported by Coordinator. Scope change, as reported by Coordinator: no new ADR and no contract-wide rule in the OpenAPI `info`; the remaining driver split is recorded as a backlog item only.

### Verified at `e87e7be9` (`services/cloud-api/src/services/authorizationProtocolService.ts`)
- `:521-523`: `if (!isCanonicalLowerUuid(body.visitId)) throw ApiError(422, 'VALIDATION', 'visitId must be a uuid')`, before the first DB read (visit lookup at :525-529). `CANONICAL_LOWER_UUID_RE` is at :1020 with no `/i`. The shared `UUID_RE` (:1018, `/i`) and `isUuid` are unchanged for all other ids.
- Validate check-order refs moved +3 from `b2e01c1f` for every line after :515 (function :507-685). Lines before :515 are unchanged (:512-514, `validateWrongScope` :461-472, `validateVisitBindingOk` :482-504, `assertVisitStudentLink` :129-148).
- Backend `test/qr-validate-visitid-case-p2-112c.test.ts`, run unchanged: 46/46 pass.

### Root-cause reconciliation (why PGlite gave `valid: true` with the binding in place)
- `validateVisitBindingOk` :488 uses `const visitId = String(visit.id)`. That is the **DB row's** id, not the request body value. On Postgres/PGlite, `vehicle_visit.id` is a `uuid` column, so `WHERE id = ?` with an upper-case value case-folds and returns the canonical lower-case row. The binding compare at :145 (`String(dismissal.visit_id) !== visitId`) then compared the canonical id against the seeded binding (Jordan's dismissal → `visitOakEnhanced`, `seed.ts` ~367-376), and they matched.
- So `valid: true` on PGlite was a real match against the correct visit, not a binding bypass. On sql.js the column is `TEXT` with a byte compare, so the visit lookup missed and returned `WRONG_SCOPE` (a).
- This is consistent with Backend's P2-112c correction that the P2-112b "WRONG_SCOPE on all drivers" claim came from an unbound or new visit.

### Changes (contracts/docs only)
- `openapi.yaml` `validateQrPresentation`:
  - The `visitId` format bullet is rewritten as the as-built rule: canonical lower-case only; otherwise 422 `VALIDATION` "visitId must be a uuid", checked before any DB read, with no writes and no idempotency record. Earlier behavior is recorded as history.
  - The check-order refs and SHA are refreshed to `e87e7be9`.
  - The 422 description is updated.
  - New examples `visitIdUpperCase` and `visitIdMixedCase` are added.
- `ValidateQrRequest.visitId` now has a `pattern` equal to the server regex. It is on this route only, because only validate enforces the rule.
- The `ValidateQrResult` refs are updated to :507-685 at `e87e7be9`.
- New fixtures:
  - `qr-validate.visitid-upper-case.error.json` and `qr-validate.visitid-mixed-case.error.json` (ErrorBody);
  - `validate-qr-request.lower.valid.json`, `validate-qr-request.upper-case.invalid.json` and `validate-qr-request.mixed-case.invalid.json` (synthetic seed id `bbbb2222-…-222222222211` and its case variants).
- `validate-schemas.mjs`:
  - The P2-097q tests are updated: stale "case-insensitive" and "upper-case UUID is not a 422" text is now banned, and the order refs are checked at `e87e7be9`.
  - New P2-097r block (3 tests):
    - the request fixtures pass or fail the schema and the server regex, and the invalid ones are case variants of the valid id;
    - the 422 fixtures equal the examples and do not echo the input;
    - the rule is documented on validate, there is no `info` rule, and the lower-case pattern appears only on `ValidateQrRequest.visitId`.
- `ARCHITECTURE_STATUS.md`: the P2-097q paragraph is updated, and a new Future ADR items row "Canonical lower-case UUIDs contract-wide" is added as **Backlog (Architect recommendation)**. `docs/delivery/BACKLOG.md` is not edited.
- No ADR, per the scope change.

### Tests
- `packages/contracts` `npm test`: **passed=228 failed=0**. The P2-097q baseline was 225; this adds 3.

### Findings (reported, not edited)
- **(Backend, Low)** Beyond Backend's inventory, I found more `/i` UUID regexes at `exceptionsService.ts:2181`, `pickupPlanService.ts:679`, `dismissalService.ts:85` and `guardianArrivalService.ts:24`. They are added to the backlog row.
- **(Backend, Low)** Cross-case idempotency on validate, per Backend:
  - lower (200, stored) then UPPER with the same key gives 409 `IDEMPOTENCY_KEY_REUSE`, because the hash is over the raw body;
  - UPPER (422, not stored) then lower gives a fresh 200.
  - Both are acceptable as built. Commit's raw-id keying (UPPER then lower gives 409 `ALREADY_CONSUMED`) is in the backlog row.
- Q3 and PF-2 unchanged and OPEN.

## Part 21 — TASK-P2-097s: per-student per-school-date release guard (Backend P2-115b / NF-18, OBS-12, OBS-13) (Architect, Oct 30 2026 ~4:45 PM CT)

**Base:** main `f5a52e12`. P2-115b is merged there (commits `cf5691ab`, `57338175`, `85689a33`, `efd6e262`, `8fae57f5`, `45566bac`; Security `3ecf0257` also in main). Branch `task/P2-097s-per-date-release-guard`, local only, not pushed. This documents merged as-built behaviour; it is not provisional or paired. Inputs: `evidence/handoffs/TASK-P2-115b.md`, `evidence/handoffs/TASK-P2-114s-security-cross-visit-reservation.md`. Instructions as reported by Coordinator: INV-01 annotated amendment; invariant 3 unedited; residuals appended to BACKLOG P2-113 only; c3 and session-policy wording on hold.

### Ownership check (before editing specs/13)
No `CODEOWNERS` file exists. `AGENTS.md` names no owner for specs ("Architect owns contracts; backend owner serializes migrations; coordinator integrates"). `docs/delivery/ownership.md` (from ROSTER.json) lists no owner for `docs/source-package`. No different owner is listed, so the amendment was made as Coordinator (integrator) asked. `docs/delivery/BACKLOG.md` is Coordinator's file; only the P2-113 row was edited, at Coordinator's explicit request.

### Verified check orders at `f5a52e12`
`studentDateRelease.ts`: `lockStudentRelease` :18 (pg `pg_advisory_xact_lock`; no-op on single-connection sql.js/PGlite). `assertNoReleaseElsewhereToday` :35: stages `commit`/`handoff` refuse when another session with the same school and `school_date` has (a) a committed `release_reservation` for the student, or (b) the student's dismissal in `release_authorized`/`handed_over`. Stage `confirm` checks only `handed_over`. No session-status filter. Refusal is 409 `ALREADY_CONSUMED` "This student already has a release on this school date"; the throw rolls back; routes store only 200s.

1. **Handoff** (`dismissalService.ts` `authorizeRelease` :544; `applyTransition` :220): role/scope; 404; 409 `NOT_ASSOCIATED` (:562); 409 `VISIT_DISASSOCIATED`; Enhanced: 403 `DRIVER_VERIFICATION_REQUIRED`, 403 `AUTHORIZATION_INVALID` (:589); domain transition (409 `VERSION_CONFLICT`, 403 `RELEASE_HOLD`/`NOT_READY`/…); in tx: lock (:614), `NOT_ASSOCIATED` (:615), `VISIT_DISASSOCIATED`, Enhanced re-checks (:623), **per-date 409 (:626)**, CAS (409 `STALE_VERSION`/`INVALID_TRANSITION`). Every mode. **Confirmed.**
2. **Confirm-physical** (`confirmPhysicalHandoff` :631): 409 `RELEASE_COMMIT_MISMATCH`; 409 `VISIT_DISASSOCIATED`; transition (`VERSION_CONFLICT`); in tx: `VISIT_DISASSOCIATED`, lock (:666), **per-date 409, `handed_over` only (:667)**, CAS. **Confirmed.**
3. **Delegation commit** (`authorizationProtocolService.ts` `commitConsumption` :831; route `register.ts:1435-1470`): requireRole, bay fields, `IDEMPOTENCY_KEY_MISSING`, `beginIdempotent` replay; then **422 `VALIDATION` "reservationId must be a uuid" (:842-843, `CANONICAL_LOWER_UUID_RE` :1034, no `/i`)**; tx (:845): prior commit for key → 409 `IDEMPOTENCY_KEY_REUSE` (:861) or replay; reservation read; **lock (:888)**; 409 `DELEGATION_MISMATCH` (:901); `decideCommit` (:912: `RESERVATION_EXPIRED`, `ALREADY_CONSUMED` reservation committed, `GRANT_REVOKED`, `ALREADY_CONSUMED` "Grant already consumed", …); 404 `RESERVATION_UNKNOWN` (:929); 409 `RESERVATION_VISIT_MISSING` (:936); `assertEnhancedVisitBinding` (:948); 409 `ALREADY_CONSUMED` same (session, student, visit) (:957); **per-date 409 (:959)**; grant CAS (:994/:997/:999); guarded update (:1008); unique index (:1011). 422 writes nothing and stores no idempotency record. OBS-12: the lock precedes the grant read, so a racing loser reads the consumed grant → `ALREADY_CONSUMED` before any binding check. **Confirmed**, with discrepancy D1.
4. **Party-neutral commit** (`commitReservation` :1273): non-uuid (`isUuid`, `/i`) → 404 `RESERVATION_UNKNOWN` (:1283); tx (:1287): reservation read; 404 (:1296); **lock (:1298)**; `MODE_NOT_ENHANCED` (:1301); `RESERVATION_EXPIRED` (:1304); `ALREADY_CONSUMED` reservation committed (:1306); `RESERVATION_VISIT_MISSING` (:1308); scope, disassoc, link (:1314-1316); recorded party → `VISIT_MISMATCH` (:1323); same (session, student, visit) (:1324); **per-date 409 (:1326)**; delegate: date, `decideCommit` (:1334), CAS (:1366-1368); guarded (:1383); unique (:1406). **Confirmed**, with discrepancy D2.
5. **Fail-closed.** No session-status filter, and a committed reservation counts whatever the dismissal state. Backend's suite does not test these two cases directly, so I probed them (below). **Confirmed.**

### Throwaway probe (`/tmp/p2097s/probe.test.mts`, not committed; sql.js + PGlite, identical except where noted)
- F1, S1 guardian full release, then S1 `closed`: S2 Enhanced commit → 409 per-date; STANDARD S3 handoff → 409 per-date; Enhanced S2 handoff with no own commit → **403 `AUTHORIZATION_INVALID`** (precedes the 409).
- F2, S1 commit + handoff, then `hold` (state `held`): S2 commit → 409 per-date; STANDARD S3 handoff → 409 per-date.
- F3, S1 commit only, then hold from `ready_for_pickup`: STANDARD S3 handoff → 409 per-date.
- L, delegate validated + reserved at VR (S1) and VS (S2), VS commit 200: guardian arrival at VR → **409 `VISIT_PARTY_CONFLICT`**; party-neutral reserve VR → 409 `VISIT_MISMATCH`. L2, delegate validated + reserved at VR only (reservation expired, nothing committed anywhere): guardian arrival at VR → **409 `VISIT_PARTY_CONFLICT`**.
- U: delegation commit UPPER or non-uuid `reservationId` → 422 `VALIDATION`; malformed `delegationId` path (`not-a-uuid`) with a valid reservation → 409 `DELEGATION_MISMATCH`; party-neutral non-uuid → 404 `RESERVATION_UNKNOWN`; party-neutral UPPER form of a live reservation → **sql.js 404 `RESERVATION_UNKNOWN`, PGlite 200 (committed)**. Party-neutral commit of a delegate-party reservation after the delegate grant was consumed elsewhere → sql.js 409 `VISIT_MISMATCH` (PGlite run differed only because its UPPER commit had already consumed the grant).
- Backend `test/student-once-per-date-p2-115b.test.ts`, run unchanged: **46/46 pass** (sql.js + PGlite).

### Discrepancies with Backend's claims (TASK-P2-115b.md)
- **D1 (wording, Low):** "422 … before any DB read". As built, the route's actor resolution and idempotency lookup (`beginIdempotent`) run first, so a same-key replay of a stored 200 is returned before the 422. The 422 precedes every reservation, delegation and grant read and stores no record. Contracted as such.
- **D2 (wording, Low):** the residual note says the party-neutral non-uuid gives "409 `RESERVATION_UNKNOWN`". As built and probed, it is **404** `RESERVATION_UNKNOWN` (`throwDecision` mapping), matching the existing contract.
- Other claims (1, 2, 3 OBS-12, 4, 5) match the code and probes.

### Changes (contracts/docs/handoff only)
- `openapi.yaml`:
  - `authorizeHandoff`: P2-097s note (every mode, conditions, fail-closed cases, full check order with the 409 after the Enhanced 403s and `VERSION_CONFLICT`, lock, server lines); 409 text; example `releasedElsewhereToday`.
  - `confirmPhysicalHandoff`: note (`handed_over` only, order); 409 text; new 409 `content` with example `handedOverElsewhereToday`.
  - `commitDelegationConsumption`: note (422 rule and its place after replay, per-date guard, fail-closed, full check order, OBS-12); 409 text; 409 `example` converted to `examples` (`idempotencyKeyReuse` unchanged value, `releasedElsewhereToday`); **new 422** with example `reservationIdNotUuid`. `CommitConsumptionRequest` gets no pattern (contract-wide case rule stays backlog P2-113).
  - `commitReservation`: invariant sentence extended; note (per-date guard, fail-closed, check order, non-uuid 404 as built, upper-case path id **unspecified**, delegate-party loser code **unspecified** — OBS-12 guarantee only on the delegation route); 409 text; example `releasedElsewhereToday`.
- Fixtures (`fixtures/responses`): `release-per-date.{handoff,confirm,delegation-commit,party-neutral-commit}.already-consumed.error.json`, `commit-consumption.reservation-id-not-uuid.error.json`, `commit-consumption-request.reservation-id-upper-case.synthetic.json`.
- `validate-schemas.mjs`: P2-097h check now reads `examples.idempotencyKeyReuse`; new P2-097s block (9 tests): per route 409 text + fixture is ErrorBody + an example equals it + as-built note at `f5a52e12` + no provisional/paired wording (4); fail-closed cases documented; handoff order and every-mode; delegation 422 listed/example/order/OBS-12/P2-113 ref; upper-case fixture passes the schema and fails the server regex; party-neutral as-built 404 and unspecified items, no c3/session-policy wording.
- `docs/source-package/specs/13_Test_Strategy_and_Acceptance.md`: INV-01 annotated amendment after the unchanged original sentence (new rule as built P2-115b `f5a52e12`, two fail-closed cases, holds under either answer to the same-date-sessions question, further reword waits on Chandra). `docs/architecture/RG016_ACCEPTANCE_MATRIX.md:11` ref to specs/13 moved :26 → :35 (only line ref into specs/13 outside evidence).
- `docs/architecture/ARCHITECTURE_STATUS.md`: new Future ADR items row "Per-student per-school-date release (NF-18) vs proposal invariant 3" (invariant 3 unedited; as built stricter; reword waits on Chandra); "Canonical lower-case UUIDs" row cross-references BACKLOG P2-113 and the residuals.
- `docs/delivery/BACKLOG.md`: P2-113 row only; residuals appended (party-neutral non-uuid 404 `RESERVATION_UNKNOWN`; upper-case untested/unspecified with probe note; malformed `delegationId` untested/unspecified with probe note).
- `ENHANCED_GUARDIAN_RESERVE_COMMIT_PROPOSAL.md` not edited. No c3 clarification, no session-policy wording.

### Tests
- `packages/contracts` `npm test`: **passed=237 failed=0** (baseline 228 + 9).
- cloud-api contract-reading tests `disassoc-owner-p2-048b`, `delegation-parent-status-p2-094`: 48/48 pass.

### Findings (reported, not fixed)
- **Stale visit_party liveness (Security P2-114s item 5): still present after P2-115b.** `guardianArrivalService.ts` was not changed by P2-115b; `resolveExisting` (:145-150) returns 409 `VISIT_PARTY_CONFLICT` for any existing delegate row. After the delegate committed elsewhere the per-date guard would refuse a VR release anyway, so the remaining impact is the wrong refusal code there; but L2 shows a real guardian is also blocked at VR when the delegate never committed anywhere. Owner: Backend/Security + Chandra (ADR-012 behaviour), not a contract change here.
- **(Low, contract gap)** `commitDelegationConsumption` lists no 404, although `RESERVATION_UNKNOWN` / `GRANT_UNKNOWN` are reachable. Not changed (outside this brief).
- **(Low)** The PGlite UPPER-case party-neutral commit succeeded (uuid column folds case) while sql.js returned 404: same driver split as P2-113.
- Q3, PF-2, the same-date-sessions question and c3 stay OPEN for Chandra.

### Next owner
Coordinator: review and integrate. Backend/Security: stale visit_party liveness decision; P2-113 when authorized.
