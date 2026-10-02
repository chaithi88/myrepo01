# Screen states — RCC Exceptions

**Surface:** RideGuard Control Center → Exceptions workspace  
**Specs:** `07_RCC_Application.md` (Exceptions workspace), `03_Domain_State_and_Workflows.md` (Exceptions and end of session), `05_Authorization_QR_and_Offline.md`, `01_Product_Requirements.md` (PRD-006/009/010), `18_API_Permissions_and_Configuration.md` (exception operator)  
**Backlog:** RG-016 (Exceptions / Admin / closure) — **design support only** (TASK-P2-031). Docs-first; do **not** block RCC polish or invent product behavior beyond approved specs.  
**Modes:** Standard and Enhanced (session-pinned). Enhanced may surface driver-verification / delegation exception types; Standard has no mandatory driver-verification task.  
**Roles ≠ modes:** RCC operator vs **exception operator** vs school admin are roles. Exception operator resolves only permitted exception types and **cannot invent guardian permission** (spec 18).  
**Forbidden:** Pickup-bay assignment UI (PRD-004). No decorative charts in the active dismissal Exceptions queue. Resolution **cannot create guardian authority** merely because an operator clicked accept (spec 07).  
**Brand:** Navy `#001C49`, teal `#008B8B`, accent `#00A86B`; chrome logo `packages/ui/assets/rideguard-kit-logo.png` (no invented SVG).  
**Data:** Synthetic / fictional only in samples.

## Layout baseline (all states)

Persistent header (shared with Live / Admin): school, dated session, **pinned mode (text + badge)**, local/cloud connectivity, critical health, operator identity. Protect school switching from accidental wrong-session commands (spec 07).

Exceptions body:

| Region | Content |
|--------|---------|
| Filters | **Severity**, **lane**, **age**, **owner**, **type** (spec 07). Filters are additive; empty result ≠ loading. |
| Case list | Open / in-progress cases with severity chip, type label, age, named owner (or “Unassigned”), affected lane/visit shorthand (permitted family identifier — not raw custody narrative). |
| Case detail | Relevant **evidence**, **current policy**, **prior actions**, **allowed resolutions**, and any **required secondary reviewer** (spec 07). |
| Resolution panel | Selected allowed resolution + reason (required) + before/after preview. Action lifecycle: **pending → committed \| failed**. |

Mask sensitive restriction details from staff who only need to know that release is blocked. Link to a **named responsible operator** rather than showing a generic error indefinitely (spec 07).

Action lifecycle on every consequential resolution control: **pending → committed | failed**, with disabled controls that **explain the missing prerequisite**. High-impact resolutions require elevated permissions + reason and **never erase prior events** (spec 03).

---

## Typed exception catalog (from specs — do not invent new types)

Present as filterable **type** values. Labels below are display copy; backend type keys belong to Architect/contracts.

| Type (spec 03) | Typical severity | Notes for UI |
|----------------|------------------|--------------|
| Unknown tag | medium–high | Route observation to Exceptions; do not auto-create visit as authorized. |
| Unreadable plate | medium | Evidence may be image crop / confidence; correction uses **approved** evidence only. |
| Mismatched tag/plate | high | Show both observations; disassociation is an allowed resolution path. |
| Duplicate active visit | high | Reconcile duplicate; never silently merge without reason + audit. |
| Changed driver | high (esp. Enhanced) | Enhanced: driver verification / delegation status; do not equate vehicle match with driver identity. |
| Invalid QR | high | Reject invalid delegation; terminal presentation aligns with delegate QR vocabulary where relevant. |
| Missing student | high | Retain with **staff ownership**; do not mark collected to clear a batch (spec 03). |
| Custody restriction | critical | Mask narrative; show “release blocked” + named owner / secondary reviewer when required. |
| Late parent | low–medium | Age filter useful; may link to reschedule pickup method. |
| Stalled vehicle | medium | Operational; may interact with Live signal requested≠observed — Exceptions owns the case, Live owns signal chrome. |
| Overtaking | medium–high | Lane / order reconciliation; reordering remains audited on Live when physical order changes. |
| Staff disagreement | high | Require secondary reviewer when policy says so; do not force a single click “accept”. |

