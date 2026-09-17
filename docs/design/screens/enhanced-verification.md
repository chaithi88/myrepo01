# Screen states — Enhanced verification

**Surface:** TeacherView → Pickup staff workspace → Enhanced driver / delegation verification (alongside handoff)  
**Specs:** `08_TeacherView_Two_Modes.md`, `05_Authorization_QR_and_Offline.md` concepts, PRD-003/006/010  
**Modes:** **Enhanced Security Mode only** for mandatory verification. Standard Mode has **no** mandatory driver-verification task (do not show this flow as required in Standard).  
**Role:** Pickup staff / authorized verifier — **not** a mode. Classroom teachers see authz **consequence** chips only; they do not get identity tooling.  
**Related:** [handoff-confirmation.md](./handoff-confirmation.md), [teacher-classroom-staging.md](./teacher-classroom-staging.md)  
**Data:** Synthetic / fictional only. Minimize student display fields.

## Modes ≠ roles (do not conflate)

| Concept | UI rule |
|---------|---------|
| Enhanced Security Mode | Session-pinned; header text + badge; staff cannot toggle school mode from TeacherView. |
| Pickup staff role | May open verification controls when authorized. |
| Classroom teacher role | Sees `pending` / `verified` / `expired` / `revoked` / `blocked` **consequence** only — no fake Verify button. |
| Standard Mode | Hide or disable mandatory verification tasks; existing holds still block handoff. |

## Distinctions developers must preserve

| Concept | Meaning |
|---------|---------|
| Authz **pending** | Backend has not yet recorded acceptable verification for this student/visit. |
| Authz **verified** | School-approved verification evidence recorded for current driver/visit. |
| Authz **expired** | Prior verification or grant past validity; re-verify required. |
| Authz **revoked** | Grant or verification withdrawn; release disabled → exception path. |
| Authz **blocked** | Policy/hold/restriction blocks release; show concise reason, mask sensitive custody narrative. |
| QR validated | Scan accepted for eligibility check — **not** durable permission alone. |
| Driver verified | Evidence recorded — still recheck at release commit. |
| Release commit pending | Authorization commit in flight (`action.pending`). |
| Physical handoff completed | Separate from verification (`action.physical`). |
| Vehicle match | **Not** driver identity. |

Shared screen-state vocabulary with W1-002: `normal` · `stale` · `error` · `denied` · `offline` · `loading` (`SCREEN_STATES` / `screenState.*` tokens).

Enhanced authz chip vocabulary (spec 08): `pending` · `verified` · `expired` · `revoked` · `blocked`.  
Keep these **visually and semantically separate** from action-lifecycle `pending` (use labels “Verification pending” vs “Release commit pending”).

---

## Layout baseline (all states)

- Persistent header: school, dated session, **Enhanced Security Mode** text badge, connectivity, operator identity.
- Visit context: lane/batch/family identifier (permitted), vehicle description if shown — **never** label a recognized vehicle as an authorized driver.
- Per-student rows: permitted display name/photo (staff-scoped), authz chip, verification controls when role allows.
- Scanner / evidence panel: school-approved methods only — **do not invent certifications** (no fake “DMV verified”, “biometric certified”, etc.).
- Photos cleared on sign-out / kiosk timeout.

**Fictional sample header:** “Lincoln Elementary (synthetic) · Session 2026-09-17 · Enhanced Security Mode · Pickup staff · Connected”.

---

## Shared screen-state matrix

### 1. Normal

| Aspect | Requirement |
|--------|-------------|
| Presentation | Visit list with per-student authz chips; Verify / Scan QR actions enabled when prerequisites met. |
| Behavior | Confirm intended driver; scan delegation QR if present; record school-approved evidence; chips update from server truth. Recheck authorization at release commit — a prior green badge is not durable permission. |
| Tokens | `screenState.normal`; authz chips use Enhanced vocabulary; lifecycle chips use `action.*`. |
| Privacy | Show only students on this visit/batch; no schoolwide roster; no unrelated family phones. |
| A11y | Large touch targets; status = text + icon; keyboard can reach Verify and Confirm. |

### 2. Stale

| Aspect | Requirement |
|--------|-------------|
| Trigger | Visit membership changed; driver changed; another operator verified/revoked; client etag older than server. |
| Presentation | Stale banner: “Verification view may be out of date” + **Refresh**. Soft-disable Verify / Confirm until refresh. |
| Behavior | Mid-flow driver or visit change **invalidates** prior verify chips and forces re-check. Do not keep a stale `verified` chip as actionable. |
| Tokens | `screenState.stale`. |

### 3. Error

| Aspect | Requirement |
|--------|-------------|
| Trigger | Verification API timeout/5xx; scanner hardware failure after intent; unknown request outcome. |
| Presentation | Error banner/inline with Retry; keep student + visit context visible. |
| Behavior | Recover unknown outcomes with **original request ID**. Failed scanner → operator-assisted route that still calls the **same validation API**; typing a name/token cannot bypass eligibility. Camera denial is a specific error with guidance — not a silent weaker path. |
| Tokens | `screenState.error` + `action.failed` on the failed control. |
| Privacy | Error copy must not dump student PII or raw QR secrets into on-screen logs. |

