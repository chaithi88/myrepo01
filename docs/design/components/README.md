# Shared component specs

**Owner:** RG Design  
**Task:** TASK-W1-013  
**Brand:** RideGuard Kit / Safelane Master Reference v4.0 — D03 theme accepted  
**Tokens:** `@rideguard/ui` (`packages/ui` — CSS `--rg-*`, `tokens.ts`, `tokens.json`)  
**Data:** Synthetic / fictional only in examples.

## Logo (product chrome)

| Asset | Status |
|-------|--------|
| `packages/ui/assets/rideguard-kit-logo.png` (also `.jpeg`) | **Official raster** — use in RCC / Teacher / Parent chrome. |
| `packages/ui/assets/rideguard-kit-mark-from-slide.png` | **Superseded** slide-crop interim mark — do not use for new chrome. |
| Vector SVG | **Not supplied.** Do **not** invent SVG from the 3D render. Prefer official SVG later if provided. |

## Specs in this folder

| Component | File | Surfaces |
|-----------|------|----------|
| RCC KPI cards | [rcc-kpi-cards.md](./rcc-kpi-cards.md) | RCC Live dark-navy chrome |
| Status chips | [status-chips.md](./status-chips.md) | Shared — screen, action, authz, delegate, parent, mode |
| Teacher staging columns | [teacher-staging-columns.md](./teacher-staging-columns.md) | TeacherView + classroom signage PREPARE / READY / NEXT BATCH |
| Parent alert banner | [parent-alert-banner.md](./parent-alert-banner.md) | ParentView Today (teal success + other severities) |

These specs **bind existing named states** from screen matrices and `@rideguard/ui` (`SCREEN_STATES`, `ACTION_LIFECYCLE`, `modeVisuals`). They do not invent product states, modes, or pickup-bay UI.

Screen matrices remain the behavior contract:

- [RCC Live](../screens/rcc-live.md)
- [Teacher classroom staging](../screens/teacher-classroom-staging.md)
- [Handoff confirmation](../screens/handoff-confirmation.md)
- [Enhanced verification](../screens/enhanced-verification.md)
- [Delegate QR](../screens/delegate-qr.md)
- [ParentView Today](../screens/parentview-today.md)

## Product boundaries (do not invent)

- Exactly **Standard Mode** and **Enhanced Security Mode**. Roles ≠ modes.
- No pickup-bay assignment UI (PRD-004).
- Staging is not handoff; vehicle match is not driver identity; validated QR is not consumption.
- Synthetic data only. No student names in document titles or unauthenticated surfaces.
