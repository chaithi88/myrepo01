# Component — Status chips (shared)

**Surfaces:** RCC Live, RCC Exceptions, RCC Admin, TeacherView (classroom + pickup), Enhanced verification, Delegate QR, ParentView Today  
**Specs:** `07` / `08` / `09` / `10`; screen matrices under [docs/design/screens/](../screens/)  
**Tokens:** `@rideguard/ui` `SCREEN_STATES`, `ACTION_LIFECYCLE`, `modeVisuals`, `screenStateVisuals`  
**Data:** Synthetic / fictional only.

## Purpose

A single chip pattern for **already-named** product states so staff, family, and delegate surfaces share vocabulary. Chips **map** states; they do not invent new modes, new authz values, or pickup-bay statuses.

Every chip is **text + icon** (color optional). Color alone is never sufficient (`tokens.a11y.statusMustIncludeTextAndIcon`).

## Anatomy

```
┌─ chip (pill or rounded-md) ─────────────┐
│  [icon 16–20px]  Label text             │
└─────────────────────────────────────────┘
```

| Region | Rule |
|--------|------|
| Icon | Required. Named in token `icon` fields or the tables below. Decorative to AT if the text already names the state; otherwise `aria-hidden` + visible text. |
| Label | Required. Use the **exact display labels** below so “Verification pending” never collides with “Release commit pending”. |
| Shape | `--rg-radius-pill` for compact flags; `--rg-radius-md` when the chip includes a short action (Refresh). |
| Focus | Only if the chip is a control (button/link). Most chips are `status` / non-interactive. |
| Group | Multiple chips on one card must wrap; do not truncate a failed sibling behind one success chip (PRD-008). |

## Token bindings (shared chrome)

| Part | Token |
|------|-------|
| Font | `--rg-font-sans`; size `xs`–`sm`; weight 600 |
| Focus | `--rg-color-focus-ring` `#008B8B`; width `tokens.a11y.focusRingWidth` |
| Touch (if interactive) | `--rg-touch-min` `2.75rem` |
| Default border | chip border from the family table (not `--rg-color-border-default` alone) |

Bind **background / foreground / border** from the family tables. Do not invent a second palette.

---

## Variants — map to named states

Use these **families**. Mixing a family onto the wrong surface is a defect (e.g. showing Enhanced authz chips as mandatory in Standard Mode).

### A. Screen states (`SCREEN_STATES`)

Canonical shared vocabulary for every critical screen: `normal` · `stale` · `error` · `denied` · `offline` · `loading`.

| Key | Label | Tokens | Icon |
|-----|-------|--------|------|
| `normal` | Connected · Live | `--rg-color-state-normal-*` / `screenStateVisuals.normal` | `check-circle` |
| `stale` | Data may be out of date · Refresh | `--rg-color-state-stale-*` | `clock-alert` |
| `error` | Couldn’t complete · Retry | `--rg-color-state-error-*` | `x-circle` |
| `denied` | Not authorized · See policy | `--rg-color-state-denied-*` | `shield-off` |
| `offline` | Offline · Waiting to reconnect | `--rg-color-state-offline-*` | `cloud-off` |
| `loading` | Updating… | `--rg-color-state-loading-*` | `spinner` (static glyph if reduced motion) |

Copy aligned with [copy-and-privacy.md](../copy-and-privacy.md).

### B. Action lifecycle (`ACTION_LIFECYCLE`)

Consequential RCC / handoff controls: `pending` → `committed` \| `failed`, plus separate `physical`.

| Key | Label | Tokens | Icon |
|-----|-------|--------|------|
| `pending` | **Release commit pending** | `--rg-color-action-pending-*` | `clock` |
| `committed` | Committed | `--rg-color-action-committed-*` | `check-circle` |
| `failed` | Failed · Retry | `--rg-color-action-failed-*` | `x-circle` |
| `physical` | Physical handoff completed | `--rg-color-action-physical-*` | `handshake` |

**Do not** label action `pending` as “Pending” only — operators will confuse it with authz verification.

