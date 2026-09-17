# Screen states — Delegate QR (mobile web)

**Surface:** Delegate mobile web (expiring SMS / deep link → minimal token-bearing page + renewable QR)  
**Specs:** `09_ParentView_and_Delegate_Web.md`, `05_Authorization_QR_and_Offline.md` concepts, PRD-003/006/010  
**Modes:** Meaningful when the dismissal session is **Enhanced Security Mode** (delegation QR validation). Do not invent a third security mode. Parent/delegate UX is not a staff “role mode”.  
**Roles:** Unauthenticated or lightly gated **delegate** visitor — not Parent account, not pickup staff. Staff scan/validate on TeacherView (see [enhanced-verification.md](./enhanced-verification.md), [handoff-confirmation.md](./handoff-confirmation.md)).  
**Data:** Synthetic / fictional only. **Minimize** student information until the approved access step. No ad/analytics scripts on token-bearing pages.

## Product boundaries

| Allowed | Forbidden |
|---------|-----------|
| School identity (synthetic in docs), permitted pickup date/window, verification instructions, renewable QR while eligible | Invented certifications (“background-checked”, “government ID verified by RideGuard”, etc.) |
| States: expired, revoked, consumed, wrong-window, unavailable, already-in-progress + shared six | Caching active QR pages in a service worker |
| Contact instructions when no smartphone/connectivity | Fabricated digital verification for offline delegates |
| Separate grants per child when several children | One overall success badge hiding a failed child grant |
| | Third-party ads/analytics on token-bearing pages |
| | Student names in document title / referer leakage of secrets |

Shared screen-state vocabulary with W1-002: `normal` · `stale` · `error` · `denied` · `offline` · `loading`.

Delegate grant / QR outcome vocabulary (spec 09) — use these **exact** names in UI copy keys and staff alignment:

`expired` · `revoked` · `consumed` · `wrong-window` · `unavailable` · `already-in-progress`

(Staff handoff docs may say “in-progress”; prefer **`already-in-progress`** as the canonical chip/key to match specs/09.)

---

## Layout baseline (eligible / normal)

Minimal page chrome:

1. School wordmark area — RideGuard Kit brand (D03 theme accepted); use interim raster mark until official vector SVG is supplied.  
2. Permitted pickup **date/window** (school timezone).  
3. Short verification instructions (“Show this QR to pickup staff”).  
4. Renewable QR while eligible (server-driven renew).  
5. Optional: minimal child label **only after** approved access step — before that, prefer window/school context without unnecessary student PII.

**Fictional sample:** “Harborview Elementary (synthetic) · Pickup window Thu Sep 17, 2026 · 3:00–3:40 PM CT · Fictional demo grant”.

Prevent accidental token leakage through referers, logs, screenshots guidance after expiry, and browser history where feasible (specs/09 acceptance: screenshot after expiry, forwarded QR).

---

## Shared screen-state matrix (as applicable)

### 1. Normal

| Aspect | Requirement |
|--------|-------------|
| Meaning | Link valid, grant eligible, within window, QR displayable/renewable. |
| Presentation | Live QR + window + instructions; calm operational layout; large QR for outdoor glare. |
| Behavior | Renew QR on interval/eligibility while page open; renew failures map to error/unavailable — do not keep a dead QR looking live. |
| Tokens | `screenState.normal`. |
| Multi-child | If page covers multiple grants, show **per-child** eligibility; never one green badge that hides a failure. |

### 2. Stale

| Aspect | Requirement |
|--------|-------------|
| Trigger | Page left open across grant mutation (revocation, window change, consumption elsewhere); client missed events. |
| Presentation | Stale banner: “This pass may be out of date” + **Refresh**. Dim QR until refresh. |
| Behavior | Refresh revalidates from server; do not replay a mutate. If refresh reveals revoked/consumed/expired, transition to that terminal state. |
| Tokens | `screenState.stale`. |

### 3. Error

| Aspect | Requirement |
|--------|-------------|
| Trigger | Network blip during renew; 5xx; malformed client recovery; deep-link parse failure after open. |
| Presentation | Error with Retry; do not show a fabricated QR. |
| Behavior | Retry uses safe revalidation; never echo raw token in error text. |
| Tokens | `screenState.error`. |

### 4. Denied

| Aspect | Requirement |
|--------|-------------|
| Trigger | Link/token not authorized for this visitor; policy rejects display; public endpoint must not reveal whether arbitrary student IDs exist. |
| Presentation | Generic denied/unavailable-style message — **no** “student X exists but you can’t see them” oracle. |
| Behavior | Same visual family as terminal grant states when appropriate; avoid enumeration. |
| Tokens | `screenState.denied`. |

