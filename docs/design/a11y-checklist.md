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

## Marketing / website (later — specs/10)

- [ ] Semantic landmarks; keyboard forms; reduced-motion alternatives.
- [ ] Legal pages marked for counsel review until approved.
