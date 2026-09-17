# RideGuard design documentation

**Owner:** RG Design  
**Brand status:** RideGuard Kit / Safelane Master Reference v4.0 — **D03 UI theme accepted** (see [brand/](./brand/)). Raster mark interim; official vector SVG still welcome.

## Purpose

Hand developers **state-by-state requirements**, not a single ideal screenshot. Every critical operational screen must specify behavior for:

`normal` · `stale` · `error` · `denied` · `offline` · `loading`

Shared vocabulary with `@rideguard/ui` `SCREEN_STATES` / `screenState.*` (W1-002).

## Contents

| Doc | Audience |
|-----|----------|
| [tokens.md](./tokens.md) | Token inventory and how to consume `@rideguard/ui` |
| [modes-and-roles.md](./modes-and-roles.md) | Standard vs Enhanced; roles ≠ modes |
| [screens/rcc-live.md](./screens/rcc-live.md) | RCC Live workspace states |
| [screens/teacher-classroom-staging.md](./screens/teacher-classroom-staging.md) | Classroom staging board states |
| [screens/handoff-confirmation.md](./screens/handoff-confirmation.md) | Pickup handoff confirmation states |
| [screens/enhanced-verification.md](./screens/enhanced-verification.md) | Enhanced driver/delegation verification + authz chips |
| [screens/delegate-qr.md](./screens/delegate-qr.md) | Delegate mobile-web QR / grant outcome states |
| [screens/parentview-today.md](./screens/parentview-today.md) | ParentView Today daily plan + family status states |
| [copy-and-privacy.md](./copy-and-privacy.md) | Data minimization and synthetic-data rules |
| [a11y-checklist.md](./a11y-checklist.md) | Accessibility acceptance checks |

## Product boundaries (do not invent)

From AGENTS.md / PRD:

- Exactly **Standard Mode** and **Enhanced Security Mode**.
- Classroom teacher vs pickup staff are **roles**, not extra modes. Parent/guardian is a **role**, not a mode.
- **No pickup-bay assignment** UI.
- Staging is not handoff; vehicle match is not driver identity; validated QR is not consumption.
- **Synthetic / fictional data only** in prototypes, screenshots, and demos.
- ParentView: authorized children only — no schoolwide queue or other families’ vehicles.

## Enhanced / delegate / Parent Today chip vocabulary (align staff + web + family)

| Family | Names |
|--------|-------|
| Screen states (all critical screens) | `normal`, `stale`, `error`, `denied`, `offline`, `loading` |
| Enhanced authz consequence (spec 08) | `pending`, `verified`, `expired`, `revoked`, `blocked` |
| Delegate QR outcomes (spec 09) | `expired`, `revoked`, `consumed`, `wrong-window`, `unavailable`, `already-in-progress` |
| Parent Today domain (spec 09 / 03) | `pending-school-approval`, cutoff → school-review, SMS `queued`/`delivered`/`failed`, `revocation-pending`/`revocation-confirmed`, authz `proposed`/`pending_guardian_approval`/`pending_school_approval`/`active`/`revoked`/`expired`/`consumed`; empty-day / no-linked-children |

Label action-lifecycle `pending` as “Release commit pending” so it never collides with authz “Verification pending”. SMS delivery status is never acceptance or identity verification.

## Next design work

1. Parent **delegation-create** (full create/review/resend wizard) states — Today summary already in `parentview-today.md`.  
2. Shared component specs (buttons, badges, cards, dialogs) once RCC/Teacher/Parent consume tokens.  
3. Prefer official vector SVG logo when supplied (raster mark at `packages/ui/assets/rideguard-kit-mark-from-slide.png` is interim).

Prototypes directory is reserved under ownership (`design prototypes`) but **not required** for docs-first slices — requirements docs ship first.