### 5. Offline

| Aspect | Requirement |
|--------|-------------|
| Trigger | Delegate device loses connectivity while viewing QR. |
| Presentation | Offline banner; hide or clearly mark QR as **not trustworthy** for staff acceptance without server eligibility. |
| Behavior | Do not cache active QR via service worker. If no connectivity at all: show **contact instructions**; school staff uses approved **manual exception** — not a fabricated digital verification. |
| Tokens | `screenState.offline`. |

### 6. Loading

| Aspect | Requirement |
|--------|-------------|
| Trigger | First open of deep link; renew in flight; post-access hydrate of minimized child label. |
| Presentation | Skeleton for QR region; “Updating pass…” text; reduced-motion safe. |
| Behavior | Do not flash terminal empty/denied before load completes. |
| Tokens | `screenState.loading`. |

---

## Delegate grant / QR outcome matrix (spec 09)

These are first-class UI states — hand developers each row, not a single ideal QR screenshot.

### A. Expired

| Aspect | Requirement |
|--------|-------------|
| Meaning | Link or grant past expiry. |
| Presentation | “This pickup pass has expired.” No live QR. Optional: guidance to contact the guardian/school — **no** self-serve forge. |
| Staff alignment | Maps to Enhanced authz / handoff **expired** / invalid QR. |
| Acceptance | Screenshot after expiry must not still present a scannable live secret. |

### B. Revoked

| Aspect | Requirement |
|--------|-------------|
| Meaning | Guardian/school revoked the grant. |
| Presentation | “This pickup pass was revoked.” No live QR. |
| Behavior | Revocation pending (parent app) is a **different** surface; on delegate web show **confirmed** revocation from server. If revocation races an already-committed release, staff/parent flows show committed state — delegate page should not claim “prevented” after the fact. |
| Staff alignment | `revoked`. |

### C. Consumed

| Aspect | Requirement |
|--------|-------------|
| Meaning | One-time grant already used / consumed by successful validation path per policy. |
| Presentation | “This pickup pass was already used.” No renewable live QR. |
| Behavior | Two devices / forwarded QR: second presenter sees consumed or already-in-progress per server — UI must not mint a second secret client-side. |
| Staff alignment | `consumed`. |

### D. Wrong-window

| Aspect | Requirement |
|--------|-------------|
| Meaning | Current time (school TZ) outside permitted pickup window, or wrong dated session. |
| Presentation | “Not valid for this pickup window.” Show permitted window when policy allows; no live QR for out-of-window use. |
| Staff alignment | `wrong-window` (handoff denied prerequisite). |

### E. Unavailable

| Aspect | Requirement |
|--------|-------------|
| Meaning | Grant cannot be displayed (school policy, session not in Enhanced path, service disabled, or non-enumerating deny). |
| Presentation | Neutral “Pass unavailable” + contact instructions. |
| Behavior | Prefer unavailable/denied over leaking existence of students/grants. |
| Staff alignment | `unavailable`. |

### F. Already-in-progress

| Aspect | Requirement |
|--------|-------------|
| Meaning | Validation already in progress on another staff device or concurrent scan race. |
| Presentation | “Validation already in progress — see pickup staff.” Do not show a second competing “success” QR state. |
| Behavior | Poll/refresh to terminal consumed/verified/revoked as server decides; no client-side winner. |
| Staff alignment | `already-in-progress` (handoff-confirmation QR states). |

---

## Parent-create / SMS delivery (out of this page, but do not contradict)

ParentView owns create/revoke/resend. Delegate web must not imply:

- SMS **queued/delivered/failed** = acceptance or identity verification.  
- Revocation **pending** vs **confirmed** confusion on the token page (show server-confirmed only).

## Developer handoff notes

- Ship **state-by-state** acceptance: expired deep link, forwarded QR, screenshot after expiry, two devices same grant, revocation racing release, offline/no-smartphone contact path.  
- Public delegate endpoints must not reveal whether arbitrary student IDs exist.  
- Coordinate chip names with Enhanced verification / handoff staff UI.  
- Brand: RideGuard Kit / Safelane (D03 accepted); raster mark interim — do not invent an SVG logo. No pickup-bay UI. No apps/ changes in this design task.  
- Prototypes later; this matrix is the implementation contract for RG Parent / web.
