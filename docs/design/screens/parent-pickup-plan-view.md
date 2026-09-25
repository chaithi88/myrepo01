# Screen states — Parent pickup-plan **view** (gap-fill supplement)

**Surface:** ParentView → **Pickup plan view** (read-only / status detail for an authorized child’s daily method) plus pointers into change  
**Task:** TASK-P2-020b (Stream A support for RG Parent completion) — **additive** to [parent-pickup-plan-change.md](./parent-pickup-plan-change.md); does **not** rewrite W1-005 Today or P2-003 change matrix  
**Specs:** `09_ParentView_and_Delegate_Web.md` (Daily plan and status), PRD-006/009/010  
**Modes:** Standard / Enhanced only (server-pinned). ParentView does **not** switch mode.  
**Roles:** Parent / guardian — **not** a mode. Temporary delegate cannot view/change another household’s plan.  
**Related:** [parentview-today.md](./parentview-today.md) (Today cards); [parent-pickup-plan-change.md](./parent-pickup-plan-change.md) (mutate); [parent-create-delegation.md](./parent-create-delegation.md) / [parent-delegation-lifecycle.md](./parent-delegation-lifecycle.md) when method is delegated.  
**Data:** Synthetic / fictional only. **noPickupBayUi.** Brand Kit: navy `#001C49`, teal `#008B8B`, accent `#00A86B`; logo `packages/ui/assets/rideguard-kit-logo.png`. Do not invent SVG.

## Why this supplement exists

P2-003 shipped a strong **change** matrix. Parent implementers still need **view** coverage so “open plan” is not only the happy change form:

- Read-only current plan when change is unavailable or not intended  
- Status of an **in-flight** change while viewing  
- Empty / no-plan / pending-link contexts when opened from Today  
- Sibling-independent view cards  

Reuse shared screen states: `normal` · `stale` · `error` · `denied` · `offline` · `loading`.

Plan-change domain vocabulary (unchanged — do not invent):

| Family | Names |
|--------|-------|
| Plan change | `within-cutoff` · `cutoff-passed-school-review` |
| Request lifecycle | draft → submitted → applied **or** in school review → school approved/rejected; cancelled by guardian when policy allows |
| Broad pickup status (read-only context) | expected / in progress / completed / held / other-method — **not** queue position |

---

## Layout baseline (view — mobile-first)

1. Chrome: guardian, school switcher, official logo.  
2. Header: child permitted name, school-local **date + TZ**, current method (authoritative).  
3. Status panel: cutoff awareness; any open change-request chip; school decision when present.  
4. Actions: **Change plan** (only when policy allows) · Refresh · Back to Today. Primary targets ≥ 44×44 CSS px.  
5. Demo footer: “Fictional — synthetic demo data”.

**Fictional sample:** “Harborview Elementary (synthetic) · Thu Sep 17, 2026 · America/Chicago · Jordan Quinn — method: car · cutoff 1:30 PM CT — Fictional demo”.

---

## Shared screen-state matrix (view)

| State | View requirement |
|-------|------------------|
| **normal** | Show authoritative method + cutoff + any open request status. Change CTA only when allowed. |
| **stale** | Banner “Plan status may be out of date” + Refresh; soft-disable Change until refresh. |
| **error** | Error + Retry; keep last safe method label when possible — do not invent a method. |
| **denied** | No relationship / wrong-school / revoked / restricted — unavailable panel, not an editable form. |
| **offline** | Offline banner; last-known method labeled with time; never claim a pending change “applied” locally (D07 unresolved; PRD-010). |
| **loading** | Skeletons; do not flash empty-day or within-cutoff incorrectly. |

---

## View-specific states (gap-fill — implement all)

### V1. Current plan — no open change

| Aspect | Requirement |
|--------|-------------|
| Meaning | Authorized child has today’s method; no outstanding change request. |
| Presentation | Method + cutoff + broad status (read-only). Optional Change CTA when `within-cutoff` or outside-cutoff school-review path exists. |
| Behavior | Opening view must not start a draft mutation. Align chips with Today. |

### V2. Change unavailable (policy / locked)

