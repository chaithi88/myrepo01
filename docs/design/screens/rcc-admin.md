# Screen states — RCC Admin

**Surface:** RideGuard Control Center → Admin workspace  
**Specs:** `07_RCC_Application.md` (Admin workspace), `01_Product_Requirements.md` (PRD-006; mode pinning; roles), `18_API_Permissions_and_Configuration.md` (roles + configuration knobs), `05_Authorization_QR_and_Offline.md`, `04_Data_Model_and_API.md` (PolicyRevision / retention), `12_Security_Privacy_and_Review.md` (audit)  
**Backlog:** RG-016 (Exceptions / Admin / closure) — **design support only** (TASK-P2-031). Docs-first; **only what specs support** — do not invent product modules, dashboards, or bay tools.  
**Modes:** Exactly **Standard Mode** and **Enhanced Security Mode**. School administrator may configure the **next** session’s mode. Changing a **live** session requires pause → reconcile active visits → audit → explicit resume; **never** downgrade automatically after a failure (PRD / spec 01).  
**Roles ≠ modes:** District admin, school admin, RCC operator, exception operator, support (time-limited), etc. Device identities cannot act as human operators.  
**Forbidden:** Pickup-bay assignment UI; unaudited edits to custody restrictions; feature flags that disable server authorization checks (spec 18); decorative “analytics wall” inside Admin that substitutes for specs/15 reporting later.  
**Brand:** Navy `#001C49`, teal `#008B8B`, accent `#00A86B`; chrome logo `packages/ui/assets/rideguard-kit-logo.png` (no invented SVG).  
**Data:** Synthetic / fictional only in samples.

## Layout baseline (all states)

Persistent header (shared with Live / Exceptions): school, dated session (when a session is open), **pinned mode (text + badge)** for the active or previewed session, local/cloud connectivity, critical health, operator identity. Protect school switching (spec 07).

Admin body is a **configuration workspace**, not Live queues:

| Region | Content |
|--------|---------|
| Nav / sections | Spec-backed sections only (see catalog below). |
| Editor | Form or table for the selected section with field-level validation. |
| Preview & activation | **Configuration preview** + **activation time** (spec 07). Show which policy/configuration **revision** will activate. |
| Audit strip | Last change: actor, timestamp, reason (when required), before→after revision ids. |

High-impact saves show the target school / session / revision prominently. Disabled controls **explain the missing prerequisite** (role, live-session lock, missing secondary approval).

Action lifecycle on consequential saves/activations: **pending → committed | failed**.

---

## Spec-backed Admin catalog (do not invent beyond this)

From spec 07 Admin workspace + supporting configuration language in specs 01 / 18 / 04:

| Section | What operators manage | Guardrails (from specs) |
|---------|----------------------|-------------------------|
| School timezone & calendars | IANA timezone; school calendar; cutoff windows | Timezone required; **no silent browser-timezone substitution** (spec 18). Calendar/cutoffs required before real scheduling. |
| Modes for **future** sessions | STANDARD vs ENHANCED_SECURITY for upcoming dated sessions | Mode pinned at session start. Live change = pause + reconcile + audit + resume — never auto-downgrade (spec 01). |
| Roles & memberships | Staff role assignments within school | UI visibility ≠ authorization (spec 18). Support access expires and is audited. |
| Class assignments | Teacher ↔ class / roster linkage for staging scope | Classroom staff only see assigned students (cross-link Teacher matrices). |
| Pickup policies | School release / pickup policy knobs within approved templates | School release policy and custody handling need **school-owner approval** before real use (spec 01). |
| Batch capacities | Positive integer per lane | Synthetic default may be 6; bounded by commissioned physical layout (spec 18). **No bay assignment UI.** |
| Device / zone mappings | Enrolled devices ↔ lanes/zones | Device enrollment identity must match; devices are not human operators. |
| Vehicle / tag enrollment | School-side enrollment records (staff tooling) | Distinct from Parent self-service vehicles matrix; do not show other schools’ vehicles. |
| Authorized relationships | School-recorded relationship / approval tooling | Prevent **unaudited** edits to **custody restrictions** (spec 07). Mask sensitive restriction detail for roles without need-to-know. |
| Integration jobs | Job status / trigger within approved integrations | Failed jobs show retryable vs needs-admin; no silent production outreach from dev (related: website pilot form rules in spec 10 — do not conflate). |
| Message templates | Staff/family message templates | Privacy-aware; no student names in unauthenticated previews. |
| Retention configuration | Retention categories / durations | Approved by school/privacy owner before production; test data cleared by development policy (spec 18). |
| Audit exports | Export requests for audit events | Restricted write paths; record actor, scope, reason, state version, policy revision, request ID, outcome (spec 12). Application append-only ≠ tamper-proof against DB admins — say so in UI help, don’t claim otherwise. |
| Edge software versions | View / schedule edge software version alignment | Controller epoch server-managed, **never user-editable** (spec 18). `SIGNAL_ACTUATION_ENABLED` remains false in uncommissioned environments — Admin must not present a casual “enable live signals” toggle without commissioned gates. |

**Out of scope for this matrix (do not invent):** marketing CMS, full analytics product (spec 15 later), Parent mobile feature flags that bypass server authz, pickup-bay maps, inventing a third mode.

---

## Shared screen-state matrix

### 1. Normal

| Aspect | Requirement |
|--------|-------------|
| Connectivity | Header healthy; mode badge shows pinned live mode **or** “Next session: …” when editing future mode. |
| Editor | Fields valid; Preview shows pending revision diff summary (human-readable, synthetic sample data). |
| Activation | Primary **Activate at …** / **Save draft** per section rules. Live-session-restricted sections soft-locked with explanation. |
| Tokens | `screenState.normal`. |
| A11y | Section nav + fields keyboard reachable; focus returns after activate dialog. |

