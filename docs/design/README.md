# RideGuard design documentation

**Owner:** RG Design  
**Task:** TASK-W1-002 / RG-005  
**Brand status:** Temporary tokens only — **D03** (authoritative logo / parent-company legal identity) unresolved. Do not claim brand fidelity.

## Purpose

Hand developers **state-by-state requirements**, not a single ideal screenshot. Every critical operational screen must specify behavior for:

`normal` · `stale` · `error` · `denied` · `offline` · `loading`

## Contents

| Doc | Audience |
|-----|----------|
| [tokens.md](./tokens.md) | Token inventory and how to consume `@rideguard/ui` |
| [modes-and-roles.md](./modes-and-roles.md) | Standard vs Enhanced; roles ≠ modes |
| [screens/rcc-live.md](./screens/rcc-live.md) | RCC Live workspace states |
| [screens/teacher-classroom-staging.md](./screens/teacher-classroom-staging.md) | Classroom staging board states |
| [screens/handoff-confirmation.md](./screens/handoff-confirmation.md) | Pickup handoff confirmation states |
| [copy-and-privacy.md](./copy-and-privacy.md) | Data minimization and synthetic-data rules |
| [a11y-checklist.md](./a11y-checklist.md) | Accessibility acceptance checks |

## Product boundaries (do not invent)

From AGENTS.md / PRD:

- Exactly **Standard Mode** and **Enhanced Security Mode**.
- Classroom teacher vs pickup staff are **roles**, not extra modes.
- **No pickup-bay assignment** UI.
- Staging is not handoff; vehicle match is not driver identity; validated QR is not consumption.
- **Synthetic / fictional data only** in prototypes, screenshots, and demos.

## Next design work (after this wave)

1. Enhanced verification + delegate QR state matrices (M2).  
2. ParentView Today + delegate mobile-web states.  
3. Shared component specs (buttons, badges, cards, dialogs) once RCC/Teacher consume tokens.  
4. Replace temporary wordmark when Chandra supplies logo (D03).

Prototypes directory is reserved under ownership (`design prototypes`) but **not created** in this task — requirements docs ship first.