### C. Enhanced authz consequence (spec 08)

Classroom + pickup: `pending` · `verified` · `expired` · `revoked` · `blocked`. Standard Mode has **no** mandatory driver-verification task — hide this family there (holds may still `blocked`).

| Key | Label | Token binding (existing) | Icon |
|-----|-------|--------------------------|------|
| `pending` | **Verification pending** | `--rg-color-state-loading-*` / `--rg-color-severity-info` `#4A6FA5` (blue — **not** action-pending yellow) | `shield-clock` |
| `verified` | Driver verified | `--rg-color-action-committed-*` or accent `#00A86B` | `shield-check` |
| `expired` | Verification expired | `--rg-color-state-stale-*` | `clock-alert` |
| `revoked` | Authorization revoked | `--rg-color-state-denied-*` | `shield-off` |
| `blocked` | Release blocked | `--rg-color-state-error-*` | `ban` |

Classroom teachers see **consequence only** — no fake Verify control. Recheck at release commit; a prior green `verified` chip is not durable permission.

### D. Delegate QR outcomes (spec 09)

Exact keys: `expired` · `revoked` · `consumed` · `wrong-window` · `unavailable` · `already-in-progress`.

| Key | Label | Token binding | Icon |
|-----|-------|---------------|------|
| `expired` | Pass expired | `--rg-color-state-stale-*` | `clock-alert` |
| `revoked` | Pass revoked | `--rg-color-state-denied-*` | `shield-off` |
| `consumed` | Already used | `--rg-color-state-offline-*` | `check-circle` (muted) |
| `wrong-window` | Wrong pickup window | `--rg-color-severity-warn` `#B7950B` on `--rg-color-state-stale-bg` | `calendar-x` |
| `unavailable` | Pass unavailable | `--rg-color-state-denied-*` | `cloud-off` |
| `already-in-progress` | Pickup already in progress | `--rg-color-severity-info` `#4A6FA5` on `--rg-color-state-loading-bg` | `loader` |

Validated QR is **not** consumption. Do not cache a live-looking chip after expiry.

### E. Parent Today domain (spec 09 / 03)

Do not invent product states beyond these names.

| Key | Label | Token binding | Notes |
|-----|-------|---------------|-------|
| `pending-school-approval` | Awaiting school approval | severity-info / loading | Relationship link — not a child roster. |
| `within-cutoff` | Change allowed | `screenState.normal` | Plan change still in cutoff. |
| `cutoff-passed-school-review` | In school review | severity-warn / stale | Never silent live-workflow change. |
| SMS `queued` | Message queued | severity-info | **Not** acceptance. |
| SMS `delivered` | Message delivered | action-committed | **Not** identity verification. |
| SMS `failed` | Message failed | action-failed / error | Delivery failure theater ≠ authz failure. |
| `revocation-pending` | Revocation pending | action-pending | Especially during connectivity loss. |
| `revocation-confirmed` | Revocation confirmed | denied / committed | Server outcome. |
| `proposed` | Proposed | severity-info | Authz lifecycle (specs/03). |
| `pending_guardian_approval` | Guardian approval needed | severity-info | Carpool/delegation. |
| `pending_school_approval` | School approval needed | severity-info | Distinct from pending-school-approval **link**. |
| `active` | Active | `screenState.normal` | Grant/carpool active. |
| `revoked` / `expired` / `consumed` | same labels as families C/D | same bindings | Keep keys aligned across staff + family. |

Empty-day and no-linked-children are **page states**, not chips (see [parentview-today.md](../screens/parentview-today.md)).

### E2. Parent lifecycle shorthand (TASK-P2-020b)

Display shorthand for Parent create/track UI. **Not** a new OpenAPI enum — map to existing keys (see [parent-delegation-lifecycle.md](../screens/parent-delegation-lifecycle.md)).

