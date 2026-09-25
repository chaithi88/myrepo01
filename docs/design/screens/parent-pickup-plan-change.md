# Screen states — Parent pickup-plan change

**Surface:** ParentView (responsive parent web first; native Expo parity later) → **Pickup plan change** (request / review status for an authorized child’s daily method)  
**Specs:** `09_ParentView_and_Delegate_Web.md` (Daily plan and status), `01_Product_Requirements.md` (PRD-006/009/010), `03` authz concepts as referenced by Today  
**Modes:** School session may be **Standard** or **Enhanced Security** (server-pinned). ParentView does **not** switch mode. Enhanced may add copy that delegation/driver rules still apply after a method change — never invent a third mode.  
**Roles:** **Parent / guardian** for **authorized children only** — **not** a mode. Temporary delegate cannot change plans (delegate uses [delegate-qr.md](./delegate-qr.md)).  
**Related:** [parentview-today.md](./parentview-today.md) (cutoff / school-review chips on Today must match this matrix); [parent-pickup-plan-view.md](./parent-pickup-plan-view.md) (P2-020b view gap-fill); [parent-create-delegation.md](./parent-create-delegation.md) when method involves delegated pickup.  
**Data:** Synthetic / fictional only. No schoolwide queue, other families’ vehicles, or precise indoor movement theater.

## Modes ≠ roles (do not conflate)

| Concept | UI rule |
|---------|---------|
| Standard / Enhanced Security Mode | Informational when it affects whether a method change also needs Enhanced delegation later. Not a parent toggle. |
| Parent / guardian role | May request changes only for linked/authorized children within policy. |
| Temporary delegate | Cannot mutate pickup plans. |
| Separated households | Different change permissions; one guardian’s request never silently changes another’s child. |

## Product boundaries

| Allowed | Forbidden |
|---------|-----------|
| Per-child school date/TZ, current method, requested-change status, school cutoffs | Silently mutating the active dismissal workflow after cutoff |
| Within-cutoff apply per policy; outside cutoff → **school review** | Client-side “force apply” that pretends school accepted |
| Broad method labels (car / bus / walker / other / delegated as product allows) | Pickup-bay assignment UI; inventing bay or lane assignment for parents |
| Self-report arrival as **request / supporting signal** (Today) — distinct from plan change | Treating plan change as sensor observation or authorization proof |
| Synthetic demo families only | Real student PII; other families’ vehicles |

Shared screen-state vocabulary: `normal` · `stale` · `error` · `denied` · `offline` · `loading`.

Parent plan-change **domain status** vocabulary (align with W1-005 Today — do not invent):

| Family | Names / meanings |
|--------|------------------|
| Plan change | `within-cutoff` · `cutoff-passed-school-review` (outside cutoff → school review, never silent live-workflow change) |
| Request lifecycle | Draft → submitted → applied (within cutoff) **or** in school review → approved/rejected by school; cancelled by guardian when policy allows |
| Broad pickup status | Expected / in progress / completed / held / other-method — **read-only** context on this screen; do not invent queue position |
| School date/TZ | School IANA TZ — no silent browser-TZ substitution |

---

## Layout baseline (mobile-first)

1. Account chrome: guardian identity, school switcher when multi-school, official logo `packages/ui/assets/rideguard-kit-logo.png`. Brand: navy `#001C49`, teal `#008B8B`, accent `#00A86B`.  
2. Header: child permitted display name, school-local **date + timezone**, current method.  
3. Change form: target method, effective date/window if product allows, cutoff countdown / cutoff time in school TZ.  
4. Status panel: `within-cutoff` vs `cutoff-passed-school-review`; submitted request chip; school decision when present.  
5. Actions: Submit / Cancel request / Refresh. Primary touch targets ≥ 44×44 CSS px.  
6. Privacy footer on demos: “Fictional — synthetic demo data”.

**Fictional sample:** “Harborview Elementary (synthetic) · Thu Sep 17, 2026 · America/Chicago · Jordan Quinn — change car → walker · cutoff 1:30 PM CT — Fictional demo”.

---

## Shared screen-state matrix

### 1. Normal

| Aspect | Requirement |
|--------|-------------|
| Meaning | Authenticated guardian; authorized child; connectivity OK; cutoff and current plan known. |
| Presentation | Form + cutoff awareness + clear outcome path (apply vs school review). |
| Behavior | Within cutoff: submit applies per policy. Outside cutoff: submit creates **school review** request — UI must say so before and after submit. Never imply silent change to active dismissal. |
| Tokens | `screenState.normal`. |
| Multi-child | Open change for **one** child at a time or show independent cards — never one success that hides a sibling failure. |

### 2. Stale