| Aspect | Requirement |
|--------|-------------|
| Meaning | School policy or relationship forbids method changes for this guardian/child/date. |
| Presentation | Read-only plan; Change hidden or disabled with honest reason — **not** a broken form. |
| Behavior | Distinct from denied (no access) and from empty-day. |

### V3. Open request — within-cutoff pending apply

| Aspect | Requirement |
|--------|-------------|
| Meaning | Guardian submitted a change still reconciling / applying under cutoff. |
| Presentation | Chip: submitted / applying; prior method remains labeled until server commits applied. |
| Behavior | Refresh reconciles; no double-submit. Hand off mutate details to change matrix. |

### V4. Open request — `cutoff-passed-school-review`

| Aspect | Requirement |
|--------|-------------|
| Meaning | Outside-cutoff request awaits school. |
| Presentation | Warn chip **in school review**; cutoff time in school TZ; current method still authoritative. |
| Behavior | Must not imply silent live-workflow mutation. Match Today section C + change matrix B. |

### V5. School decision visible (approved / rejected)

| Aspect | Requirement |
|--------|-------------|
| Meaning | School completed review. |
| Presentation | Decision chip + effective method; link to Today. Rejection keeps prior method authoritative — no ambiguous “maybe applied”. |
| Behavior | After approve, view shows new method as current. |

### V6. Cancelled by guardian (when policy allows)

| Aspect | Requirement |
|--------|-------------|
| Meaning | Guardian cancelled an open review/apply request. |
| Presentation | Transient confirmation; return to V1 with prior method. |
| Behavior | Idempotent cancel; stale race → show committed server outcome. |

### V7. Empty day / no plan for date

| Aspect | Requirement |
|--------|-------------|
| Meaning | Linked child, no pickup plan for this school-local date. |
| Presentation | Explicit empty — **not** error, **not** denied. Optional path to preferences if product allows. |
| Behavior | Distinguish from loading and from pending-link. |

### V8. Pending school approval / no linked child

| Aspect | Requirement |
|--------|-------------|
| Meaning | Relationship still `pending-school-approval` or no approved links. |
| Presentation | Pending/empty-links — **not** a fake plan. |
| Behavior | Hand off to [parent-onboarding.md](./parent-onboarding.md); never unlock plan from surname/email/phone alone. |

### V9. Method involves Enhanced delegation

| Aspect | Requirement |
|--------|-------------|
| Meaning | Current or target method is temporary delegated pickup under Enhanced. |
| Presentation | Informational note + link to delegation status/create; **no** live QR secrets; **no** pickup-bay UI. |
| Behavior | Plan view and delegation grants are separate — per-child eligibility (PRD-008). |

### V10. Multi-child / sibling independence

| Aspect | Requirement |
|--------|-------------|
| Meaning | Guardian views one child; siblings may differ. |
| Presentation | One child per view instance (or independent cards). Never one green “all clear” hiding a sibling failure. |
| Behavior | Changing/viewing one child never mutates another by inference. |

### V11. Concurrent change elsewhere

| Aspect | Requirement |
|--------|-------------|
| Meaning | Another guardian or school already changed today’s method; or duplicate submit. |
| Presentation | After refresh, committed plan only — not two competing “applied” badges. |
| Behavior | Soft conflict copy; reconcile to server (change matrix D). |

### V12. Broad arrival context on view

| Aspect | Requirement |
|--------|-------------|
| Meaning | School shares coarse pickup progress for this child. |
| Presentation | Broad labels only — no lane/queue index, no other families’ vehicles. |
| Behavior | Parent self-report (if shown) is request/signal — visually distinct from school-observed status. |

---

## Mapping: view → change entry

| View situation | Change entry |
|----------------|--------------|
| V1 + `within-cutoff` | Open change form (change matrix A) |
| V1 + past cutoff | Open change with school-review warning (change matrix B) |
| V2 locked | No entry |
| V4 / V5 | Change may be blocked until decision settles — show status first |
| V9 Enhanced delegated | May deep-link create/track delegation after/beside method change |

---

## Developer handoff notes

- Implement **view** states V1–V12 **and** reuse P2-003 change matrix for mutations — do not ship change-only happy path.  
- Today summary chips must not contradict this view or the change matrix.  
- Brand Kit + official raster; no SVG invention; noPickupBayUi; synthetic only.  
- State-by-state contract — not one ideal screenshot.
