# Screen states — RCC Live

**Surface:** RideGuard Control Center → Live workspace  
**Specs:** `07_RCC_Application.md`, PRD-002/004/006/010  
**Modes:** Standard and Enhanced (session-pinned). Enhanced adds driver verification + delegation status on queue cards.  
**Forbidden:** Pickup-bay assignment UI (PRD-004). No decorative charts in active dismissal workspace.  
**Data:** Synthetic / fictional only in samples.

## Layout baseline (all states)

Persistent header shows: school, dated session, **pinned mode (text + badge)**, local/cloud connectivity, critical health, operator identity. Protect school switching from accidental wrong-session commands.

Live body: lane queues, batch cards, student staging progress, physical pickup status, **requested vs observed** signal state, remaining students. Compact operational layout at **1280px** and tablet landscape with large touch controls.

Action lifecycle on every consequential control: **pending → committed | failed**, plus separate **physical outcome** when applicable. Disabled controls **explain the missing prerequisite**.

---

## State matrix

### 1. Normal

| Aspect | Requirement |
|--------|-------------|
| Connectivity | Header shows local + cloud healthy; mode badge current. |
| Queue cards | Family identifier (permitted), vehicle description, lane, arrival time, student counts, association confidence, exceptions. Enhanced: driver verification status + delegation status. **Do not** label a recognized vehicle as an authorized driver. |
| Batch cards | Locked membership immutable once locked; planned vs completed handoffs; retained students; holds; movement eligibility; last observed signal feedback. |
| Actions | Open session / pause intake / assign / lock / request staging / mark loading / request exit / close — each shows prerequisites and expected result. Exit calls edge command API; UI never writes signal state. |
| Tokens | `screenState.normal`; action chips use pending/committed/physical as events occur. |
| A11y | Live updates do not steal focus; keyboard can reach primary actions. |

**Fictional sample:** “Lincoln Elementary (synthetic) · Session 2026-09-17 · Standard Mode · Connected”.

### 2. Stale

| Aspect | Requirement |
|--------|-------------|
| Trigger | Client version/etag older than server; tablet idle across a mutation; reconnect after gap without refresh. |
| Presentation | Yellow stale banner: “View may be out of date” + **Refresh** primary control. Soft-disable high-impact commits until refresh or successful version check. |
| Behavior | Attempting release/exit with stale version → conflict path (do not silently overwrite). Page refresh **reconstructs committed state**; must not replay a mutation (specs/07). |
| Tokens | `screenState.stale` banner; keep underlying cards muted/opacity reduced, not hidden. |
| Test cue | Two operators change same visit; stale tablet tries to release. |

### 3. Error

| Aspect | Requirement |
|--------|-------------|
| Trigger | Command timeout, 5xx, edge ack failure, unexpected payload. |
| Presentation | Error banner/toast with **retryable** vs **non-retryable** copy. Failed action chip uses `action.failed`. |
| Behavior | Keep last known committed data visible when safe. Retry uses same idempotency key / request ID. Do not claim signal physically changed because HTTP succeeded if observed state disagrees — show mismatch (requested ≠ observed). |
| Tokens | `screenState.error`. |
| Privacy | Error text must not dump student PII into logs surfaced on screen. |

### 4. Denied

| Aspect | Requirement |
|--------|-------------|
| Trigger | Authorization failure, wrong school scope, role missing, policy block, Enhanced verification incomplete where required. |
| Presentation | Denied panel with reason category (not raw custody narrative if operator lacks need-to-know). Link to named responsible operator / Exceptions when applicable. |
| Behavior | Controls that would violate policy stay disabled with prerequisite text. Denial cannot be bypassed by UI affordance (backend remains authority). |
| Tokens | `screenState.denied`. |
| Enhanced | Missing driver verification or invalid delegation → denied release with route to Exceptions (“reject invalid delegation”). |

### 5. Offline

| Aspect | Requirement |
|--------|-------------|
| Trigger | Local and/or cloud connectivity lost (header connectivity indicators). |
| Presentation | Offline banner; queue may show last-known snapshot clearly labeled “Last updated …”. |
| Behavior | **Do not** queue release or signal commands for automatic replay after reconnect (PRD-010 / AGENTS.md). On reconnect: revalidate authority and state before any new commit. Show pending only until server outcome known. |
| Tokens | `screenState.offline`. |
| Signal | Hide or lock exit authorization that would write without ack path. |

### 6. Loading

| Aspect | Requirement |
|--------|-------------|
| Trigger | Initial Live hydrate; session open; batch lock in flight. |
| Presentation | Skeletons for lane columns / batch cards; header mode still visible if already known, else skeleton for mode badge. |
| Behavior | Do not flash empty “no vehicles” as truth while loading. Spinners respect `prefers-reduced-motion` (static “Loading” text). |
| Tokens | `screenState.loading`; skeleton uses `--rg-color-bg-subtle`. |
| Focus | Do not move focus into loading regions. |

---

## Developer handoff notes

- Implement **six explicit UI states**, not one happy-path mock.
- Distinguish **requested signal** vs **observed signal** always.
- No bay map, bay picker, or bay field in schema-facing UI.
- Coordinate API contracts with RG Architect / RG RCC; design owns tokens + this matrix.
