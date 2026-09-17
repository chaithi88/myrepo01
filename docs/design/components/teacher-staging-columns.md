# Component — Teacher PREPARE / READY / NEXT BATCH columns

**Surfaces:** TeacherView classroom workspace + classroom/indoor signage (read-only)  
**Specs:** `08_TeacherView_Two_Modes.md`, PRD-001/002/003/006; matrices [teacher-classroom-staging.md](../screens/teacher-classroom-staging.md), [handoff-confirmation.md](../screens/handoff-confirmation.md)  
**Brand:** Master Reference slides “PREPARE (teal) / READY (blue) / NEXT BATCH (navy)”  
**Logo chrome:** `packages/ui/assets/rideguard-kit-logo.png` (slide-crop mark superseded; do not invent SVG)  
**Modes:** Session-pinned Standard or Enhanced. Teacher **cannot** change school mode.  
**Roles:** Classroom teacher (interactive board) vs pickup staff (handoff, not this board) vs display account (read-only). Roles ≠ modes.  
**Data:** Synthetic / fictional only. Assigned students only unless a broader role is granted.

## Purpose

A three-column staging board that tells a classroom **who to prepare now**, **who is next to go**, and **who follows** — without implying collection, driver identity, or pickup-bay assignment.

This component visualizes classroom staging progress. It does **not** commit handoff. Acknowledgement and physical readiness stay **separate** actions on TeacherView. Indoor displays may render the same columns but **cannot** acknowledge that a teacher physically prepared a student.

## Anatomy

```
+-- TeacherView / signage chrome (logo + class + date/TZ + mode) --------------+
|                                                                              |
|  +-- PREPARE ----------+  +-- READY ---------------+  +-- NEXT BATCH --------+|
|  | Get Ready   (12)    |  | Next to Go             |  | After This           ||
|  | teal header         |  | blue header            |  | navy header          ||
|  | name list           |  | featured student       |  | name list            ||
|  |                     |  | method / visit cue     |  |                      ||
|  +---------------------+  +------------------------+  +----------------------+|
+------------------------------------------------------------------------------+
```

| Region | Content |
|--------|---------|
| Chrome | Official logo, class/room (permitted), school-local date/time, **mode text badge**, connectivity. |
| Column header | Title + short subtitle + optional count. Color is **not** the only identifier — text is required. |
| PREPARE body | Students with active staging requests who are not yet ready: permitted display name, optional photo (staff/display policy), request age, sibling indicator, hold chip. |
| READY body | Featured “next to go” student (larger card): name, grade/class, visit/lane cue if school shares it, parent-arriving **broad** status. Not a vehicle-as-driver claim. |
| NEXT BATCH body | Upcoming students after the current ready set. Summary of the next locked batch membership when known — **not** a bulk-release control. |
| Teacher actions (workspace only) | Acknowledge · Mark ready · Mark held + reason. Hidden on signage. |
| Authz (Enhanced) | Consequence [status chips](./status-chips.md) on the student row; no fake Verify for classroom role. |

**Logo:** `packages/ui/assets/rideguard-kit-logo.png` in header chrome. `packages/ui/assets/rideguard-kit-mark-from-slide.png` is superseded. No invented SVG.

## Token bindings

Column header colors bind **existing** tokens (brand slides: PREPARE teal / READY blue / NEXT BATCH navy). No new hex.

| Column | Header bg | Header fg | Binding |
|--------|-----------|-----------|---------|
| **PREPARE** — Get Ready | `--rg-color-brand-secondary` `#008B8B` | `--rg-color-brand-on-secondary` `#FFFFFF` | Teal kit accent |
| **READY** — Next to Go | `--rg-color-severity-info` / `--rg-color-signal-requested` `#4A6FA5` | `#FFFFFF` (on-primary equivalent) | Existing info/signal blue — closest token to slide “READY blue” |
| **NEXT BATCH** — After This | `--rg-color-brand-primary` `#001C49` | `--rg-color-brand-on-primary` `#FFFFFF` | Navy chrome |

| Part | Token |
|------|-------|
| Page canvas | `--rg-color-bg-canvas` `#F4F7FA` |
| Student rows / featured card | `--rg-color-bg-surface` `#FFFFFF`; radius `--rg-radius-md` |
| Name text | `--rg-color-text-primary` `#001C49` |
| Meta (grade, request age) | `--rg-color-text-secondary` / muted |
| Focus | `--rg-color-focus-ring` `#008B8B` |
| Touch | `--rg-touch-min` `2.75rem` |
| Staging chips | [status-chips.md](./status-chips.md) family H |
| Mode badge | `modeVisuals.*` |
| Screen states | `screenStateVisuals.*` |

Body of each column is a light surface; **only the header** uses the column color so student names keep navy-on-white contrast.

## Variants

| Variant | Surface | Interaction |
|---------|---------|-------------|
| Teacher workspace | Tablet / desktop TeacherView | Acknowledge / Ready / Held; large touch targets. |
| Classroom signage | Indoor display account | Read-only names + safe staging instructions + freshness. No photos grid of the whole school. No acknowledge control. |
| Compact tablet | TeacherView list (brand “TeacherView” phone/tablet) | Same three states as rows (`READY` / `NEXT`) if horizontal columns don’t fit; labels still PREPARE / READY / NEXT BATCH — do not rename to “lane 1/2/3”. |
| Enhanced overlay | Either | Authz consequence chips on rows; identity tooling stays with pickup verifiers. |
| Standard | Either | No mandatory verification chips. Holds still block ready-as-release fiction. |

