# Design tokens

**Package:** `@rideguard/ui` (`packages/ui`)  
**Revision:** brand pack v0.1.0 (Master Reference v4.0)  
**Brand:** RideGuard Kit / Safelane Technologies — theme accepted (D03)

## Files

| Path | Use |
|------|-----|
| `packages/ui/src/tokens.css` | CSS custom properties (`--rg-*`) |
| `packages/ui/src/tokens.ts` | Typed exports for apps |
| `packages/ui/src/tokens.json` | Tooling / audits |
| `docs/design/brand/` | Slide references + brand README |

## Semantic groups

1. **Brand** — navy primary `#001C49`, teal secondary `#008B8B`, green accent `#00A86B`.
2. **Surface / text / border** — light canvas, navy text, teal links/focus.
3. **Mode** — `standard` (navy) vs `enhanced` (teal); always show **text label**.
4. **Screen state** — `normal`, `stale`, `error`, `denied`, `offline`, `loading`.
5. **Action lifecycle** — `pending`, `committed`, `failed`, `physical`.
6. **Signal** — requested vs observed match/mismatch.
7. **A11y / layout** — min touch 2.75rem; RCC compact at 1280px; `noPickupBayUi`.

## UI direction from brand slides

- RCC: dark navy chrome, KPI cards, lane ACTIVE teal badges.
- ParentView: teal success banners, card actions, mobile bottom nav.
- TeacherView / signage: PREPARE (teal) / READY (blue) / NEXT BATCH (navy) columns.

## Logo assets (chrome)

| Path | Status |
|------|--------|
| `packages/ui/assets/rideguard-kit-logo.png` (+ `.jpeg`) | **Official raster** for product chrome |
| `packages/ui/assets/rideguard-kit-mark-from-slide.png` | Superseded slide-crop — do not use for new chrome |
| Vector SVG | Not supplied — do **not** invent from the 3D render |

## What tokens still omit

- Official vector SVG logo path (raster official logo is present; SVG still welcome).
- Pickup-bay layout tokens (forbidden — PRD-004).
- Live school photography as product chrome.
- Dedicated READY-column blue beyond existing `--rg-color-severity-info` / `--rg-color-signal-requested` `#4A6FA5` (component specs bind that token; no new hex required for W1-013).
