# Parent delegation lifecycle — vocabulary & state coverage (gap-fill)

**Surface:** ParentView → create / track / expire / revoke temporary delegated pickup (Enhanced)  
**Task:** TASK-P2-020b — **additive** vocabulary + missing-state fill for RG Parent. Does **not** rewrite [parent-create-delegation.md](./parent-create-delegation.md) or W1-005 Today.  
**Specs / contracts:** `09_ParentView_and_Delegate_Web.md`; OpenAPI `Delegation.state`; specs/03 authz lifecycle; [delegate-qr.md](./delegate-qr.md) terminals  
**Modes:** Enhanced is the meaningful create path. Standard → honest unavailable/denied — **not** a third mode. ParentView does **not** switch school mode.  
**Roles:** Parent / guardian creates and tracks; temporary delegate uses delegate web — **not** Parent chrome.  
**Related:** [parent-create-delegation.md](./parent-create-delegation.md) (wizard steps); [parentview-today.md](./parentview-today.md) (Today chips); [status-chips.md](../components/status-chips.md); [parent-vehicles-drivers.md](./parent-vehicles-drivers.md) (lasting drivers ≠ temporary delegate).  
**Data:** Synthetic only. No live QR / SMS secrets in docs or screenshots. Brand Kit: navy `#001C49`, teal `#008B8B`, accent `#00A86B`; logo `packages/ui/assets/rideguard-kit-logo.png`. **noPickupBayUi.** Do not invent SVG.

---

## Clear vocabulary table (Parent implementer shorthand → contract)

Parent completion Stream A may speak in short lifecycle words. Map them to **existing** contract / design keys — **do not invent** a parallel enum.

| Parent shorthand | Contract / design keys (source of truth) | Parent UI meaning | Chip / copy notes |
|------------------|------------------------------------------|-------------------|-------------------|
| **pending** | Authz: `proposed` · `pending_guardian_approval` · `pending_school_approval`. Create: submit in-flight until server ack. SMS: `queued` (delivery only). Revoke: `revocation-pending` when connectivity/outcome unknown. | Grant or mutation not yet terminal; waiting on school/guardian/server/SMS adapter. | Never one “Pending” label for both authz and revoke — pair text: “School approval needed”, “Guardian approval needed”, “Revocation pending”, “Message queued”. |
| **failed** | **Not** an OpenAPI `Delegation.state` value. Use for: create/mutate **error** (5xx/timeout/validation); per-child **eligibility deny**; SMS `failed`. | Something did not succeed; retry or correct — not “revoked” and not “expired”. | SMS failed ≠ identity failure. Eligibility failed on one child must stay visible when siblings succeed (PRD-008). |
| **expired** | `expired` (OpenAPI / specs/03). Align delegate web `expired`. | Window ended without successful consume. | Distinct from revoked and from consumed. |
| **revoked** | `revoked`. UI also tracks `revocation-pending` → `revocation-confirmed` before treating revoke as authoritative. | Guardian (or school policy) cancelled the grant. | Offline: show pending vs confirmed honestly. Race with committed release → show **committed** + school alert — never false “pickup prevented” (specs/09). |
| **completed** | Map to contract `consumed` (grant used for pickup). Optional Today **broad pickup** `completed` is a **different** family (child pickup progress) — do not overload one chip. | Delegation finished successfully through consumption / handoff path. | Parent may label chip “Completed” / “Used” but logs/API keep `consumed`. Align with [delegate-qr.md](./delegate-qr.md) `consumed`. |

### Mid-lifecycle (required — not optional)

| Name | Key | Meaning |
|------|-----|---------|
| **active** | `active` | Approvals complete; within window; delegate may present pass. Not “completed”. |
| Delegate QR terminals (read-only on Parent track) | `wrong-window` · `unavailable` · `already-in-progress` | Align with delegate web; Parent track shows outcome chips without embedding live QR. |

### SMS delivery (orthogonal — never authz)

| Key | Meaning |
|-----|---------|
| `queued` · `delivered` · `failed` | Adapter delivery only. **delivered ≠ accepted ≠ verified**. |

### Create-flow UI phases (wizard — not extra authz enums)

| Phase | Meaning |
|-------|---------|
| draft | Local wizard before submit — non-authoritative |
| validating | Client/server eligibility check per child |
| submitting | Mutation in flight (idempotent request id) |
| tracking | Server returned grant(s); show per-child authz + SMS chips |
| terminal | Per-child `expired` / `revoked` / `consumed` / failed-create / Standard unavailable |

