# Screen states — ParentView Today

**Surface:** ParentView (responsive parent web first; native Expo parity later) → **Today** daily pickup plan and status  
**Specs:** `09_ParentView_and_Delegate_Web.md`, `01_Product_Requirements.md` (PRD-006 family tasks; Parent/guardian role), `03_Domain_State_and_Workflows.md` (authorization / carpool concepts), PRD-008/010  
**Modes:** Session school mode may be **Standard** or **Enhanced Security** (server-pinned at dismissal). ParentView does **not** switch school security mode. Enhanced implies delegation QR / driver-auth consequences for pickup; Standard does not invent a third mode.  
**Roles:** **Parent / guardian** (and separated-household guardians with different permissions) — **not** a mode. Temporary delegate uses [delegate-qr.md](./delegate-qr.md), not this account surface. Staff roles use TeacherView/RCC — do not conflate.  
**Related:** [delegate-qr.md](./delegate-qr.md) (token-bearing pass page); parent **create-delegation** full flow is a follow-on matrix (out of scope here except status chips Today must not contradict).  
**Data:** Synthetic / fictional only. **Minimize** student data: broad arrival/pickup status for **authorized children only**; no schoolwide queue, other families’ vehicles, or precise unnecessary student movements (specs/09).

## Modes ≠ roles (do not conflate)

| Concept | UI rule |
|---------|---------|
| Standard / Enhanced Security Mode | School/session policy context only; show when it affects today’s plan (e.g. Enhanced delegation needed). Never a parent toggle that silently changes live dismissal. |
| Parent / guardian role | Sees only linked/authorized children and own relevant pickup records. |
| Temporary delegate | Separate unauthenticated (or lightly gated) web — not Parent Today. |
| Separated households / multi-school | Different permissions and school switchers; one child’s access never implies another’s (specs/09). |

## Product boundaries

| Allowed | Forbidden |
|---------|-----------|
| Per-child school date/timezone, pickup method, requested-change status, school cutoffs | Schoolwide queue, other families’ vehicles, precise indoor movement timelines |
| Broad arrival / pickup status for authorized children | Invented certifications or “GPS proves identity” claims |
| Delegation / carpool **status** relevant to today (pending, active, revoked, etc. per specs) | Hiding a failed child grant behind one overall success badge |
| Self-reported arrival as **request / supporting signal** | Treating parent self-report as trusted sensor observation or authorization proof |
| Empty / no-plan / pending-link states from onboarding & daily plan | Pickup-bay assignment UI; inventing a vector SVG logo (raster mark is interim) |
| Synthetic demo families only | Real student PII, credentials, QR secrets in docs/demos |

Shared screen-state vocabulary with W1-002: `normal` · `stale` · `error` · `denied` · `offline` · `loading` (`SCREEN_STATES` / `screenState.*`).

Parent Today **domain status** vocabulary (from specs/09 + authz concepts in specs/03 — use these names; do not invent product states):

| Family | Names / meanings |
|--------|------------------|
| Relationship / access | `pending-school-approval` (invitation/linking awaiting school); restricted visibility when policy limits what this guardian sees |
| Plan change | `within-cutoff` · `cutoff-passed-school-review` (outside cutoff → school review, never silent live-workflow change) |
| Broad pickup status (authorized child only) | Broad labels such as expected / in progress / completed / held or other-method — **no** schoolwide queue position |
| Delegation (Today summary) | Track approval · SMS `queued` / `delivered` / `failed` (≠ acceptance) · `revocation-pending` vs `revocation-confirmed` · final outcomes align with [delegate-qr.md](./delegate-qr.md) (`expired` / `revoked` / `consumed` / …) |
| Carpool (Today summary) | Pending guardian/school approvals; activated only when all required approvals complete; cancel/revoke per policy — **no** other household’s private details |
| Authorization lifecycle (reference) | `proposed` · `pending_guardian_approval` · `pending_school_approval` · `active` · `revoked` · `expired` · `consumed` (specs/03; delegation and carpool modeled separately) |

---

## Layout baseline (Today)

