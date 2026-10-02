# RideGuard design documentation

**Owner:** RG Design  
**Brand status:** RideGuard Kit / Safelane Master Reference v4.0 — **D03 UI theme accepted** (see [brand/](./brand/)). Official logo raster: `packages/ui/assets/rideguard-kit-logo.png` (slide-crop mark superseded). Official vector SVG still welcome — do not invent SVG.

## Purpose

Hand developers **state-by-state requirements**, not a single ideal screenshot. Every critical operational screen must specify behavior for:

`normal` · `stale` · `error` · `denied` · `offline` · `loading`

Shared vocabulary with `@rideguard/ui` `SCREEN_STATES` / `screenState.*` (W1-002).

## Contents

| Doc | Audience |
|-----|----------|
| [tokens.md](./tokens.md) | Token inventory and how to consume `@rideguard/ui` |
| [brand/](./brand/) | Accepted brand pack + official logo path |
| [components/](./components/) | Shared component specs (KPI cards, chips, staging columns, parent banner) |
| [components/rcc-kpi-cards.md](./components/rcc-kpi-cards.md) | RCC KPI cards on dark navy chrome |
| [components/status-chips.md](./components/status-chips.md) | Shared status chips mapped to named states |
| [components/teacher-staging-columns.md](./components/teacher-staging-columns.md) | Teacher PREPARE / READY / NEXT BATCH columns |
| [components/parent-alert-banner.md](./components/parent-alert-banner.md) | Parent alert banner (teal success + severities) |
| [modes-and-roles.md](./modes-and-roles.md) | Standard vs Enhanced; roles ≠ modes |
| [screens/rcc-live.md](./screens/rcc-live.md) | RCC Live workspace states |
| [screens/rcc-exceptions.md](./screens/rcc-exceptions.md) | RCC Exceptions queue states (P2-031 / RG-016 design support) |
| [screens/rcc-admin.md](./screens/rcc-admin.md) | RCC Admin configuration states (P2-031 / RG-016 design support) |
| [screens/teacher-classroom-staging.md](./screens/teacher-classroom-staging.md) | Classroom staging board states |
| [screens/handoff-confirmation.md](./screens/handoff-confirmation.md) | Pickup handoff confirmation states |
| [screens/enhanced-verification.md](./screens/enhanced-verification.md) | Enhanced driver/delegation verification + authz chips |
| [screens/delegate-qr.md](./screens/delegate-qr.md) | Delegate mobile-web QR / grant outcome states |
| [screens/parentview-today.md](./screens/parentview-today.md) | ParentView Today daily plan + family status states |
| [screens/parent-onboarding.md](./screens/parent-onboarding.md) | Parent onboarding / invitation / relationship states |
| [screens/parent-pickup-plan-change.md](./screens/parent-pickup-plan-change.md) | Parent pickup-plan change (cutoff → school review) states |
| [screens/parent-vehicles-drivers.md](./screens/parent-vehicles-drivers.md) | Parent vehicles / tags / authorized drivers states |
| [screens/parent-create-delegation.md](./screens/parent-create-delegation.md) | Parent create-delegation wizard (track / resend / revoke) states |
| [screens/parent-pickup-plan-view.md](./screens/parent-pickup-plan-view.md) | Parent pickup-plan **view** gap-fill (P2-020b) |
| [screens/parent-delegation-lifecycle.md](./screens/parent-delegation-lifecycle.md) | Parent delegation lifecycle vocabulary pending/failed/expired/revoked/completed (P2-020b) |
| [screens/parent-settings.md](./screens/parent-settings.md) | Parent settings / notifications / history / support states |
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
| Parent domain (spec 09 / 03) — Today + P2-003 | `pending-school-approval`, cutoff → school-review (`within-cutoff` / `cutoff-passed-school-review`), SMS `queued`/`delivered`/`failed`, `revocation-pending`/`revocation-confirmed`, authz `proposed`/`pending_guardian_approval`/`pending_school_approval`/`active`/`revoked`/`expired`/`consumed`; empty-day / no-linked-children; vehicle/tag active·lost/replaced; lasting driver vs temporary delegate |
| Parent lifecycle shorthand (P2-020b) | `pending` / `failed` / `expired` / `revoked` / `completed` — display map only; `completed` ≡ `consumed`; see `parent-delegation-lifecycle.md` |
| RCC Exceptions (P2-031) | Shared six + `empty` / `conflict`; case `open` / `in_progress` / `pending_secondary` / `deferred`; action **Resolution commit pending** → committed\|failed; typed exceptions from spec 03; see `rcc-exceptions.md` |
| RCC Admin (P2-031) | Shared six + `empty` / `conflict` / `live_locked`; activation **Activation commit pending**; future vs live mode rules; see `rcc-admin.md` |

Label action-lifecycle `pending` as “Release commit pending” so it never collides with authz “Verification pending”. SMS delivery status is never acceptance or identity verification.

## Next design work

0. **P2-031 shipped (docs):** RCC Exceptions + Admin routine UX matrices (`rcc-exceptions.md`, `rcc-admin.md`) for RG-016 design support — **do not block RCC** on polish; RCC implements when Coordinator assigns RG-016. Spec catalog is the ceiling — no invented Admin modules or guardian-grant resolutions.

1. **P2-020b shipped (docs):** pickup-plan view gap-fill, delegation lifecycle vocabulary, onboarding beyond demo selector — Parent implements against these; do not rewrite W1-005/P2-003 wholesale.

2. Additional shared primitives (buttons, form controls, dialogs, skeletons) once apps consume the W1-013 component specs.  
3. Prefer official vector SVG logo when supplied — official **raster** is already at `packages/ui/assets/rideguard-kit-logo.png`; slide-crop `rideguard-kit-mark-from-slide.png` is superseded. Do not invent SVG.  
4. Parent **create-delegation** wizard matrix shipped in `parent-create-delegation.md` (P2-003); keep Today summary chips aligned — do not rewrite W1-005 Today.

Prototypes directory is reserved under ownership (`design prototypes`) but **not required** for docs-first slices — requirements docs ship first.