| Shorthand | Maps to | Label guidance | Notes |
|-----------|---------|----------------|-------|
| `pending` | `proposed` / `pending_guardian_approval` / `pending_school_approval`; SMS `queued`; `revocation-pending` | Prefer specific copy (“School approval needed”, “Message queued”, “Revocation pending”) over bare “Pending” | Never collapse authz + SMS + revoke into one chip |
| `failed` | Create/mutate error; eligibility deny; SMS `failed` | “Couldn’t create” / “Not eligible” / “Message failed” | **Not** an authz state; ≠ revoked/expired |
| `expired` | `expired` | Pass/grant expired | Align staff + delegate |
| `revoked` | `revoked` (+ confirmed revoke) | Authorization revoked / Pass revoked | Pending revoke uses `revocation-pending` until confirmed |
| `completed` | `consumed` | Completed / Used | Keep API key `consumed`; do not confuse with Today broad pickup `completed` |
| `active` | `active` | Active | Mid-lifecycle; not completed |



### F. Mode (exactly two)

| Key | Label | Tokens | Icon |
|-----|-------|--------|------|
| `standard` | Standard Mode | `modeVisuals.standard` / `--rg-color-mode-standard-*` | `shield` |
| `enhanced` | Enhanced Security Mode | `modeVisuals.enhanced` / `--rg-color-mode-enhanced-*` | `shield-check` |

`tokens.a11y.modeMustNotRelyOnColorAlone` — always show the text label. Roles (classroom teacher, pickup staff, parent) are **not** mode chips.

### G. RCC lane activity (brand slides)

| Key | Label | Token binding | Icon |
|-----|-------|---------------|------|
| `active` | ACTIVE | `--rg-color-brand-secondary` `#008B8B` + on-secondary `#FFFFFF` | `activity` |

Lane activity ≠ driver identity. Do not label a recognized vehicle `ACTIVE` as “authorized driver”.

### H. Teacher staging (spec 08)

Staging chips are **separate** from Enhanced authz chips.

| Key | Label | Token binding | Icon |
|-----|-------|---------------|------|
| `requested` | Staging requested | severity-info / loading | `bell` |
| `acknowledged` | Acknowledged | `--rg-color-brand-secondary` (teal PREPARE family) | `eye` |
| `ready` | Ready | `--rg-color-severity-info` `#4A6FA5` (READY column blue) | `check` |
| `held` | Held | `--rg-color-state-denied-*` or stale | `pause` |

**Acknowledge ≠ Ready ≠ Collected.** Collected is handoff (`action.physical`), not a classroom chip.


### I. RCC Exceptions case status & severity (spec 07 / 03) — TASK-P2-031

Docs: [rcc-exceptions.md](../screens/rcc-exceptions.md). Do not invent guardian-grant chips.

| Key | Label | Token binding | Icon |
|-----|-------|---------------|------|
| `open` | Open | severity-warn / info | `alert-circle` |
| `in_progress` | In progress | severity-info | `user` |
| `pending_secondary` | Secondary review required | severity-warn / denied | `users` |
| action `pending` | **Resolution commit pending** | `--rg-color-action-pending-*` | `clock` |
| `committed` | Resolved · Committed | `--rg-color-action-committed-*` | `check-circle` |
| `failed` | Resolution failed · Retry | `--rg-color-action-failed-*` | `x-circle` |
| `deferred` | Deferred · Owned | `--rg-color-state-stale-*` | `pause` |
| severity `low`/`medium`/`high`/`critical` | Low / Medium / High / Critical | map to info/warn/error tokens | `chevron-up` / `alert-triangle` |

**Resolution commit pending** must never look identical to authz **Verification pending** or Live **Release commit pending**. Custody restriction cases show “Release blocked” + named owner — never raw restriction narrative on unauthorized roles.

### J. RCC Admin activation (spec 07) — TASK-P2-031

Docs: [rcc-admin.md](../screens/rcc-admin.md).