Resolution **examples** allowed by spec 07 (each needs actor, timestamp, reason, before/after):

1. Correct a misread plate using approved evidence  
2. Disassociate a false observation  
3. Retain a missing student with staff ownership  
4. Reschedule a pickup method  
5. Reject invalid delegation  
6. Reconcile a duplicate visit  

Do **not** add resolution types that grant guardian authority, invent custody overrides without school-owner policy, or auto-reissue a consumed authorization whose physical handoff did not occur (spec 05 — that path stays an exception).

---

## Shared screen-state matrix

Canonical shared vocabulary with W1-002 / `SCREEN_STATES`: `normal` · `stale` · `error` · `denied` · `offline` · `loading`, plus Exceptions-specific **empty**, **conflict**, and domain case status.

### 1. Normal

| Aspect | Requirement |
|--------|-------------|
| Connectivity | Header local + cloud healthy; mode badge current. |
| List | Cases ordered by severity then age (newest or oldest per school default — do not invent; show configured sort). Each row: severity chip (text + icon), type, age, owner, lane. |
| Detail | Evidence + policy + prior actions + allowed resolutions only. Disabled resolutions explain missing role / secondary reviewer / session pause. |
| Actions | Resolve control shows prerequisites and expected result. On submit → action `pending`; on ack → `committed` with before/after in audit strip; on reject → `failed` with retryable vs non-retryable. |
| Tokens | `screenState.normal`; severity chips use text + icon (not color alone). |
| A11y | Live case inserts do not steal focus; keyboard reaches filters, list, detail, Resolve. |

**Fictional sample:** “Lincoln Elementary (synthetic) · Session 2026-10-02 · Enhanced Security Mode · 3 open exceptions · Owner: A. Rivera (synthetic)”.

### 2. Empty

| Aspect | Requirement |
|--------|-------------|
| Trigger | No open cases for current filters **or** genuinely zero open cases for the session. |
| Presentation | Distinct empty illustration/copy: “No open exceptions” vs “No matches for these filters” (offer Clear filters). Do **not** look like loading or denied. |
| Behavior | Session-close path still requires remaining-student / unresolved acknowledgement on Live/Admin closure flows (spec 03) — empty Exceptions does not by itself mean session may silently close. |
| Tokens | Empty uses neutral canvas; not `screenState.denied`. |

### 3. Stale

| Aspect | Requirement |
|--------|-------------|
| Trigger | Client version/etag older than server; tablet idle across another operator’s resolution; reconnect gap without refresh. |
| Presentation | Yellow stale banner: “View may be out of date” + **Refresh**. Soft-disable Resolve / secondary-review commits until refresh or successful version check. |
| Behavior | Attempting resolve with stale version → **conflict** path (do not silently overwrite). Page refresh **reconstructs committed state**; must **not** replay a mutation (spec 07). **No replay of stale release** (PRD-010 / AGENTS.md) — Exceptions must not queue a release/exit side-effect for automatic replay after reconnect. |
| Tokens | `screenState.stale`; mute case cards (opacity), do not hide them. |
| Test cue | Two operators change the same case; stale tablet tries to resolve. |

### 4. Error

| Aspect | Requirement |
|--------|-------------|
| Trigger | Command timeout, 5xx, unexpected payload, evidence fetch failure. |
| Presentation | Error banner with **retryable** vs **non-retryable** copy. Failed resolve uses `action.failed`. |
| Behavior | Keep last known committed case list/detail when safe. Retry uses same idempotency key / request ID. Do not claim physical or custody outcome from HTTP alone. |
| Tokens | `screenState.error`. |
| Privacy | Error text must not dump student PII, raw plates beyond permitted display, or restriction narratives into on-screen logs. |

### 5. Denied (forbidden)

| Aspect | Requirement |
|--------|-------------|
| Trigger | Missing exception-operator scope; wrong school; resolution type not permitted for role; secondary reviewer required but actor is primary only; attempt to invent guardian permission. |
| Presentation | Denied panel with reason **category** (not raw custody narrative). Link to named responsible operator / school admin when applicable. |
| Behavior | Disallowed resolutions stay disabled with prerequisite text. UI visibility is not authorization (spec 18). |
| Tokens | `screenState.denied`. |

