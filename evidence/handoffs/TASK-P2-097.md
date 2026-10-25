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

## Part 2 — Teacher P2-093 conformance
_Deferred by Coordinator: Teacher is building P2-093 now (ETA ~3:20 PM CT). Resume when Teacher reports a tip. Not marked unverifiable._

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
