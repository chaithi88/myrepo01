# Component — RCC KPI cards (dark navy chrome)

**Surface:** RideGuard Control Center → Live workspace header/metrics row  
**Specs:** `07_RCC_Application.md`, PRD-002/004/006/010; screen matrix [rcc-live.md](../screens/rcc-live.md)  
**Brand chrome:** official raster `packages/ui/assets/rideguard-kit-logo.png`  
**Modes:** Standard and Enhanced (session-pinned; text + badge — not color alone)  
**Forbidden:** Decorative charts in the active dismissal workspace; pickup-bay assignment UI; inventing SVG from the 3D render  
**Data:** Synthetic / fictional only.

## Purpose

Give RCC operators a compact, glanceable row of **committed operational counts** on dark navy chrome during live dismissal. KPI cards summarize session-scoped facts (students ready, pickups completed, dismissal progress) without replacing lane queues, batch cards, or requested-vs-observed signal state.

KPI cards are **readouts**, not command surfaces. High-impact actions remain on queue/batch cards with pending → committed | failed (+ physical when applicable).

## Anatomy

Hosted in **dark navy chrome** (RCC dashboard shell from Master Reference slides):

```
┌─ RCC chrome (inverse navy) ─────────────────────────────────────────┐
│ [official logo]  RideGuard CONTROL CENTER     school · session · TZ │
│ Mode badge (text) · local/cloud connectivity · health · operator    │
│                                                                     │
│  ┌─ KPI card ─┐  ┌─ KPI card ─┐  ┌─ KPI card ─┐                     │
│  │ LABEL      │  │ LABEL      │  │ LABEL      │                     │
│  │   242      │  │   512      │  │   68%      │                     │
│  │ helper     │  │ helper     │  │ helper     │                     │
│  └────────────┘  └────────────┘  └────────────┘                     │
│  (lane queues / batch cards continue below — not this component)    │
└─────────────────────────────────────────────────────────────────────┘
```

Each KPI card:

| Region | Content |
|--------|---------|
| Label | Short uppercase or small-caps caption (e.g. `STUDENTS READY`). |
| Value | Large tabular number or percent. Text, not an image. |
| Helper | Optional unit, time window, or “as of” timestamp. Hidden when it would add noise. |
| State chip | Optional shared [status chip](./status-chips.md) when the metric itself is stale / error / denied / offline / loading. |
| Progress (optional) | Dismissal-progress KPI may include a determinate bar **plus** the percent text. Not a decorative chart. |

**Logo in chrome:** use `packages/ui/assets/rideguard-kit-logo.png`. Provide `alt="RideGuard Kit"`. The slide-crop `packages/ui/assets/rideguard-kit-mark-from-slide.png` is **superseded** for product chrome. Do **not** invent SVG.

**Not part of this component:** lane `ACTIVE` badges (those are [status chips](./status-chips.md) on queue cards); weather widgets; exception lists.

## Token bindings

| Part | Token / CSS |
|------|-------------|
| Chrome background | `--rg-color-bg-inverse` / `--rg-color-brand-primary` `#001C49` |
| Chrome text | `--rg-color-text-inverse` `#F8F9F9`; on-primary `#FFFFFF` |
| Card surface | `--rg-color-bg-surface` `#FFFFFF` |
| Card radius | `--rg-radius-md` / `--rg-radius-lg` |
| Label | `--rg-color-text-muted` `#6C7A89`; `tokens.typography.size.xs`–`sm` |
| Value | `--rg-color-text-primary` `#001C49`; `size.2xl`–`3xl`; tabular nums |
| Helper | `--rg-color-text-secondary` `#3D4A5C` |
| Focus ring (Refresh / card if interactive) | `--rg-color-focus-ring` / `--rg-color-border-focus` `#008B8B` |
| Mode badge | `modeVisuals.standard` / `modeVisuals.enhanced` |
| Screen-state overlay | `screenStateVisuals.*` / `--rg-color-state-*-*` |
| Progress fill | `--rg-color-brand-secondary` `#008B8B` or `--rg-color-brand-accent` `#00A86B` (success of session, not identity) |
| Progress track | `--rg-color-bg-subtle` `#E8EEF6` |
| Compact layout | `tokens.layout.rccCompactMinWidth` `1280px` |
| Touch | `--rg-touch-min` `2.75rem` (44×44 CSS px) |

No new color tokens are required. Do not add pickup-bay layout tokens.

## Variants

| Variant | When | Notes |
|---------|------|-------|
| Count | Students ready, pickups today, remaining, holds | Integer from committed records only. |
| Percent | Dismissal progress | Determinate 0–100; always expose the number. |
| Compact | 1280px / tablet landscape | Three cards in one row; value may step down one type size; labels must remain readable. |
| With state chip | Metric freshness/authority is not `normal` | Chip uses shared vocabulary; value stays visible when last-known is safe. |

Default Live set (from brand slides — **synthetic** numbers only): Students ready · Pickups today · Dismissal progress. Schools may hide a card they do not compute; do **not** invent a fourth “bay occupancy” KPI.

## States

KPI row follows the same six screen states as RCC Live. Live updates **do not steal focus**.