### 6. Offline / unavailable

| Aspect | Requirement |
|--------|-------------|
| Trigger | Local and/or cloud connectivity lost; Exceptions API unavailable. |
| Presentation | Offline / unavailable banner; optional last-known snapshot labeled “Last updated …”. |
| Behavior | **Do not** queue resolutions (especially any that imply release, handoff, or signal side-effects) for automatic replay after reconnect (PRD-010). On reconnect: revalidate authority and case versions before any new commit. Show pending only until server outcome known. |
| Tokens | `screenState.offline`. |
| Signal | Exceptions UI never writes signal state; if a resolution would unlock Live exit, Live still shows requested≠observed separately. |

### 7. Loading

| Aspect | Requirement |
|--------|-------------|
| Trigger | Initial hydrate; filter change fetch; case detail open; resolve in flight (also action `pending`). |
| Presentation | Skeletons for list + detail; header mode still visible if known. |
| Behavior | Do not flash empty “No open exceptions” as truth while loading. Spinners respect `prefers-reduced-motion` (static “Loading” text). |
| Tokens | `screenState.loading`; skeleton `--rg-color-bg-subtle`. |
| Focus | Do not move focus into loading regions. |

### 8. Conflict

| Aspect | Requirement |
|--------|-------------|
| Trigger | Concurrent edit (expectedVersion mismatch); case already resolved by another operator; school switch mid-request; session paused during resolve. |
| Presentation | Conflict dialog: show server’s current state summary + **Reload case** primary; optional secondary “Discard my draft reason”. |
| Behavior | Do not auto-merge. Refreshing reconstructs committed state; does not repeat the mutation (spec 07). |
| Tokens | Treat as specialized `error`/`stale` overlay; chip label “Conflict · Reload”. |

---

## Domain case-status chips (Exceptions-specific)

Map to status-chip family patterns (text + icon). Do not invent authz enum values.

| Status | Label | Notes |
|--------|-------|-------|
| `open` | Open | Needs owner or action. |
| `in_progress` | In progress | Named owner assigned. |
| `pending_secondary` | Secondary review required | High-impact / custody-adjacent. |
| `pending` (action) | **Resolution commit pending** | Action lifecycle — never bare “Pending” (collides with authz). |
| `committed` | Resolved · Committed | Shows before/after link in audit strip. |
| `failed` | Resolution failed · Retry | Retryable vs terminal. |
| `deferred` | Deferred · Owned | Still counts as unresolved for session close. |

Severity chips (text + icon): `low` / `medium` / `high` / `critical` — color optional; critical must not rely on red alone.

---

## Session-close / disposition relationship (RG-016 closure)

Spec 03: at close, reconcile all students to handed over, dismissed by another method, absent, or held with a named staff owner; close only with remaining-student report and acknowledgement of unresolved cases.

Exceptions UX support (docs only — Live/Admin may own the actual Close control):

| Cue | Requirement |
|-----|-------------|
| Unresolved open/deferred cases | Banner on Exceptions: “N unresolved cases block clean close” with deep-link list; do not offer a fake “force close” that erases history. |
| Retained student | Case resolution that retains must record responsible staff + reason; chip “Retained · owned by …”. |
| Reopen | New audited action only; UI must not rewrite history (spec 03). |

---

## Developer handoff notes

- Implement **explicit UI states** (shared six + empty + conflict), not one happy-path mock.
- Allowed resolutions are a **server-provided** list per case; do not hard-code a megamenu that implies guardian grants.
- Mask custody detail; show blocked + named owner.
- Coordinate API (`ExceptionCase`, resolve endpoints) with RG Architect / RG RCC; design owns this matrix + tokens vocabulary.
- **Do not block** RCC Live polish on this docs slice — RG-016 implementation remains backlog until Coordinator assigns RCC.
- No bay UI; synthetic data only; no invented SVG.
