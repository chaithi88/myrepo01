# Screen states — Parent create-delegation wizard

**Surface:** ParentView (responsive parent web first; native Expo parity later) → **Create / manage temporary delegated pickup** (wizard previously deferred from W1-005)  
**Specs:** `09_ParentView_and_Delegate_Web.md` (Delegation screens), `01_Product_Requirements.md` (PRD-003/006/007/008/010), `05` QR concepts as referenced by [delegate-qr.md](./delegate-qr.md)  
**Modes:** Meaningful when the dismissal session is **Enhanced Security Mode** (delegation QR validation). Standard sessions must not invent QR verification theater. ParentView does **not** switch school mode. Exactly two modes — no third.  
**Roles:** **Parent / guardian** creating grants for **authorized children** — **not** a mode. Delegate visitor uses [delegate-qr.md](./delegate-qr.md). Staff validate on TeacherView ([enhanced-verification.md](./enhanced-verification.md)).  
**Related:** [parentview-today.md](./parentview-today.md) (Today summary chips must not contradict this wizard); [parent-delegation-lifecycle.md](./parent-delegation-lifecycle.md) (P2-020b pending/failed/expired/revoked/completed vocabulary); [parent-vehicles-drivers.md](./parent-vehicles-drivers.md) (lasting drivers ≠ temporary delegate).  
**Data:** Synthetic / fictional only. No live QR secrets in screenshots/docs. Minimize cross-family exposure.

## Modes ≠ roles (do not conflate)

| Concept | UI rule |
|---------|---------|
| Enhanced Security Mode | Delegation QR path is in scope; show mode as informational school/session context. |
| Standard Mode | Do not present a fake “verified QR identity” flow; if product blocks create, use honest unavailable/denied — not a third mode. |
| Parent / guardian role | Creates/tracks/revokes grants for own authorized children. |
| Temporary delegate | Unauthenticated mobile web pass — separate surface. |

## Product boundaries

| Allowed | Forbidden |
|---------|-----------|
| Create request → choose child/date/window → identify delegate → review policy → submit → track approval → resend within limits → revoke → final outcome | Hiding a failed child grant behind one overall success badge |
| SMS `queued` / `delivered` / `failed` as **delivery** status | Treating SMS delivery as acceptance or identity verification |
| `revocation-pending` vs `revocation-confirmed` (esp. offline) | Claiming pickup was prevented after a committed release (show committed + alert school) |
| Per-child eligibility; grouped invitation OK | Embedding live QR secrets in Parent screenshots |
| Terminal names aligned with delegate web | Pickup-bay UI; inventing SVG logo; real tokens in docs |

Shared screen-state vocabulary: `normal` · `stale` · `error` · `denied` · `offline` · `loading`.

Delegation **domain status** vocabulary (align W1-005 Today + delegate-qr — do not invent):

| Family | Names / meanings |
|--------|------------------|
| Authz lifecycle (specs/03) | `proposed` · `pending_guardian_approval` · `pending_school_approval` · `active` · `revoked` · `expired` · `consumed` |
| SMS delivery | `queued` · `delivered` · `failed` (≠ acceptance) |
| Revocation | `revocation-pending` · `revocation-confirmed` |
| Delegate QR outcomes | `expired` · `revoked` · `consumed` · `wrong-window` · `unavailable` · `already-in-progress` |
| Parent shorthand (P2-020b) | `pending` / `failed` / `expired` / `revoked` / `completed` → map via [parent-delegation-lifecycle.md](./parent-delegation-lifecycle.md); `completed` display ≡ contract `consumed` |

---

## Layout baseline (mobile-first wizard)

1. Chrome: guardian, school switcher, official logo `packages/ui/assets/rideguard-kit-logo.png`. Brand navy `#001C49`, teal `#008B8B`, accent `#00A86B`. Optional informational **Enhanced Security Mode** badge (text + icon).  
2. Stepper (mobile vertical OK): **Children** → **Date / window** → **Delegate contact** → **Review policy** → **Submit** → **Track / resend / revoke**.  
3. Multi-child: checklist with **per-child** grant status after submit — never one green “all clear”.  
4. Track panel: approval chips, SMS delivery chips, active window, revoke confirm. Deep link opens delegate web for the **delegate** — Parent does not embed live QR.  
5. Demo footer: “Fictional — synthetic demo data”.

**Fictional sample:** “Harborview Elementary (synthetic) · Enhanced Security Mode · Delegate: Morgan Lee (demo) · Children: Jordan Quinn (active), Riley Quinn (pending_school_approval) · SMS delivered — Fictional”.

---

## Shared screen-state matrix

### 1. Normal

| Aspect | Requirement |
|--------|-------------|
| Meaning | Authenticated guardian; Enhanced (or policy-allowed) context; can create/track grants; connectivity OK. |
| Presentation | Wizard steps + track panel with per-child chips. |
| Behavior | Submit creates grants independently per selected child. Resend within limits only. Revoke requires confirm; show pending vs confirmed. |
| Tokens | `screenState.normal`. |
| Privacy | Own authorized children only; minimize delegate PII in chrome titles. |

### 2. Stale

| Aspect | Requirement |
|--------|-------------|
| Trigger | Missed approval, SMS status, consumption, or revoke; long backgrounded session on track step. |
| Presentation | Stale banner: “Delegation status may be out of date” + **Refresh**. Soft-disable revoke/resend until refresh. |
| Behavior | Refresh reconstructs committed state. If refresh shows committed release after revoke attempt, show **committed** outcome — do not claim pickup was prevented (specs/09). |
| Tokens | `screenState.stale`. |