There is **no** pickup-bay column variant.

## States

The board follows the classroom staging six-state matrix. Empty ≠ denied ≠ loading.

### 1. Normal

| Aspect | Requirement |
|--------|-------------|
| Board | Highlights students with active staging requests; PREPARE list + optional school-controlled sound (not required). |
| READY | At most the current next-to-go set; featured card is not “collected”. |
| NEXT BATCH | Upcoming names from committed batch plan; count is informational. |
| Tokens | `screenState.normal`. |

### 2. Stale

| Aspect | Requirement |
|--------|-------------|
| Presentation | Board-header **Stale** chip + “Refresh roster”. Dim cards; do not hide names. |
| Behavior | Acting on a superseded request returns conflict; recover with original request ID. Do not assume ready from a stale green READY header. |
| Tokens | `screenState.stale`. |

### 3. Error

| Aspect | Requirement |
|--------|-------------|
| Presentation | Inline error on the affected student card + Retry. Preserve held-reason draft. |
| Behavior | Unknown outcome → pending until server result; reconcile by request ID. |
| Tokens | `screenState.error` on card or banner. |

### 4. Denied

| Aspect | Requirement |
|--------|-------------|
| Presentation | Denied/hold with concise reason; no sensitive custody essay. Unassigned class: “This class isn’t assigned to you” — not an empty PREPARE column. |
| Behavior | Cannot mark ready in a way that implies release authority. Batch column may summarize; release stays individual (no bulk mark-collected). |
| Enhanced | “Verification required / blocked” consequence only. |
| Tokens | `screenState.denied`. |

### 5. Offline

| Aspect | Requirement |
|--------|-------------|
| Presentation | Offline banner; last-known board + timestamp. Signage shows connection freshness. |
| Behavior | **Never** queue release commands for automatic background execution. Pending acknowledgements wait for server outcome. Sign-out / kiosk timeout / device loss clears photos. |
| Tokens | `screenState.offline`. |

### 6. Loading

| Aspect | Requirement |
|--------|-------------|
| Presentation | Skeleton rows in all three columns. Headers (PREPARE / READY / NEXT BATCH) stay visible so the layout does not look like an empty day. |
| Behavior | Do not flash “No students” until load completes. |
| Tokens | `screenState.loading`. |

**Empty vs denied vs loading** (do not conflate): loading = skeletons; truly no requests = “No staging requests right now”; denied scope = assigned-class message; held student = Held chip, still on PREPARE.

## Accessibility

- Keyboard (workspace): Acknowledge, Ready, Held, Refresh reachable; focus returns to the initiating control after the hold-reason dialog. Signage has no fake buttons.
- Live board updates do **not** steal focus.
- Touch targets ≥ 44×44 CSS px for every teacher action and student row control.
- Column identity = **text** (PREPARE / READY / NEXT BATCH) + color. Status chips = text + icon.
- Contrast: white labels on teal/blue/navy headers; navy names on white rows. Check `#4A6FA5` header with white text.
- Reduced motion: no auto-scrolling name tickers without a pause control; no column-slide animation; skeletons static.
- Photos: not on public full-school grids; cleared on sign-out / timeout.
- Student names absent from document title.

## Do / Don’t

**Do**

- Keep **Acknowledge ≠ Ready ≠ Collected**.
- Show sibling-waiting as an indicator without exposing another room’s full roster.
- Use the official logo in chrome.
- Label synthetic screenshots honestly.

**Don’t**

- Don’t add a fourth “BAY” column or bay picker.
- Don’t bulk mark-collected from NEXT BATCH.
- Don’t treat READY as physical handoff or as driver verification.
- Don’t let a display acknowledge physical prep (transport ack ≠ teacher ready).
- Don’t use the superseded slide-crop mark or invent SVG.
- Don’t show unrelated family phones, vehicle ownership, or sensitive restriction narratives on cards.

## Synthetic example copy

Fictional — synthetic demo data. “Ms. Rivera · Room 12 · Lincoln Elementary (synthetic) · Thu Sep 17, 2026 · Enhanced Security Mode · Connected”.

| Column | Subtitle | Example names |
|--------|----------|----------------|
| PREPARE | Get Ready | Jordan Quinn · Riley Quinn · Sam Patel (held: “nurse visit — synthetic”) |
| READY | Next to Go | Avery Chen · 1st grade · Visit Lane A · Parent arriving (broad) |
| NEXT BATCH | After This | Morgan Ellis · Chris Rivera · Taylor Brooks |

Teacher actions on Jordan Quinn: **Acknowledge** then **Mark ready**. Pickup staff confirm collection on the handoff screen — not here.

## Developer notes

- Coordinate membership with locked batch records (immutable once locked). NEXT BATCH is a view of plan, not an editor.
- Indoor display: dedicated read-only account; schedule screen clearing after dismissal.
- Undo cannot erase a handoff — audited correction only (handoff screen).
