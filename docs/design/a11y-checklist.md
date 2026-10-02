# Accessibility acceptance checklist (design → implement)

Derived from specs/07, specs/08, specs/09, specs/10. Developers verify in implementation; design reviews screenshots against these checks.

## Global

- [ ] Keyboard can perform essential actions on each critical screen.
- [ ] Focus returns to the initiating control after dialogs close.
- [ ] Live updates do **not** steal focus.
- [ ] Touch targets ≥ 44×44 CSS px (`--rg-touch-target-min`).
- [ ] Status uses text + icon (and optionally color); not color alone.
- [ ] Mode badge readable without color alone.
- [ ] `prefers-reduced-motion` honored (token durations go to 0).
- [ ] Contrast checked for primary text on canvas and on each state background.
- [ ] Student names absent from document title / unauthenticated surfaces.

## RCC Live (specs/07)

- [ ] Disabled controls explain missing prerequisite.
- [ ] High-impact actions show target batch/student prominently.
- [ ] Requested signal state shown separately from observed state.

## Teacher staging / handoff (specs/08)

- [ ] Acknowledgement and physical readiness are separate actions.
- [ ] Handoff has explicit student identity context + short confirmation.
- [ ] No bulk mark-collected control.
- [ ] Photos cleared on sign-out / kiosk timeout.

## Enhanced verification (specs/08)

- [ ] Authz chips (`pending` / `verified` / `expired` / `revoked` / `blocked`) use text + icon, not color alone.
- [ ] “Verification pending” never visually identical to “Release commit pending”.
- [ ] Verify / Scan reachable by keyboard; camera-denial error is announced with guidance.
- [ ] Classroom consequence-only view has no focusable fake Verify control for unauthorized roles.
- [ ] Sensitive restriction detail masked when staff only need “release blocked”.

## Delegate QR mobile web (specs/09)

- [ ] Terminal states (expired / revoked / consumed / wrong-window / unavailable / already-in-progress) readable without color alone.
- [ ] QR renew/loading does not steal focus; reduced-motion safe.
- [ ] Student names absent from document title on token-bearing pages.
- [ ] Offline / no-smartphone contact instructions keyboard-reachable; no requirement to “see” a QR that cannot be validated.
- [ ] Multi-child eligibility not collapsed into one success-only badge.


## ParentView Today (specs/09)

- [ ] Per-child cards keyboard-reachable; school switcher does not trap focus.
- [ ] Live/push status updates do **not** steal focus.
- [ ] Empty-day, pending-school-approval, and loading are visually and programmatically distinct.
- [ ] Cutoff / school-review status uses text + icon (not color alone).
- [ ] Delegation SMS queued/delivered/failed and revocation-pending vs confirmed are readable without color alone.
- [ ] Multi-child / carpool eligibility never collapsed into one success-only badge.
- [ ] Student names absent from document title and from unauthenticated notification previews.
- [ ] Offline banner + pending actions announced; reconnect refresh is keyboard-reachable.
- [ ] Touch targets ≥ 44×44 CSS px on primary Today actions (refresh, plan change, revoke confirm).



## Parent onboarding (specs/09) — TASK-P2-003

- [ ] Auth → relationship steps keyboard-reachable; focus returns after OTP/verify dialogs.
- [ ] Pending-school-approval, loading, and denied/expired-invite are visually and programmatically distinct.
- [ ] Invite terminal states avoid student-existence oracles; readable without color alone.
- [ ] Touch targets ≥ 44×44 CSS px on Accept / Refresh / Retry.
- [ ] Offline banner announced; reconnect refresh keyboard-reachable.
- [ ] Student names absent from document title on unauthenticated invite edges.

## Parent pickup-plan change (specs/09) — TASK-P2-003

- [ ] Cutoff time (school TZ) and within-cutoff vs school-review use text + icon (not color alone).
- [ ] Submit / Cancel / Refresh ≥ 44×44 CSS px; focus returns after confirm dialogs.
- [ ] Stale soft-disables Submit until refresh; live updates do not steal focus.
- [ ] Multi-child: never one success-only badge hiding a sibling failure.
- [ ] Offline pending plan-change announced; no local “applied” claim while offline.

