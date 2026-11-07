# TASK-P2-120c — contract prose alignment (Backend P2-123a/b/c)

**Owner:** Architect (RG). **Branch:** `task/P2-120c-contract-prose` from main `a2227ecb`.
**Recorded:** 2026-11-07 ~4:49 PM CT onward. Local only; no push. Docs / OpenAPI / validators / ARCHITECTURE_STATUS / this handoff only. No Backend, QA, Security, RCC, or Coordinator file edits. No behaviour, role, or error-semantics change.

**Prerequisite check:** main `a2227ecb` contains P2-120a (`b0c8bcd9` / tip `7c2faf78`) and P2-120b (`e6f0e722` / tip `9f4f27f9`). Continue.

**Sources (read-only):**
- `evidence/handoffs/TASK-P2-123c.md` (~L28 Architect follow-ups; E1–E18 mapping)
- `evidence/handoffs/TASK-P2-123a.md` (approve lazy-sweep in-tx; no invitation-revoke HTTP)
- `evidence/handoffs/TASK-P2-123b.md` (tip `1d64954e`; pickup-person binding)
- Backend code/tests verified read-only: `pickupPersonBinding.ts`, `rf5Eligibility.ts`, `dismissalService.confirmPhysicalHandoff` / `authorizeRelease`, `guardianService.decideInvitation`, `delegationService.assertDelegationEligible` / `assertCreateReplayEligible`, `releaseAvailability.assertCachedReleaseUsable`

---

## Per-item summary

### 1. Revoke-delegation neutral 404
- Added opaque **404 `NOT_FOUND`** to `revokeDelegation` responses (description + example).
- Matches as-built Backend P2-123c RF-5 E2 (`assertDelegationEligible` → opaque 404 for ineligible creator / unknown / malformed UUID).
- `getDelegation` description updated the same way (E1).

### 2. `AUTHORIZATION_INVALID` conditions (as built)
- **Verification** (`recordDriverVerification`): when `driverPersonId` matches a recorded party's resolved id but that party fails `recordedPickupEligible` → **403 `AUTHORIZATION_INVALID`** ("No committed release authorization for this dismissal and visit") before insert; nothing written. Else no match → 422 `DRIVER_PERSON_MISMATCH`. Code: `assertDriverPersonBound` + `rf5AuthorizationInvalid`.
- **Confirm** (`confirmPhysicalHandoff`): inside the write transaction, when there is no visit on the dismissal or `recordedPickupEligible` fails for the target child → same **403 `AUTHORIZATION_INVALID`**. Nothing written.
- **Handoff** summary refreshed for Standard C1 + Enhanced committed-party paths (neutral message).

### 3. `driverPersonId` free-text prose replaced (P2-123b tip `1d64954e`)
- Schema + `recordDriverVerification` + handoff person_ref notes now say verification binds to **guardian user id** or **actual delegation id**.
- Mismatch → 422 `DRIVER_PERSON_MISMATCH`. No `authorized_driver` API.
- **PF-2 guardian-on-foot** and **Q-RF5-A/B**: noted only as pending Chandra, currently fail-closed. No invented policy.

### 4. Ungated by-id + verbatim-replay superseded
- P2-084a "still reachable / not gated by restriction / OPEN (Q2/Q3)" by-id prose marked **superseded** by P2-120a fail-closed (Q-RF5-A pending Chandra) on list/get/revoke.
- Older "replays … verbatim" without current-authority recheck marked **superseded** on authorizeHandoff / confirm (Q-RF5-B; `assertCachedReleaseUsable` as built P2-123c).

### 5. Approve lazy-sweep placement (P2-123a)
- Approve 409 prose: school-wide `expireOpenInvitations` now described as running **inside the write transaction** after prechecks.
- **`INVITATION_NOT_ACCEPTED` writes nothing** (including no unrelated overdue-invitation mutation).
- Deny keeps pre-check sweep. Q5 check marked as built (not "Backend must add").

### 6. Invitation-revoke HTTP — OPEN gap (do NOT add a route)
- Confirmed: no invitation-revoke HTTP operation in OpenAPI; Backend P2-123a tests revoke via conditional DB writer to existing `revoked` terminal state.
- **OPEN** in this handoff and `docs/architecture/ARCHITECTURE_STATUS.md`.
- **Recommendation (one line):** schedule a future Architect+Backend task for a school_admin/guardian-scoped `POST /invitations/{id}/revoke` mirroring deny's concurrency / CAS model; do not invent the route here.

### 7. Standard per-child + RF-5 E1–E18 prose
- C1 handoff prose: as built by P2-123c via `recordedPickupEligible` (no ID/QR); cites `TASK-P2-123c.md` E1–E18 mapping and inventory `@ ac6fc9a5`.
- QR validate RF-5 note: Q-RF5-A/B remain OPEN pending Chandra, fail-closed as built by P2-123c; E1–E18 cite 123c handoff.

---

## Constraints observed
- No behaviour / roles / error-semantics change.
- Q-RF5-A/B and PF-2 guardian-on-foot: pending Chandra; currently fail-closed only.
- Contract tests target: **253 passed, 0 failed**.
- Untracked `evidence/test-runs/2026-10-15-p2-083a-coord` left alone.

## Files touched
- `packages/contracts/openapi/openapi.yaml`
- `packages/contracts/scripts/validate-schemas.mjs`
- `docs/architecture/ARCHITECTURE_STATUS.md`
- `evidence/handoffs/TASK-P2-120c.md` (this file)

## Could not / did not verify
- Did not re-run Backend product suites (out of Architect scope); AUTHORIZATION_INVALID / binding / lazy-sweep claims are from read-only inspection of merged main sources named above.
- Exact cloud-api line numbers move with the tip; behaviour descriptions are authoritative over stale `:N` refs removed from refresh prose.
- Independent Security PASS for NF-14 / RF-5 still required (not claimed closed here).