---

## Lifecycle coverage matrix (implement all)

Shared screen states still apply on create + track: `normal` · `stale` · `error` · `denied` · `offline` · `loading` (see create-delegation matrix).

### L1. Create — happy path to pending

| Aspect | Requirement |
|--------|-------------|
| Meaning | Guardian completes Children → Date/window → Delegate → Policy → Submit. |
| Presentation | After ack, per-child chips in **pending** family (`proposed` / `pending_*_approval` as server returns). |
| Behavior | Grouped invite OK; eligibility **per child**. No live QR on Parent. |

### L2. Create — failed

| Aspect | Requirement |
|--------|-------------|
| Meaning | Validation, 5xx/timeout, or policy reject on create. |
| Presentation | **failed** copy + Retry; keep draft non-authoritative. Never echo tokens. |
| Behavior | Idempotent retry. Partial multi-child: show which children failed vs pending/active. |

### L3. Pending approvals (guardian / school)

| Aspect | Requirement |
|--------|-------------|
| Meaning | `pending_guardian_approval` and/or `pending_school_approval`. |
| Presentation | Distinct chips (text + icon). |
| Behavior | Poll/refresh; do not invent auto-approve ETA. Stale soft-disables revoke/resend until refresh. |

### L4. SMS pending / failed / delivered

| Aspect | Requirement |
|--------|-------------|
| Meaning | Delivery pipeline while or after approvals. |
| Presentation | Delivery chips separate from authz chips. |
| Behavior | Resend within limits only. `failed` is delivery — offer resend, not “identity failed”. |

### L5. Active (in window)

| Aspect | Requirement |
|--------|-------------|
| Meaning | `active` within school-local window. |
| Presentation | Active window + “Delegate opens SMS pass” — no live QR secret on Parent. |
| Behavior | Deep link is for delegate surface. Parent track stays status-only. |

### L6. Expired

| Aspect | Requirement |
|--------|-------------|
| Meaning | `expired`. |
| Presentation | Terminal chip; create-new path if policy allows. |
| Behavior | Do not cache an active-looking chip after expiry. |

### L7. Revoke — pending → confirmed / revoked

| Aspect | Requirement |
|--------|-------------|
| Meaning | Guardian revokes; server may return `revocation-pending` then `revocation-confirmed` / `revoked`; or `already_committed` / `pending_unknown` (OpenAPI revoke response). |
| Presentation | Confirm dialog; then pending vs confirmed chips. |
| Behavior | Offline honesty. If refresh shows committed release after revoke attempt → committed + school alert — never “prevented”. |

### L8. Completed (consumed)

| Aspect | Requirement |
|--------|-------------|
| Meaning | `consumed` — grant used. Parent shorthand **completed**. |
| Presentation | Terminal “Completed” / “Used” chip keyed to `consumed`. |
| Behavior | Distinct from broad Today pickup `completed` if both shown — label families separately. |

### L9. Standard / create unavailable

| Aspect | Requirement |
|--------|-------------|
| Meaning | Session Standard or policy blocks temporary delegation. |
| Presentation | Denied/unavailable — not a fake QR wizard. |
| Behavior | No third mode. |

### L10. Mixed multi-child outcomes

| Aspect | Requirement |
|--------|-------------|
| Meaning | Siblings differ: e.g. one `consumed`, one `pending_school_approval`, one create **failed**. |
| Presentation | Per-child chips only — never one green “all clear”. |
| Behavior | PRD-008 acceptance. |

---

## Today summary alignment

Today delegation chips must use the same keys/shorthand mapping. Do not show SMS `delivered` as acceptance or `consumed` as mere “active”. See [parentview-today.md](./parentview-today.md) § D.

---

## Developer handoff notes

- Ship create + track UI that can render **pending / failed / expired / revoked / completed(`consumed`)** plus **active** and SMS delivery — state-by-state, not one ideal screenshot.  
- Prefer OpenAPI `Delegation.state` in code; map display labels via this table.  
- Reuse P2-003 wizard steps; this doc fills vocabulary + lifecycle gaps only.  
- Brand Kit + raster logo; synthetic only; noPickupBayUi; no invented SVG; D07 unresolved — no local “authorized” while offline.