| Key | Label | Token binding | Notes |
|-----|-------|---------------|-------|
| `draft` | Draft | severity-info / loading | Not activated. |
| action `pending` | **Activation commit pending** | action-pending | Distinct copy from release/resolution pending. |
| `committed` | Activated · revision … | action-committed | Show revision id in adjacent text. |
| `failed` | Activation failed · Retry | action-failed | |
| `live_locked` | Live session · locked | denied / stale | Pause + reconcile required; not a third mode. |

Never auto-chip a silent Standard downgrade after Enhanced failure.

---

## States (chip as an object on a screen)

Chips inherit the parent screen’s six states. Additional rules:

| Screen state | Chip behavior |
|--------------|---------------|
| `normal` | Show domain chip from tables above. |
| `stale` | Domain chip remains but is **not actionable**; add screen `stale` chip + Refresh. Dim, do not hide. A stale `verified` / `active` chip is not permission. |
| `error` | Screen `error` chip + Retry; keep last domain chip if it is still the last known server truth. |
| `denied` | Screen `denied` (or authz `blocked`/`revoked`); no fake success. |
| `offline` | Screen `offline`; distinguish `revocation-pending` vs `revocation-confirmed`. Do not mint a local “authorized” chip (D07 unresolved). |
| `loading` | Screen `loading` / skeleton pill; do not flash empty or denied. Spinner honors reduced motion. |

## Accessibility

- Focus: non-interactive chips are not in the tab order. Interactive chips (Refresh, Retry) meet `--rg-touch-min` 44×44 CSS px, teal focus ring, and return focus to the initiating control after dialogs.
- Live/push chip changes do **not** steal focus. Announce via a polite live region only when the operator/guardian must know (stale, error, denied, revocation-confirmed) — not on every queue tick.
- Contrast: use the fg/bg pairs in `screenStateVisuals` and action CSS variables. White-on-teal `ACTIVE` uses `--rg-color-brand-on-secondary`.
- Color + icon + text. Mode readable without color.
- Reduced motion: loading spinner becomes a static “Updating…” glyph; no blink/pulse.

## Do / Don’t

**Do**

- Reuse the keys in this spec and in [docs/design/README.md](../README.md) chip vocabulary.
- Keep authz `pending` visually **and** verbally distinct from action `pending`.
- Evaluate siblings/carpool **per child** — never one green chip hiding a failed grant.

**Don’t**

- Don’t invent chip keys (`approved-driver`, `bay-ready`, GPS-proves-identity, etc.).
- Don’t invent Exceptions resolutions that grant guardian authority or Admin sections beyond the P2-031 catalog.
- Don’t invent Parent shorthand enums in the API — map `pending`/`failed`/`completed` per family E2 / [parent-delegation-lifecycle.md](../screens/parent-delegation-lifecycle.md).
- Don’t use color-only dots.
- Don’t show Enhanced authz chips as required in Standard Mode.
- Don’t put student names in chip labels on public/unauthenticated surfaces.
- Don’t treat SMS delivered / vehicle match / QR validated as identity or consumption.

## Synthetic example copy

Fictional — synthetic demo data.

- RCC header: `Standard Mode` · `Connected · Live` · lane card `ACTIVE`
- RCC Exceptions: `High` · `Missing student` · `In progress` · `Resolution commit pending`
- RCC Admin: `Next session Enhanced Security Mode` · `Activation commit pending` · `Live session · locked`
- Teacher card: `Staging requested` → `Acknowledged` → `Ready` ; Enhanced classroom: `Verification pending` (no Verify button)
- Pickup: `Driver verified` · `Release commit pending` · `Physical handoff completed`
- Parent Today: `Message delivered` on Jordan Quinn’s delegation; Riley Quinn `Guardian approval needed` — two chips, not one “all clear”
- Delegate: `Pass expired` after the window; `Pickup already in progress` if staff already started

## Developer notes

- Implementation may style chips with CSS variables only; no new hex values.
- Coordinate copy keys with RG RCC / Teacher / Parent so logs and UI share names.
- Indoor displays may show Ready / Prepare **names** per display spec — still no full-school photo grid, still no release chips that imply display authority.