## Parent vehicles & authorized drivers (specs/09) — TASK-P2-003

- [ ] Vehicle/tag and driver status chips use text + icon; lost/deactivated distinct from active.
- [ ] Enroll / deactivate / revoke / replace controls keyboard-reachable; ≥ 44×44 CSS px.
- [ ] Empty lists distinct from denied and loading.
- [ ] Per-student driver scope never collapsed into one success-only badge.
- [ ] Other families’ vehicles never shown; plates minimized in titles/analytics.

## Parent create-delegation wizard (specs/09) — TASK-P2-003

- [ ] Wizard steps keyboard-reachable; focus order follows Children → Window → Delegate → Policy → Submit → Track.
- [ ] Per-child grant chips; SMS queued/delivered/failed and revocation-pending vs confirmed readable without color alone.
- [ ] Resend / Revoke confirm ≥ 44×44 CSS px; focus returns after dialogs.
- [ ] Live/poll track updates do not steal focus; reduced-motion safe.
- [ ] Standard/unavailable denied state distinct from loading; no fake QR on Parent surface.
- [ ] Student names absent from document title; no live QR secrets in UI chrome.

## Parent settings (specs/09) — TASK-P2-003

- [ ] School switcher does not trap focus; switching announced.
- [ ] Notification permission status uses text + icon; privacy-aware preview rules visible.
- [ ] Sign-out confirm keyboard-reachable; focus returns appropriately after sign-out.
- [ ] History empty vs error vs loading distinct; no schoolwide queue history.
- [ ] Offline prefs pending announced; Refresh/Retry ≥ 44×44 CSS px.
- [ ] Student names absent from unauthenticated notification previews and document title.


## Parent gap-fill surfaces (specs/09) — TASK-P2-020b

### Pickup-plan view

- [ ] View states distinct from change form; Change CTA absent/disabled when locked without looking like a broken form.
- [ ] Within-cutoff vs school-review status uses text + icon; school TZ on cutoff.
- [ ] Open-request / school-decision / cancelled / empty-day / pending-link not confused with loading or denied.
- [ ] Multi-child: never one success-only badge hiding a sibling failure.
- [ ] Offline: no local “applied” claim; Refresh/Retry ≥ 44×44 CSS px.

### Delegation lifecycle (create / status / expiry / revoke)

- [ ] Shorthand chips pending/failed/expired/revoked/completed(`consumed`) use text + icon; failed ≠ revoked ≠ expired.
- [ ] SMS queued/delivered/failed visually and verbally distinct from authz pending/active.
- [ ] Revocation-pending vs confirmed announced; live polls do not steal focus.
- [ ] Multi-child mixed terminals never collapsed to one green “all clear”.
- [ ] Standard/unavailable denied distinct from loading; no live QR secrets on Parent.

### Onboarding beyond demo selector

- [ ] Local demo actor picker labeled “Local demo only” and not presented as product onboarding.
- [ ] Invite deep-link / auth-in-flight / link-request / school-rejected / first-run / zero-links states distinct.
- [ ] Auth success alone never shows a child roster; pending-school-approval honest.
- [ ] Recovery paths do not bypass relationship approval; no student-existence oracles.

## Shared components (TASK-W1-013)

### RCC KPI cards ([components/rcc-kpi-cards.md](./components/rcc-kpi-cards.md))

- [ ] KPI values are text (or `progressbar` + visible percent); not image-only.
- [ ] Stale/error/denied/offline/loading chips use text + icon; values not hidden when last-known is safe.
- [ ] Loading does not flash `0` as truth; denied does not show `0` as empty school.
- [ ] Refresh (if present) ≥ 44×44 CSS px; focus returns after refresh; live count ticks do not steal focus.
- [ ] Contrast: navy on white cards; inverse text on navy chrome; muted labels checked.
- [ ] `prefers-reduced-motion`: no count-up / pulse; static skeletons.
- [ ] Official logo in chrome uses `packages/ui/assets/rideguard-kit-logo.png` with meaningful `alt`; no invented SVG.