**Fictional sample:** “Lincoln Elementary (synthetic) · Admin · School TZ America/Chicago · Next session 2026-10-03 · Enhanced Security Mode (preview)”.

### 2. Empty

| Aspect | Requirement |
|--------|-------------|
| Trigger | Section has no rows yet (e.g. no device mappings, no templates). |
| Presentation | Honest empty: “No devices enrolled (synthetic)” + allowed primary CTA if role permits. Distinct from denied and loading. |
| Behavior | Empty enrollment ≠ permission to skip commissioning gates for signals. |

### 3. Stale

| Aspect | Requirement |
|--------|-------------|
| Trigger | Another admin saved a newer policy revision; tablet idle; websocket gap. |
| Presentation | Stale banner + **Refresh**. Soft-disable Activate until versions align. |
| Behavior | Save with stale expectedVersion → **conflict**. Refresh reconstructs committed configuration; **does not** replay the mutation (spec 07). Never replay stale release/signal commands as a side-effect of Admin reconnect (PRD-010). |
| Tokens | `screenState.stale`. |

### 4. Error

| Aspect | Requirement |
|--------|-------------|
| Trigger | Save/activate timeout, 5xx, validation rejected by server, export job failure. |
| Presentation | Retryable vs non-retryable error; `action.failed` on the control. |
| Behavior | Keep last committed revision visible. Do not show optimistic “Activated” without server commit. |
| Tokens | `screenState.error`. |
| Privacy | Errors omit secrets, raw tokens, and unnecessary student PII. |

### 5. Denied (forbidden)

| Aspect | Requirement |
|--------|-------------|
| Trigger | Caller lacks school-admin (or delegated) scope; support role outside time-limited grant; attempt to edit live-session policy without pause/reconcile privileges; attempt unaudited custody restriction edit; district admin lacks school-scoped grant for this school. |
| Presentation | Denied panel with reason category; link to named responsible admin when known. |
| Behavior | Hide or disable controls honestly; **UI visibility is not authorization** (spec 18). |
| Tokens | `screenState.denied`. |

### 6. Offline / unavailable

| Aspect | Requirement |
|--------|-------------|
| Trigger | Cloud Admin API unavailable; local edge unreachable when section requires it (device versions). |
| Presentation | Offline/unavailable banner; last-known config labeled with timestamp if shown. |
| Behavior | Do not queue policy activations or custody edits for automatic replay after reconnect. On reconnect, revalidate revisions before commit. |
| Tokens | `screenState.offline`. |

### 7. Loading

| Aspect | Requirement |
|--------|-------------|
| Trigger | Section hydrate; revision diff fetch; activate in flight (`pending`). |
| Presentation | Skeletons for nav + form; do not flash empty as truth. |
| Behavior | Reduced-motion: static “Loading” text. |
| Tokens | `screenState.loading`. |

### 8. Conflict

| Aspect | Requirement |
|--------|-------------|
| Trigger | expectedVersion mismatch; concurrent admin edit; school switch mid-save; live session state changed underfoot. |
| Presentation | Conflict dialog with server revision summary + **Reload** primary. |
| Behavior | No silent merge of custody or mode fields. |

### 9. Live-session restricted (domain)

| Aspect | Requirement |
|--------|-------------|
| Trigger | Operator opens a security-critical setting while a session is live (mode, pickup policy, custody restriction, signal-related capacity that would alter active movement rules). |
| Presentation | Lock banner: “Live session — pause and reconcile before changing this policy” with links to Live pause guidance. Show read-only current revision. |
| Behavior | Changing live mode requires **pause → reconcile active visits → audit → explicit resume** (spec 01). Never offer one-click “switch to Standard because Enhanced failed”. |
| Tokens | Present as specialized denied/lock using `screenState.denied` styling + explicit copy (not a third mode). |

---

## Mode configuration UX (future vs live)

| Scenario | UI |
|----------|----|
| Future session mode | Editable STANDARD / ENHANCED_SECURITY with preview + activation time; mode badge uses text + icon (not color alone). |
| Live session mode change | Wizard-like confirmations only after pause evidence; show visit reconciliation checklist; require reason; write audit event; resume is explicit. |
| Failure during Enhanced | Do **not** auto-downgrade; show failure on Live/Exceptions and keep pinned mode text honest. |

---

## Custody restrictions (Admin)

| Rule | UI requirement |
|------|----------------|
| Edits | Require authenticated school-admin (or policy-approved role), reason, before/after, new policy revision. |
| Unaudited edits | **Prevented** (spec 07) — no hidden PATCH without audit strip. |
| Display | Mask sensitive detail from roles that only need “release blocked”; Exceptions links named owner. |
| Real-use gate | Copy notes school-owner approval required before real use (spec 01) — do not mark synthetic pilot policy as production-approved. |

---

## Developer handoff notes

- Implement shared six states + empty + conflict + live-session restricted lock — not one settings mock.
- Section catalog above is the **ceiling** for P2-031 design; new sections need spec/ADR updates via Architect, not Design invention.
- Activation always shows **preview + activation time + revision id**.
- Coordinate PolicyRevision / membership APIs with RG Architect / RG RCC / RG Backend; design owns this matrix.
- **Do not block** RCC on Admin polish — docs only; no `apps/rcc` edits in this task.
- No bay UI; synthetic data only; no invented SVG; D07 Enhanced offline freshness remains open and is **not** decided here.