### 1. Normal

| Aspect | Requirement |
|--------|-------------|
| Meaning | Connectivity healthy; counts from committed session records. |
| Presentation | White cards on navy chrome; values current; no stale chip. |
| Behavior | Counts tick as events commit. Do not interpolate or animate through unverified numbers. |
| Tokens | `screenState.normal`. |

### 2. Stale

| Aspect | Requirement |
|--------|-------------|
| Meaning | Client etag/version older than server; idle tablet; reconnect gap. |
| Presentation | Shared **Stale** chip on the row or each affected card: “View may be out of date” + **Refresh**. Values muted/reduced opacity — **not hidden**. Optional helper: last successful sync time. |
| Behavior | Soft-disable treating KPIs as commit prerequisites. Refresh reconstructs committed state; must not replay a mutation. |
| Tokens | `screenState.stale`. |

### 3. Error

| Aspect | Requirement |
|--------|-------------|
| Meaning | Hydrate/metric request 5xx, timeout, unexpected payload. |
| Presentation | Error chip “Couldn’t complete · Retry”. Keep last known committed values when safe; otherwise em dash `—` with accessible name “Unavailable”. |
| Behavior | Retry same request id. Error copy must not dump student PII. |
| Tokens | `screenState.error`. |

### 4. Denied

| Aspect | Requirement |
|--------|-------------|
| Meaning | Operator lacks school/session scope for a metric. |
| Presentation | Denied chip “Not authorized”. Do **not** show `0` as if the school has no students. |
| Behavior | Backend remains authority; UI cannot bypass. |
| Tokens | `screenState.denied`. |

### 5. Offline

| Aspect | Requirement |
|--------|-------------|
| Meaning | Local and/or cloud connectivity lost. |
| Presentation | Offline chip; last-known snapshot labeled “Last updated …”. |
| Behavior | Do not imply live counts. Do not queue release/signal commands for automatic replay (PRD-010). |
| Tokens | `screenState.offline`. |

### 6. Loading

| Aspect | Requirement |
|--------|-------------|
| Meaning | Initial Live hydrate or session open. |
| Presentation | Skeleton blocks for **values** (`--rg-color-bg-subtle`); labels visible if already known. Header mode still visible if known. |
| Behavior | Do **not** flash `0` or “no vehicles” as truth while loading. |
| Tokens | `screenState.loading`. |

## Accessibility

- Keyboard: if the card or Refresh is interactive, it is reachable; focus ring teal `#008B8B`. Focus returns to Refresh after a refresh dialog/action. Live count updates do **not** move focus.
- Contrast: navy `#001C49` on white cards; inverse text `#F8F9F9` on navy chrome. Check label muted `#6C7A89` on white (large caption ok; if it fails, use `--rg-color-text-secondary`).
- Touch: Refresh and any KPI action ≥ 44×44 CSS px (`--rg-touch-min`).
- Status: freshness uses **text + icon**, not color alone (shared chips).
- Progress: `role="progressbar"` (or equivalent) with `aria-valuenow` / `aria-valuemin` / `aria-valuemax` **and** visible percent text.
- Reduced motion: no pulsing glow, no count-up animation; skeletons static when `prefers-reduced-motion: reduce`. Token durations → 0.
- Privacy: student names never appear in KPI labels, document title, or unauthenticated surfaces.

## Do / Don’t

**Do**

- Bind counts to **committed** records only (remaining-student list rule).
- Place the official logo in navy chrome: `packages/ui/assets/rideguard-kit-logo.png`.
- Keep requested vs observed signal **off** this component (batch/lane cards).
- Label demos “Fictional — synthetic demo data”.

**Don’t**

- Don’t use the superseded slide-crop mark for new chrome.
- Don’t invent an SVG logo or redraw the 3D shield.
- Don’t add decorative charts, sparklines, or weather as required Live KPIs.
- Don’t add pickup-bay occupancy, bay maps, or bay fields.
- Don’t treat a recognized-vehicle count as “authorized drivers”.
- Don’t steal focus when counts update.
- Don’t show `0` while loading or when denied.

## Synthetic example copy

Fictional — synthetic demo data. School: Lincoln Elementary (synthetic). Session 2026-09-17 · Standard Mode · Connected.

| Label | Value | Helper |
|-------|-------|--------|
| STUDENTS READY | 12 | Committed classroom ready |
| PICKUPS TODAY | 9 | Physical handoff completed |
| DISMISSAL PROGRESS | 64% | 9 of 14 expected |

Stale helper: “Last updated 3:12 PM CT · View may be out of date”.  
Offline helper: “Last known snapshot · 3:04 PM CT”.  
Denied: “Not authorized for this school’s metrics”.

## Developer notes

- Implement the **six states**, not only the brand-slide happy path (242 / 512 / 68% on Riverside Elementary are marketing fiction — do not copy as live data).
- Coordinate values with RG RCC / cloud-api; design owns tokens + this spec.
- Lane `ACTIVE` badges and queue cards are separate (see [status-chips.md](./status-chips.md) and [rcc-live.md](../screens/rcc-live.md)).