| Aspect | Requirement |
|--------|-------------|
| Trigger | Client missed school decision, cutoff flip, or method already changed elsewhere; long backgrounded session. |
| Presentation | Stale banner: “Plan status may be out of date” + **Refresh**. Soft-disable Submit until refresh. |
| Behavior | Refresh reconstructs committed server state; must not replay mutation. If refresh shows already-applied or already-in-review, show **committed** outcome. |
| Tokens | `screenState.stale`. |

### 3. Error

| Aspect | Requirement |
|--------|-------------|
| Trigger | 5xx/timeout on hydrate or submit; unknown request outcome. |
| Presentation | Error with Retry; keep draft locally only as non-authoritative until server ack. |
| Behavior | Retry with same idempotency/request ID. Never echo tokens in error text. Do not claim school applied the change on timeout. |
| Tokens | `screenState.error`. |

### 4. Denied

| Aspect | Requirement |
|--------|-------------|
| Trigger | No relationship to student; restricted visibility forbids method changes; wrong-school scope; revoked guardian access; school policy forbids this method. |
| Presentation | Denied / unavailable panel — not an empty form that looks editable. |
| Behavior | Do not show another household’s children or vehicles. |
| Tokens | `screenState.denied`. |

### 5. Offline

| Aspect | Requirement |
|--------|-------------|
| Trigger | Parent device loses connectivity. |
| Presentation | Offline banner; last-known plan + cutoff labeled with time if shown. |
| Behavior | Queueing plan-change for blind replay is unsafe — show pending only until server outcome known. On reconnect, revalidate before treating applied/review chips as authoritative (PRD-010). |
| Tokens | `screenState.offline`. |
| Note | **D07** unresolved for staff/edge; Parent must not invent a local “applied” badge while offline. |

### 6. Loading

| Aspect | Requirement |
|--------|-------------|
| Trigger | First hydrate; school switch; pull-to-refresh; post-submit reconcile. |
| Presentation | Skeletons for form + status; date/TZ header stable if known. |
| Behavior | Do not flash within-cutoff vs school-review incorrectly while loading. Honor `prefers-reduced-motion`. |
| Tokens | `screenState.loading`. |
| Focus | Live updates must not steal focus. |

---

## Parent plan-change–specific states (spec 09)

### A. Within cutoff

| Aspect | Requirement |
|--------|-------------|
| Meaning | Request can apply under school policy before cutoff (`within-cutoff`). |
| Presentation | Show cutoff time (school TZ); primary CTA “Request change” / “Apply change” per product copy — outcome still server-committed. |
| Behavior | Success returns applied status consistent with Today chips. |

### B. Cutoff passed — school review

| Aspect | Requirement |
|--------|-------------|
| Meaning | Guardian requests after cutoff (`cutoff-passed-school-review`). |
| Presentation | Clear cutoff time; warn severity; status chip **in school review**, not silently applied. |
| Behavior | Must not mutate active dismissal workflow client-side. Align with Today section C. |

### C. School approved / rejected decision

| Aspect | Requirement |
|--------|-------------|
| Meaning | School completed review of an outside-cutoff (or policy) request. |
| Presentation | Decision chip + effective method; link back to Today. |
| Behavior | Rejection leaves prior method authoritative; do not leave UI in ambiguous “maybe applied”. |

### D. Concurrent / overlapping change

| Aspect | Requirement |
|--------|-------------|
| Meaning | Another guardian or school already changed today’s method; or duplicate submit. |
| Presentation | After refresh, show committed plan; soft conflict copy — not two competing “applied” badges. |
| Behavior | Idempotent submit; reconcile to server. |

### E. Method involves Enhanced delegation

| Aspect | Requirement |
|--------|-------------|
| Meaning | Target method requires temporary delegate under Enhanced session. |
| Presentation | Informational note pointing to create-delegation; do not claim QR identity verification here. |
| Behavior | Plan change and delegation grants are separate workflows — eligibility remains per child (PRD-008). |

### F. Empty day / no plan context

| Aspect | Requirement |
|--------|-------------|
| Meaning | No pickup planned for this school-local date (Today empty-day). |
| Presentation | Explicit empty — change may still set a future/default preference if product allows, but must not imply school is “down”. |
| Behavior | Distinguish from loading and from denied. |

---

## Developer handoff notes

- **P2-020b:** Read-only / status **view** states (V1–V12) live in [parent-pickup-plan-view.md](./parent-pickup-plan-view.md) — implement view + change, not change-only.

- Acceptance: within-cutoff apply, outside-cutoff school review, stale after school decision, offline pending, multi-school wrong-school deny, sibling independence.  
- Today summary chips must not contradict this matrix.  
- Brand Kit colors + official raster logo; no invented SVG; no pickup-bay UI; synthetic data only.  
- Docs-first contract for developers — not one ideal screenshot.
