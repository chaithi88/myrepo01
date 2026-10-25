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
| Fallback | If the field is absent, `null` or not a valid IANA zone, use the device timezone and always show a zone abbreviation. This is the existing P2-069 rule, not new policy. |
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

## Part 2 — Teacher P2-093 conformance
_Pending (resume)._

## Part 3 — RG-016 acceptance matrix
_Pending (resume)._