### Status chips ([components/status-chips.md](./components/status-chips.md))

- [ ] Every chip has visible text + icon (not color alone).
- [ ] Action “Release commit pending” never identical to authz “Verification pending”.
- [ ] Mode badge text readable without color (`Standard Mode` / `Enhanced Security Mode`).
- [ ] Multi-child / carpool: failed grant not hidden behind one success chip.
- [ ] Interactive chips (Refresh/Retry) meet touch min and teal focus ring; non-interactive chips not in tab order.
- [ ] Chip updates do not steal focus; polite live region only for must-know severity changes.
- [ ] Reduced motion: loading spinner becomes static “Updating…” glyph.

### Teacher PREPARE / READY / NEXT BATCH ([components/teacher-staging-columns.md](./components/teacher-staging-columns.md))

- [ ] Column identity is text (PREPARE / READY / NEXT BATCH) + color — not color alone.
- [ ] Acknowledge / Ready / Held (workspace) keyboard-reachable; ≥ 44×44 CSS px; focus returns after hold dialog.
- [ ] Signage has no focusable fake Acknowledge/Ready controls.
- [ ] Empty / denied / loading / held are visually and programmatically distinct.
- [ ] White text on teal/blue/navy headers meets contrast; names on white rows meet contrast.
- [ ] Live board updates do not steal focus; reduced-motion safe (no forced ticker).
- [ ] Photos cleared on sign-out / kiosk timeout; no full-school public photo grid.

### Parent alert banner ([components/parent-alert-banner.md](./components/parent-alert-banner.md))

- [ ] Success teal banner uses white text + icon; other severities use screen-state token pairs.
- [ ] Multi-child outcomes never collapsed into one success-only banner.
- [ ] Self-report arrival not styled as school success release.
- [ ] Stale / offline / error / denied banners include Refresh or Retry when actionable; ≥ 44×44 CSS px.
- [ ] Live/push banner updates do not steal focus; polite live region for warn/critical/denied/offline.
- [ ] Reduced motion: no sliding/pulsing entrance.
- [ ] Student names absent from document title / unauthenticated notification previews.


## RCC Exceptions (specs/07, 03) — TASK-P2-031

- [ ] Filters (severity, lane, age, owner, type) keyboard-reachable; empty-vs-no-matches distinct from loading/denied.
- [ ] Case list + detail + Resolve path keyboard-reachable; focus returns after resolve / secondary-review dialogs.
- [ ] Severity and case-status chips use text + icon (not color alone).
- [ ] **Resolution commit pending** verbally and visually distinct from authz “Verification pending” and Live “Release commit pending”.
- [ ] Sensitive restriction detail masked; “release blocked” + named owner readable without color alone.
- [ ] Stale soft-disables Resolve until refresh; conflict Reload ≥ 44×44 CSS px; live inserts do not steal focus.
- [ ] Offline: no queued resolution/release replay; Refresh/Retry ≥ 44×44 CSS px.
- [ ] Student names absent from document title; synthetic samples only.

## RCC Admin (specs/07, 01, 18) — TASK-P2-031

- [ ] Section nav + forms keyboard-reachable; focus returns after Activate / conflict dialogs.
- [ ] Mode badge for future vs live uses text + icon; live-session lock copy not color-alone.
- [ ] **Activation commit pending** distinct from release/resolution pending labels.
- [ ] Preview + activation time + revision id visible before commit.
- [ ] Denied / live-locked / empty / loading visually and programmatically distinct.
- [ ] Offline: no queued policy activation or custody edit replay; Refresh ≥ 44×44 CSS px.
- [ ] Custody restriction editors never unaudited; masked detail for unauthorized roles.
- [ ] Official logo in chrome uses `packages/ui/assets/rideguard-kit-logo.png` with meaningful `alt`; no invented SVG.
- [ ] Student names / secrets absent from Admin chrome titles and unauthenticated surfaces.

## Marketing / website (later — specs/10)

- [ ] Semantic landmarks; keyboard forms; reduced-motion alternatives.
- [ ] Legal pages marked for counsel review until approved.
