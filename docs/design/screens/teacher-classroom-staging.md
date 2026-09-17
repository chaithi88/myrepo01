# Screen states — Teacher classroom staging

**Surface:** TeacherView → classroom workspace → active dismissal / staging board  
**Specs:** `08_TeacherView_Two_Modes.md`, PRD-001/002/003/006  
**Modes:** Session-pinned Standard or Enhanced. Teacher **cannot** change school mode.  
**Roles:** Classroom teacher workspace (pickup staff is a separate workspace).  
**Data:** Synthetic / fictional only. Show only assigned students unless a broader role is granted.

## Screen content baseline

Classroom cards: permitted name/photo, grade/class, pickup method, staging status, request age, sibling coordination indicator, concise hold reason.  
**Avoid:** unrelated family phone numbers, vehicle ownership data, sensitive restriction narratives.

Process (Standard): staging request arrives → teacher acknowledges → prepares → marks **ready** or **held** (reason). Acknowledgement and physical readiness are **separate**. Teacher readiness never means collected.

Enhanced: each student also shows actionable authz consequence (`pending` / `verified` / `expired` / `revoked` / `blocked`). Identity details and verification controls stay with authorized pickup verifiers — classroom sees consequence, not unnecessary identity tooling.

---

## State matrix

### 1. Normal

| Aspect | Requirement |
|--------|-------------|
| Board | Highlights students with active staging requests; readable visual cue; optional school-controlled sound (not required). |
| Actions | Acknowledge request; mark ready; mark held + reason. Large touch targets. |
| Mode | Header shows Standard or Enhanced text badge. |
| Remaining | Remaining-student list reflects **committed** records only. |
| Tokens | `screenState.normal`; staging status chips separate from Enhanced authz chips. |

**Fictional sample:** “Ms. Rivera · Room 12 (synthetic) · Enhanced Security Mode”.

### 2. Stale

| Aspect | Requirement |
|--------|-------------|
| Trigger | Board open across versioned staging updates; tablet slept; missed events. |
| Presentation | Stale chip on board header + “Refresh roster”. Dim cards until refresh if versions diverge. |
| Behavior | Acting on a superseded request returns conflict; recover with original request ID. Do not assume ready from a stale green badge. |
| Tokens | `screenState.stale`. |
| Sibling | Sibling waiting elsewhere: show indicator without exposing other room’s full roster. |

### 3. Error

| Aspect | Requirement |
|--------|-------------|
| Trigger | Acknowledge/ready/held mutation fails or times out. |
| Presentation | Inline error on the student card + Retry. Preserve local draft reason text for held. |
| Behavior | Unknown outcome → show pending until server result; reconcile by request ID (specs/08). |
| Tokens | `screenState.error` on affected card or banner. |

### 4. Denied

| Aspect | Requirement |
|--------|-------------|
| Trigger | Unassigned classroom; student not in teacher scope; hold blocks progression; Enhanced blocked/revoked/expired where classroom action would mislead. |
| Presentation | Denied/hold state with concise reason; no sensitive custody essay. |
| Behavior | Cannot mark ready in a way that implies release authority. Release decisions stay individual — batch readiness may summarize but not bulk-release. |
| Tokens | `screenState.denied`. |
| Enhanced | Classroom sees “verification required / blocked” consequence; no fake verify button for unauthorized role. |

### 5. Offline

| Aspect | Requirement |
|--------|-------------|
| Trigger | Connectivity loss on staff tablet. |
| Presentation | Offline banner; last-known board labeled with timestamp. |
| Behavior | **Never** queue release commands for automatic background execution while offline. Pending acknowledgements wait for server outcome. Device loss / sign-out clears photos. |
| Tokens | `screenState.offline`. |

### 6. Loading

| Aspect | Requirement |
|--------|-------------|
| Trigger | Sign-in → school/class hydrate; new staging event fetch. |
| Presentation | Skeleton cards; avoid empty-state “No students” until load completes. |
| Behavior | Connectivity + session status visible as soon as known. |
| Tokens | `screenState.loading`. |

---

## Empty vs denied vs loading (do not conflate)

| Condition | UI |
|-----------|----|
| Loading | Skeletons |
| Truly no staging requests | Empty: “No staging requests right now” |
| Denied scope | Denied: “This class isn’t assigned to you” |
| Held student | Held chip + reason; still on board |

## Developer handoff notes

- Separate controls: **Acknowledge** ≠ **Ready** ≠ **Collected** (collected is handoff screen).
- Undo cannot erase a handoff — audited correction only (applies once handoff exists).
- Indoor displays are a different surface (read-only); out of this screen’s matrix but must not show full-school photo grids.
