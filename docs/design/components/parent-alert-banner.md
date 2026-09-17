# Component — Parent alert banner

**Surface:** ParentView Today (responsive parent web first; native Expo parity later)  
**Specs:** `09_ParentView_and_Delegate_Web.md`, PRD-006/008/010; matrix [parentview-today.md](../screens/parentview-today.md)  
**Brand:** Master Reference ParentView “teal success” release banner  
**Logo chrome:** `packages/ui/assets/rideguard-kit-logo.png` (slide-crop mark superseded; do not invent SVG)  
**Modes:** School session may be Standard or Enhanced — ParentView does **not** toggle mode. Banner may mention Enhanced only when it affects today’s plan.  
**Roles:** Parent / guardian (authorized children only). Temporary delegate uses [delegate-qr.md](../screens/delegate-qr.md), not this banner.  
**Data:** Synthetic / fictional only. Broad arrival/pickup status only — no schoolwide queue or other families’ vehicles.

## Purpose

A high-visibility Today banner that tells a guardian the **current actionable status** for an authorized child (released for pickup, held, plan in school review, connectivity issues, etc.). Default brand treatment is **teal success** for positive release/in-progress pickup; other severities reuse existing screen-state / severity tokens.

The banner is **status + optional next step**, not a schoolwide feed. One banner must never collapse multiple children’s outcomes into a single success that hides a failure (PRD-008).

## Anatomy

```
┌─ ParentView chrome (logo · guardian · school switcher · date/TZ) ───────────┐
│                                                                             │
│  ┌─ alert banner ─────────────────────────────────────────────────────────┐ │
│  │ [icon]  Title (one child or explicit multi-child summary)              │ │
│  │         Supporting sentence (broad status only)                        │ │
│  │         Meta: school-local time · optional visit cue (not bay UI)      │ │
│  │         [Dismiss optional]  [Primary action ≥ 44px]                    │ │
│  └────────────────────────────────────────────────────────────────────────┘ │
│  Per-child cards continue below…                                            │
└─────────────────────────────────────────────────────────────────────────────┘
```

| Region | Content |
|--------|---------|
| Icon | Required (car / check / alert / cloud-off / etc.). Not color alone. |
| Title | Short, calm sentence. Prefer one child’s permitted display name when the alert is child-scoped. |
| Body | Broad status only (released for pickup, held, awaiting school review, offline, etc.). |
| Meta | School-local time + timezone; optional lane/visit cue **only if** school shares it — never invent bay assignment UI. |
| Actions | Optional primary (Refresh, View plan, Confirm revoke) meeting touch min. Secondary dismiss when the alert is informational. |
| Live region | Polite announcement when severity is warn/critical/denied/offline — not on every status tick. |

**Logo:** product chrome uses `packages/ui/assets/rideguard-kit-logo.png`. Slide-crop mark superseded. No invented SVG.

## Token bindings

| Severity | When | Background | Foreground | Border / accent |
|----------|------|------------|------------|-----------------|
| **Success** (default brand) | Child released / pickup in progress / completed successfully | `--rg-color-brand-secondary` `#008B8B` | `--rg-color-brand-on-secondary` `#FFFFFF` | accent check `#00A86B` optional for icon |
| **Info** | Expected today, non-urgent plan note | `--rg-color-state-loading-bg` / severity-info `#4A6FA5` | matching fg / white on solid info | `--rg-color-severity-info` |
| **Warn** | Stale plan, cutoff → school review, SMS failed soft path | `--rg-color-state-stale-bg` | `--rg-color-state-stale-fg` | `--rg-color-severity-warn` `#B7950B` |
| **Critical / error** | Retryable failure, mutation error | `--rg-color-state-error-bg` | `--rg-color-state-error-fg` | `--rg-color-severity-critical` `#922B21` |
| **Denied** | Restricted visibility / no relationship | `--rg-color-state-denied-bg` | `--rg-color-state-denied-fg` | `--rg-color-state-denied-border` |
| **Offline** | Device connectivity loss | `--rg-color-state-offline-bg` | `--rg-color-state-offline-fg` | `--rg-color-state-offline-border` |
| **Loading** | Hydrate / school switch | `--rg-color-state-loading-bg` | `--rg-color-state-loading-fg` | skeleton subtle |

Also:

| Part | Token |
|------|-------|
| Focus | `--rg-color-focus-ring` `#008B8B` |
| Touch | `--rg-touch-min` `2.75rem` |
| Radius | `--rg-radius-md` / `--rg-radius-lg` |
| Page canvas behind banner | `--rg-color-bg-canvas` `#F4F7FA` |
| Domain chips inside/near banner | [status-chips.md](./status-chips.md) family E |

No new colors. Prefer solid teal success (brand slides) over inventing gradients.

## Variants

| Variant | Severity | Example use |
|---------|----------|-------------|
| Success release | Success | “Jordan is on the way — released for pickup.” |
| Success completed | Success | “Riley’s pickup is complete.” |
| Info expected | Info | “Pickup planned for today after school.” |
| School review | Warn | Plan change after cutoff — in school review. |
| Stale | Warn | “Today’s plan may be out of date” + Refresh. |
| Error | Critical | Hydrate/mutate failed + Retry. |
| Denied | Denied | No link / restricted visibility — not an empty success. |
| Offline | Offline | Last-known snapshot time; pending vs confirmed revoke. |
| Multi-child summary | Success **only if all clear** | If any child failed/held/denied, show **warn** summary + per-child chips — never one green “all clear”. |
| Self-report received | Info | Parent self-report is a **request/signal**, visually distinct from school-observed release. |