### 4. Denied

| Aspect | Requirement |
|--------|-------------|
| Trigger | Wrong role; Standard session (no mandatory Enhanced task); authz `expired` / `revoked` / `blocked`; invalid QR (see delegate QR states); policy hold. |
| Presentation | Denied panel with reason category + next step (Exceptions / RCC / wait). Confirm/Verify disabled with prerequisite text. |
| Behavior | Backend remains authority — UI denial cannot be bypassed by enabling a button. Route invalid delegation to Exceptions (“reject invalid delegation”) as in RCC. |
| Tokens | `screenState.denied`. |

### 5. Offline

| Aspect | Requirement |
|--------|-------------|
| Trigger | Network loss on pickup device. |
| Presentation | Offline banner; last-known authz chips labeled with timestamp if shown. |
| Behavior | **Never** queue release or verification commits for automatic background execution while offline. Enhanced release requires online authority when policy says so (OPEN_DECISIONS **D07**). On reconnect: revalidate before commit. |
| Tokens | `screenState.offline`. |

### 6. Loading

| Aspect | Requirement |
|--------|-------------|
| Trigger | Opening visit; verification commit in flight; QR renew/validate round-trip. |
| Presentation | Skeletons for student rows; Verify button shows pending; do not flash empty “no students” as truth. |
| Behavior | Distinguish “Verification pending” (authz) from “Release commit pending” (lifecycle). Honor `prefers-reduced-motion`. |
| Tokens | `screenState.loading` + `action.pending` as applicable. |
| Focus | Live/loading updates must not steal focus. |

---

## Enhanced authz consequence matrix (spec 08)

These chips appear on pickup verification **and** (consequence-only) on classroom staging. Same names everywhere.

### A. Pending

| Aspect | Requirement |
|--------|-------------|
| Meaning | No acceptable verification recorded yet for this student under the current visit/driver. |
| Presentation | Chip “Verification pending” (icon + text). Primary CTA: Verify / Scan when role allows. |
| Classroom | Consequence only — “Verification required”; no identity controls. |
| Release | Confirm handoff stays disabled until policy-satisfied verified state (or approved exception). |

### B. Verified

| Aspect | Requirement |
|--------|-------------|
| Meaning | School-approved evidence recorded for **current** driver/visit. |
| Presentation | Chip “Driver verified” distinct from “QR validated” if both apply. |
| Behavior | Still recheck at commit. If driver or visit changes → leave verified (treat as stale/invalid). |
| Safeguard | Do not treat vehicle LPR match as verified driver. |

### C. Expired

| Aspect | Requirement |
|--------|-------------|
| Meaning | Prior verification or delegation grant past validity window. |
| Presentation | Chip “Verification expired” / “Grant expired”; prompt re-verify or renew path. |
| Behavior | Disables release; may open exception. Align copy with delegate-web **expired** where the grant is a QR. |

### D. Revoked

| Aspect | Requirement |
|--------|-------------|
| Meaning | Grant or verification withdrawn by parent/school/system. |
| Presentation | Chip “Revoked”; denied-style emphasis; link to Exceptions. |
| Behavior | Disables release. If revocation races a commit already accepted, show **server committed outcome** — do not invent “pickup prevented” (align with specs/09). |

### E. Blocked

| Aspect | Requirement |
|--------|-------------|
| Meaning | Hold, restriction, or policy block — not merely “not yet verified”. |
| Presentation | Chip “Release blocked” + concise reason; **mask** sensitive restriction narratives from staff who only need the block. |
| Behavior | No Verify shortcut that implies override without authorized exception workflow. |

---

## Empty vs denied vs loading vs blocked

| Condition | UI |
|-----------|----|
| Loading | Skeletons |
| Visit has no students ready | Empty: “No students ready for verification” |
| Wrong role / Standard mode | Denied or hidden mandatory task — not an empty list |
| Authz blocked | Blocked chip on the student row; student remains visible |
| Scanner unavailable | Error with assisted path — not Standard-mode fallback |

## Developer handoff notes

- Implement **shared six screen states** plus the **five Enhanced authz chips** — not one happy-path mock.
- Coordinate QR failure visuals with [delegate-qr.md](./delegate-qr.md) (shared names: expired, revoked, consumed, wrong-window, unavailable, already-in-progress).
- No pickup-bay UI. No invented identity certifications.
- Brand: RideGuard Kit / Safelane (D03 theme accepted); raster mark interim — official vector SVG welcome when supplied.
- Acceptance cues from specs/08: invalid QR, mid-flow revocation, lost connection after click, expired staff session, camera denial — same backend guard rejects manipulated UI.