1. Account chrome: guardian identity, **school switcher** when multi-school (protect accidental wrong-school actions), support entry. RideGuard Kit brand (D03 theme accepted); raster mark interim until official SVG.  
2. **Today** header: school-local **date + timezone** (school IANA TZ — no silent browser-TZ substitution per config guidance).  
3. Per-child cards (authorized children only): display name (permitted), pickup method, change-request status, cutoff awareness, broad arrival/pickup status, today’s delegation/carpool chips when applicable.  
4. Actions in scope for Today: request plan change (respect cutoff), open delegation/carpool status detail, self-report arrival as **request** (clearly labeled), refresh. Full create-delegation wizard is related but documented separately later.  
5. Privacy footer cue on demos: “Fictional — synthetic demo data”.

**Fictional sample:** “Harborview Elementary (synthetic) · Thu Sep 17, 2026 · America/Chicago · Guardian: Avery Quinn (demo) · Children: Jordan Quinn, Riley Quinn — Fictional demo family”.

---

## Shared screen-state matrix

### 1. Normal

| Aspect | Requirement |
|--------|-------------|
| Meaning | Authenticated guardian; at least one authorized child with today’s plan (or explicit empty — see Parent-specific); connectivity OK; data current. |
| Presentation | Per-child cards with method, cutoffs, broad status, and any today-relevant delegation/carpool chips. Calm family layout (less dense than RCC). |
| Behavior | Plan changes within cutoff apply per policy; outside cutoff route to **school review** UI — never imply silent change to active dismissal. Self-report arrival posts as request/signal only. |
| Tokens | `screenState.normal`. |
| Privacy | Only this guardian’s authorized children; no other families’ vehicles or schoolwide queue. |
| Multi-child | Independent evaluation per child (siblings/carpool); never one green “all clear” that hides a failed grant (specs/09, PRD-008). |

### 2. Stale

| Aspect | Requirement |
|--------|-------------|
| Trigger | Client missed revocation, pickup completion, carpool approval, or plan change; etag/version older than server; long backgrounded mobile session. |
| Presentation | Stale banner: “Today’s plan may be out of date” + **Refresh**. Soft-disable consequential submits (revoke confirm, plan change) until refresh. |
| Behavior | Refresh reconstructs committed server state; must not replay a mutation. If refresh shows already-committed release after a revoke attempt, show **committed** outcome — do not claim pickup was prevented (specs/09). |
| Tokens | `screenState.stale`. |

### 3. Error

| Aspect | Requirement |
|--------|-------------|
| Trigger | 5xx/timeout on hydrate or mutate; push/SMS adapter failure surfaced as delivery status; unknown request outcome. |
| Presentation | Error with Retry; keep last safe child list when possible. SMS **failed** is delivery status copy — not identity verification failure theater. |
| Behavior | Retry with same idempotency/request ID where applicable. Never echo access tokens or QR secrets in error text. |
| Tokens | `screenState.error`. |

### 4. Denied

| Aspect | Requirement |
|--------|-------------|
| Trigger | Session lacks relationship to student; school rejected link; restricted visibility; wrong-school scope; revoked guardian access. |
| Presentation | Denied / unavailable panel. For public-ish edges, avoid oracles that reveal whether arbitrary student IDs exist (align with specs/09 acceptance). |
| Behavior | Do not show another household’s children. Account recovery must not bypass relationship approval (specs/09). |
| Tokens | `screenState.denied`. |

### 5. Offline

| Aspect | Requirement |
|--------|-------------|
| Trigger | Parent device loses connectivity. |
| Presentation | Offline banner; last-known Today snapshot labeled with time if shown. |
| Behavior | Queueing revoke/plan-change for blind replay is unsafe — show pending only until server outcome known; distinguish **revocation-pending** vs **revocation-confirmed** especially during connectivity loss (specs/09). On reconnect, revalidate before treating chips as authoritative. |
| Tokens | `screenState.offline`. |
| Note | **D07** (offline Enhanced freshness / online-authority policy) remains open for staff/edge; Parent Today still must not invent a weaker local “authorized” badge while offline. |

### 6. Loading

| Aspect | Requirement |
|--------|-------------|
| Trigger | First Today hydrate; school switch; pull-to-refresh; post-mutation reconcile. |
| Presentation | Skeletons for child cards; date/TZ header stable if already known. |
| Behavior | Do not flash empty-day or denied as truth while loading. Honor `prefers-reduced-motion`. |
| Tokens | `screenState.loading`. |
| Focus | Live/push updates must not steal focus. |

---

## ParentView-specific Today states (spec 09 — do not invent beyond)