Self-reported arrival must not reuse the teal **success release** treatment as if the school confirmed pickup.

## States

Banner presentation maps to Parent Today’s six screen states + Parent-specific situations.

### 1. Normal

| Aspect | Requirement |
|--------|-------------|
| Meaning | Authenticated guardian; current data; connectivity OK. |
| Presentation | Success or info banner when there is something to say; otherwise omit the banner (empty day is a page empty state, not a fake success). |
| Privacy | Only authorized children. |
| Tokens | `screenState.normal`. |

### 2. Stale

| Aspect | Requirement |
|--------|-------------|
| Presentation | Warn banner: “Today’s plan may be out of date” + **Refresh**. Soft-disable revoke confirm / plan change until refresh. |
| Behavior | Refresh reconstructs committed state; no mutation replay. If refresh shows already-committed release after a revoke attempt, show **committed** outcome — do not claim pickup was prevented. |
| Tokens | `screenState.stale`. |

### 3. Error

| Aspect | Requirement |
|--------|-------------|
| Presentation | Error banner + Retry; keep last safe child context. SMS **failed** uses warn/error delivery copy — not identity-verification theater. |
| Behavior | Retry with same idempotency/request ID. Never echo tokens/QR secrets. |
| Tokens | `screenState.error`. |

### 4. Denied

| Aspect | Requirement |
|--------|-------------|
| Presentation | Denied banner. Avoid oracles that reveal whether arbitrary student IDs exist. |
| Behavior | Do not show another household’s children. |
| Tokens | `screenState.denied`. |

### 5. Offline

| Aspect | Requirement |
|--------|-------------|
| Presentation | Offline banner; last-known Today labeled with time. |
| Behavior | Distinguish **revocation-pending** vs **revocation-confirmed**. Do not invent a local “authorized” success badge while offline (D07 unresolved for staff/edge; Parent still must not claim weaker offline authority). |
| Tokens | `screenState.offline`. |

### 6. Loading

| Aspect | Requirement |
|--------|-------------|
| Presentation | Skeleton banner block; date/TZ header stable if known. |
| Behavior | Do not flash empty-day, denied, or success release while loading. |
| Tokens | `screenState.loading`. |

Parent-specific (banner may accompany page states): empty day → no success banner; pending-school-approval → info/denied-style “awaiting school review”; cutoff school-review → warn; delegation/carpool → per-child chips under or beside the banner.

## Accessibility

- Keyboard: Refresh, Dismiss, Confirm revoke, View plan reachable; focus returns to the initiating control after dialogs. School switcher must not trap focus.
- Live/push updates do **not** steal focus. Use a polite live region for warn/critical/denied/offline/revocation-confirmed.
- Touch targets ≥ 44×44 CSS px on primary Today actions.
- Contrast: white on teal `#008B8B`; navy/fg pairs for warn/error/denied/offline from `screenStateVisuals`.
- Status = text + icon (+ optional color). Mode (when shown) readable without color.
- Reduced motion: no sliding/pulsing banner entrance; instant show/hide when preferred.
- Student names absent from document title and unauthenticated notification previews. Demo screenshots: “Fictional — synthetic demo data”.

## Do / Don’t

**Do**

- Default positive release alerts to **teal success** per brand slides.
- Scope alerts to authorized children; prefer one child per success banner when outcomes differ.
- Label self-report as a request/signal.
- Use school IANA timezone on meta times.

**Don’t**

- Don’t show schoolwide queue position, other families’ vehicles, or precise indoor tracking.
- Don’t invent bay assignment UI or a bay field in the meta line.
- Don’t treat SMS delivered, self-report, or vehicle recognition as identity verification.
- Don’t hide a failed sibling grant behind one success banner.
- Don’t invent SVG; don’t use the superseded slide-crop mark for new chrome.
- Don’t put custody essays or other households’ private details in the body.

## Synthetic example copy

Fictional — synthetic demo data. “Harborview Elementary (synthetic) · Thu Sep 17, 2026 · America/Chicago · Guardian: Avery Quinn (demo)”.

**Success (teal)**  
Title: “Jordan is on the way!”  
Body: “Your student has been released for pickup.”  
Meta: “2:45 PM CT · Visit Lane A (synthetic)”  
Icon: car  

**Warn (stale)**  
Title: “Today’s plan may be out of date”  
Body: “Refresh to see the latest school updates.”  
Action: Refresh  

**Warn (cutoff)**  
Title: “Change needs school review”  
Body: “Cutoff was 1:00 PM CT. Your request is with the school — not applied silently.”  

**Offline**  
Title: “You’re offline”  
Body: “Showing last known plan from 2:10 PM CT. Revocation still pending until confirmed.”  

**Multi-child (not all clear)**  
Title: “Attention needed for Riley”  
Body: “Jordan’s pickup is complete. Riley’s carpool still needs guardian approval.”  
Chips: Jordan `active` / completed · Riley `pending_guardian_approval`

## Developer notes

- Banner copy keys should align with Parent Today domain vocabulary in [docs/design/README.md](../README.md).
- Deep links to delegate pages must not embed live QR secrets in Parent screenshots.
- Coordinate with RG Parent; design owns this matrix + tokens.
