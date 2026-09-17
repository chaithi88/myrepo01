# Design tokens

**Package:** `@rideguard/ui` (`packages/ui`)  
**Revision:** TASK-W1-002 / 0.0.1  
**Brand:** TEMPORARY — D03 unresolved

## Files

| Path | Use |
|------|-----|
| `packages/ui/src/tokens.css` | CSS custom properties (`--rg-*`) |
| `packages/ui/src/tokens.ts` | Typed exports for apps |
| `packages/ui/src/tokens.json` | Tooling / audits |

## Semantic groups

1. **Brand (temporary)** — primary/secondary/accent; labeled temporary wordmark class `.rg-temp-wordmark`.
2. **Surface / text / border** — calm school-technology baseline; operational density preferred over decorative chrome.
3. **Mode** — `standard` vs `enhanced` badge colors; always show **text label** (mode must remain visible without color alone — specs/07).
4. **Screen state** — `normal`, `stale`, `error`, `denied`, `offline`, `loading`.
5. **Action lifecycle** — `pending`, `committed`, `failed`, `physical` (distinct from each other — specs/07–08).
6. **Signal** — requested vs observed match/mismatch (RCC must not write signal state directly).
7. **A11y / layout** — min touch target 2.75rem (44px); focus ring; reduced-motion zeroes duration; RCC compact at 1280px.

## Contrast and non-color cues

- Pair every status chip with **icon + text**.
- Do not encode mode, denial, or offline with color alone.
- Check contrast for text on state backgrounds before shipping UI chrome (acceptance: specs/07, specs/10).

## What tokens deliberately omit

- Official logo SVG/path (blocked on D03).
- Pickup-bay layout tokens (forbidden — PRD-004).
- Live school brand colors or real campus photography.

## Consumption example

```ts
import { tokens, screenStateVisuals, OPERATING_MODES } from "@rideguard/ui";

const stale = screenStateVisuals.stale;
// Use stale.label + stale.icon + colors; never color alone.
void OPERATING_MODES; // ["standard", "enhanced"] only
void tokens.layout.noPickupBayUi; // true
```
