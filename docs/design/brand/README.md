# RideGuard Kit brand pack

**Source:** Safelane Technologies Master Reference Document · Version 4.0 · May 2026 (confidential slides provided 2026-09-17).  
**Company:** Safelane Technologies · Austin, Texas · safelanetechnologies.com  
**Product:** RideGuard Kit

## Palette (locked for UI)

| Token | Hex | Use |
|-------|-----|-----|
| Navy primary | `#001C49` | Headers, RCC chrome, primary buttons, footer |
| Teal secondary | `#008B8B` | Kit accents, links, Enhanced badges, focus ring |
| Green accent | `#00A86B` | Success / checkmarks / physical confirm |
| Canvas | `#F4F7FA` | App background |
| Surface | `#FFFFFF` | Cards |

Modes remain **Standard** and **Enhanced Security** only. Roles ≠ modes. No pickup-bay UI.

## Reference slides

| File | Content |
|------|---------|
| `references/01-why-rideguard-comparison.png` | Competitive differentiation + brand chrome |
| `references/02-system-architecture.png` | Detection → Edge → Indoor → Cloud |
| `references/03-components-overview.png` | RCC / ParentView / TeacherView mockups |
| `references/04-components-ui-detail.png` | Detailed UI layouts |
| `references/05-deployment-roadmap.png` | Rollout, KPIs, roadmap |
| `references/06-how-rideguard-works.png` | Closed-loop dismissal steps |

## Assets

- **Official logo (raster):** `packages/ui/assets/rideguard-kit-logo.png` (+ `.jpeg`) — supplied by Chandra 2026-09-17.
- Slide-crop interim mark (superseded for product chrome): `packages/ui/assets/rideguard-kit-mark-from-slide.png`.
- Prefer SVG later if a vector master is provided; do not invent SVG from the 3D render.
- Typed/CSS tokens: `@rideguard/ui` (`tokens.ts`, `tokens.css`, `tokens.json`).

## Decision

**D03** UI theme and product naming accepted from this pack. Legal entity wording for contracts/website still follow Safelane Technologies; vector logo cleanup is a follow-on if a cleaner SVG is supplied.
