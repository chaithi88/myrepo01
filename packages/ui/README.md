# @rideguard/ui

Shared **design tokens** for RideGuard operational apps and (later) marketing surfaces.

## Status

- **Readiness:** specified / implemented as tokens + docs (TASK-W1-002 / RG-005).
- **Brand:** RideGuard Kit / Safelane Master Reference v4.0 — **D03 theme accepted** (navy `#001C49`, teal `#008B8B`, accent `#00A86B`). Official logo raster: `assets/rideguard-kit-logo.png` (slide-crop mark superseded). Official vector SVG welcome when supplied — do not invent SVG.
- **Not included yet:** React components, storybook, or production screenshots.

## What developers should use

| Asset | Purpose |
|-------|---------|
| `src/tokens.css` | CSS custom properties for web apps |
| `src/tokens.ts` / `@rideguard/ui` | Typed token map for JS/TS |
| `src/tokens.json` | Machine-readable mirror for tooling |
| `docs/design/` | State-by-state screen requirements |
| `docs/design/components/` | Shared component specs (W1-013) |
| `assets/rideguard-kit-logo.png` | Official logo raster for product chrome |

Import CSS in an app:

```css
@import "@rideguard/ui/tokens.css";
```

Or:

```ts
import { tokens, screenStates } from "@rideguard/ui";
```

## Product rules reflected in tokens

- Exactly **Standard** and **Enhanced Security** modes (PRD-001). Classroom vs pickup staff are **roles**, not modes.
- Status must not rely on color alone (text + icon).
- No pickup-bay UI (PRD-004).
- Synthetic / fictional sample data only in demos and prototypes.

## Ownership

Owned by **RG Design**. Coordinate before editing outside `packages/ui` and `docs/design`.


## Brand

RideGuard Kit / Safelane — navy `#001C49`, teal `#008B8B`, accent `#00A86B`. See `docs/design/brand/`.
