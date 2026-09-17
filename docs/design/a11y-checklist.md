# Accessibility acceptance checklist (design → implement)

Derived from specs/07, specs/08, specs/10. Developers verify in implementation; design reviews screenshots against these checks.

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

## Marketing / website (later — specs/10)

- [ ] Semantic landmarks; keyboard forms; reduced-motion alternatives.
- [ ] Legal pages marked for counsel review until approved.