### 3. Error

| Aspect | Requirement |
|--------|-------------|
| Trigger | 5xx/timeout on create/resend/revoke; SMS adapter failure surfaced as delivery `failed`. |
| Presentation | Error + Retry for mutations; SMS **failed** is delivery copy — not identity verification failure theater. |
| Behavior | Idempotent retry; never echo SMS link tokens or QR secrets in error text. |
| Tokens | `screenState.error`. |

### 4. Denied

| Aspect | Requirement |
|--------|-------------|
| Trigger | No relationship; Standard session / policy blocks create; wrong-school; revoked guardian access; restricted visibility. |
| Presentation | Denied / unavailable — honest “not available for this school session” when Standard blocks Enhanced-only create. |
| Behavior | Do not invent a workaround third mode. Do not reveal arbitrary student existence. |
| Tokens | `screenState.denied`. |

### 5. Offline

| Aspect | Requirement |
|--------|-------------|
| Trigger | Connectivity loss during create or revoke. |
| Presentation | Offline banner; last-known grant chips labeled with time if shown. |
| Behavior | Distinguish **revocation-pending** vs **revocation-confirmed**. Do not queue blind create/revoke replay. On reconnect, revalidate before treating chips as authoritative (PRD-010). Do not mint local “authorized” success (D07 unresolved). |
| Tokens | `screenState.offline`. |

### 6. Loading

| Aspect | Requirement |
|--------|-------------|
| Trigger | Step hydrate; post-submit track poll; school switch; resend in flight. |
| Presentation | Skeletons / “Updating…” on track chips; stepper identity stable. |
| Behavior | Do not flash all-success or denied while loading. Reduced-motion safe; polls must not steal focus. |
| Tokens | `screenState.loading`. |

---

## Wizard step–specific states (spec 09 — do not invent beyond)

### A. Choose child / date / window

| Aspect | Requirement |
|--------|-------------|
| Meaning | Scope grant to student, school, date, pickup window (PRD-007). |
| Presentation | Multi-select children with independent eligibility hints; school-local TZ for window. |
| Behavior | One failed eligibility must remain visible if others succeed later. |

### B. Identify delegate + review policy

| Aspect | Requirement |
|--------|-------------|
| Meaning | Capture delegate contact; show school policy summary placeholders (pending school-owner approval — do not invent legal policy). |
| Presentation | Policy review step required before submit; confirm understanding control. |
| Behavior | No fabricated “background-checked by RideGuard” claims. |

### C. Submit → pending approvals

| Aspect | Requirement |
|--------|-------------|
| Meaning | Grant enters `proposed` / `pending_guardian_approval` / `pending_school_approval` as server returns. |
| Presentation | Per-child approval tracking chips. |
| Behavior | Grouped invitation may list several children; eligibility remains **per child**. |

### D. SMS delivery tracking

| Aspect | Requirement |
|--------|-------------|
| Meaning | Adapter reports `queued` / `delivered` / `failed`. |
| Presentation | Delivery chips distinct from acceptance/authz chips (text + icon). |
| Behavior | `delivered` ≠ delegate accepted or verified. Resend within limits only. |

### E. Active grant + resend

| Aspect | Requirement |
|--------|-------------|
| Meaning | Grant `active` within window; delegate uses mobile web QR. |
| Presentation | Active window; link “Delegate opens SMS pass” — Parent does not show live QR secret. |
| Behavior | Align terminal outcomes with [delegate-qr.md](./delegate-qr.md). |

### F. Revoke (pending vs confirmed)

| Aspect | Requirement |
|--------|-------------|
| Meaning | Guardian revokes before/during window. |
| Presentation | Confirm dialog; then `revocation-pending` until server confirms → `revocation-confirmed` / `revoked`. |
| Behavior | Especially honest under connectivity loss (specs/09). Race with committed release → show committed + school alert path — never false “prevented”. |

### G. Final / terminal outcomes

| Aspect | Requirement |
|--------|-------------|
| Meaning | `expired` / `revoked` / `consumed` / `wrong-window` / `unavailable` / `already-in-progress` as applicable. |
| Presentation | Per-child terminal chips consistent with delegate web and Enhanced staff chips. |
| Behavior | Multi-child: mixed terminals allowed; no single success badge hiding failure. |

### H. Standard session / create unavailable

| Aspect | Requirement |
|--------|-------------|
| Meaning | School session is Standard or policy disables temporary delegation create. |
| Presentation | Denied/unavailable family — not a fake QR wizard. |
| Behavior | Do not invent High Security or other third mode. |

---

## Developer handoff notes

- **P2-020b:** Lifecycle shorthand + L1–L10 coverage in [parent-delegation-lifecycle.md](./parent-delegation-lifecycle.md) — implement pending/failed/expired/revoked/completed(`consumed`), not create-happy-path only.

- This closes the W1-005 deferred **delegation-create** wizard matrix. Today summary and this wizard **must not contradict**.  
- Acceptance: multi-child mixed eligibility, failed SMS, resend limits, revoke racing release, offline pending vs confirmed, forwarded QR handled on delegate web (not Parent), Standard unavailable.  
- Brand Kit + official raster; no SVG invention; no pickup-bay UI; synthetic only; no live QR secrets in docs.  
- State-by-state contract for developers — not one ideal screenshot.
