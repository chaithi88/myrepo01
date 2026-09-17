# RideGuard design documentation

**Owner:** RG Design  
**Brand status:** Temporary tokens only — **D03** (authoritative logo / parent-company legal identity) unresolved. Do not claim brand fidelity.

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
| [copy-and-privacy.md](./copy-and-privacy.md) | Data minimization and synthetic-data rules |
| [a11y-checklist.md](./a11y-checklist.md) | Accessibility acceptance checks |

## Product boundaries (do not invent)

From AGENTS.md / PRD:

- Exactly **Standard Mode** and **Enhanced Security Mode**.
- Classroom teacher vs pickup staff are **roles**, not extra modes.
- **No pickup-bay assignment** UI.
- Staging is not handoff; vehicle match is not driver identity; validated QR is not consumption.
- **Synthetic / fictional data only** in prototypes, screenshots, and demos.

## Enhanced / delegate chip vocabulary (align staff + web)

| Family | Names |
|--------|-------|
| Screen states (all critical screens) | `normal`, `stale`, `error`, `denied`, `offline`, `loading` |
| Enhanced authz consequence (spec 08) | `pending`, `verified`, `expired`, `revoked`, `blocked` |
| Delegate QR outcomes (spec 09) | `expired`, `revoked`, `consumed`, `wrong-window`, `unavailable`, `already-in-progress` |

Label action-lifecycle `pending` as “Release commit pending” so it never collides with authz “Verification pending”.

## Next design work

1. ParentView Today + parent delegation-create states.  
2. Shared component specs (buttons, badges, cards, dialogs) once RCC/Teacher consume tokens.  
3. Replace temporary wordmark when Chandra supplies logo (D03).

Prototypes directory is reserved under ownership (`design prototypes`) but **not required** for docs-first slices — requirements docs ship first.