These are first-class UI situations developers must design — not only the happy path.

### A. Empty day (no pickup plan for today)

| Aspect | Requirement |
|--------|-------------|
| Meaning | Guardian is linked, but no child has a pickup plan for this school-local date (non-dismissal day, method = other, or no session). |
| Presentation | Explicit empty state: “No pickup planned for today” (or equivalent) + link to history/preferences/support as product allows. **Not** an error. |
| Behavior | Do not imply school is “down”. Distinguish from loading and from zero linked children. |

### B. No linked children / pending school approval

| Aspect | Requirement |
|--------|-------------|
| Meaning | Account exists but relationship pending school approval, or no approved links yet. |
| Presentation | Pending-approval or empty-links state with honest “awaiting school review” copy — not a fake child roster. |
| Behavior | Matching surname/email/phone alone must never unlock student access (specs/09). |

### C. Cutoff passed — change needs school review

| Aspect | Requirement |
|--------|-------------|
| Meaning | Guardian requests a plan change after the school cutoff. |
| Presentation | Clear cutoff time (school TZ); status chip that request is **in school review**, not silently applied. |
| Behavior | Must not mutate the active dismissal workflow client-side. |

### D. Delegation status on Today (summary)

| Aspect | Requirement |
|--------|-------------|
| Meaning | Today involves a delegated pickup for one or more children. |
| Presentation | Per-child grant status: approval tracking; SMS queued/delivered/failed (**not** acceptance); active window; revocation-pending vs confirmed; terminal outcomes consistent with delegate web (`expired` / `revoked` / `consumed` / `wrong-window` / `unavailable` / `already-in-progress`). |
| Behavior | Grouped invitation may list several children, but eligibility is **per child**. Resend within limits only. Deep link opens [delegate-qr.md](./delegate-qr.md) for the delegate — Parent Today does not embed live QR secrets in screenshots. |
| Out of scope detail | Full create/review-policy wizard steps → follow-on “parent delegation-create” matrix; Today must not contradict it. |

### E. Carpool status on Today

| Aspect | Requirement |
|--------|-------------|
| Meaning | Child participates in a proposed or active carpool affecting today. |
| Presentation | Driver label (permitted), participating **own** students, schedule window, approval checklist for **this** guardian’s student; school approval when required. |
| Privacy | Show pending approvals **without** disclosing another household’s private details (specs/09). |
| Behavior | Activate only when every required guardian + school approval is complete. Cancellation/revocation per policy; never grant/revoke unrelated siblings by inference (specs/03, PRD-008). |

### F. Broad arrival / pickup progress (authorized child)

| Aspect | Requirement |
|--------|-------------|
| Meaning | School shares coarse status for the guardian’s child (e.g. expected → pickup in progress → completed / held / other method). |
| Presentation | Broad status only — **no** lane/queue index, **no** other families’ vehicles, **no** precise indoor tracking theater. |
| Behavior | Parent self-reported arrival remains a **request/supporting signal**, visually distinct from school-observed arrival. Completed pickup and revocation-racing-release follow specs/09 committed-state rules. |

### G. Multi-school / restricted visibility

| Aspect | Requirement |
|--------|-------------|
| Meaning | Guardian linked to multiple schools, or policy restricts fields for this relationship. |
| Presentation | Explicit school context on Today; restricted fields omitted or masked — not fabricated. |
| Behavior | Switching schools must not bleed child lists across tenants; acceptance includes “parent switching schools” (specs/09). |

---

## Developer handoff notes

- Ship **state-by-state** acceptance aligned with specs/09: two households with different permissions, parent switching schools, overlapping carpool requests, failed SMS, revocation racing release, notification duplicate, poor network / background-foreground, empty day vs loading.  
- Synthetic families only; label demos honestly. No student names in document titles / unauthenticated notification surfaces (copy-and-privacy).  
- Coordinate delegation terminal names with [delegate-qr.md](./delegate-qr.md) and Enhanced staff chips where parents see outcomes.  
- Brand: RideGuard Kit / Safelane (D03 accepted); raster mark interim — do not invent an SVG logo. **D07** unresolved — do not claim offline authority policy solved.  
- No pickup-bay UI. No apps/, tokens rewrite, or delivery/backlog edits in this design task.  
- Prototypes later; this matrix is the implementation contract for RG Parent Today.
