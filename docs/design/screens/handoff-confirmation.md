# Screen states — Handoff confirmation

**Surface:** TeacherView → Pickup staff workspace → active visit / handoff list (and Enhanced verification when mode requires)  
**Specs:** `08_TeacherView_Two_Modes.md`, `05` concepts via PRD-003/010, PRD-006  
**Modes:** Standard (no mandatory driver verification) vs Enhanced (verify driver / scan delegate QR before commit).  
**Role:** Pickup staff (not a mode). Classroom teachers see results without unnecessary pickup authority.  
**Data:** Synthetic / fictional only.

## Distinction developers must preserve

| Concept | UI meaning |
|---------|------------|
| Staging ready | Classroom marked student ready — **not** collected |
| QR validated | Scan accepted — **not** durable permission by itself |
| Driver verified | Enhanced verification evidence recorded |
| Release commit pending | Authorization commit in flight |
| Physical handoff completed | Staff confirmed actual handoff under school procedure |
| Vehicle match | Not driver identity |

Recheck authorization at commit; a green badge from a previous scan is **not** durable permission (specs/08). If driver or visit changes, verification becomes invalid.

---

## State matrix

### 1. Normal

| Aspect | Requirement |
|--------|-------------|
| List | Ready students against active visit/batch; explicit student identity context. |
| Standard | Confirm handoff with short confirmation step; large action button. **No** mandatory driver-verification task. Existing holds still block. |
| Enhanced | Confirm intended driver; scan delegation QR if present; record school-approved verification evidence. Show distinct chips: QR validated · driver verified · release commit pending · physical handoff completed. |
| Bus/walker | Method-specific confirmation — do not borrow vehicle identification as release evidence (PRD-009). |
| Tokens | `screenState.normal` + action lifecycle colors. |
| Safeguard | Avoid bulk mark-collected. Individual release decisions. |

**Fictional sample:** Visit “Lane A · Batch 3 · Family Rivera (synthetic)”.

### 2. Stale

| Aspect | Requirement |
|--------|-------------|
| Trigger | Visit membership changed; verification invalidated; another operator committed; version skew. |
| Presentation | Stale warning on visit header; disable Confirm until refresh. |
| Behavior | Mid-flow revocation / driver change clears prior verify chips and forces re-check. |
| Tokens | `screenState.stale`. |
| Race | Revocation racing release: show server outcome; never invent “prevented” if already committed — alert school path per specs/09 for parent/delegate analogs. |

### 3. Error

| Aspect | Requirement |
|--------|-------------|
| Trigger | Commit timeout, scanner hardware error after click, unknown request outcome. |
| Presentation | Error with Retry; keep student context visible. |
| Behavior | Lost connection after click: recover unknown outcomes using **original request ID**. Failed scanner → operator-assisted route that still calls **same validation API**; typing a name/token cannot bypass eligibility. |
| Tokens | `screenState.error`. |
| Camera | Camera denial is a specific error with guidance — not a silent fallback to weaker rules. |

### 4. Denied

| Aspect | Requirement |
|--------|-------------|
| Trigger | Hold; unauthorized role; Enhanced expired/revoked/blocked; invalid QR; wrong window; insufficient verification. |
| Presentation | Denied panel with actionable next step (Exception, contact RCC, wait for classroom). |
| Behavior | Confirm control disabled with prerequisite text. Backend must reject even if button state is manipulated (acceptance specs/08). |
| Tokens | `screenState.denied`. |
| QR states to support (Enhanced) | expired, revoked, consumed, wrong-window, unavailable, already-in-progress (align with delegate web language where shared). |

### 5. Offline

| Aspect | Requirement |
|--------|-------------|
| Trigger | Network loss on pickup device. |
| Presentation | Offline banner; do not present a fake “collected” optimistic state. |
| Behavior | **Do not** queue release commands for automatic background execution while offline. Enhanced release requires online authority when policy says so (OPEN_DECISIONS D07 simulation default). On reconnect, revalidate before commit. |
| Tokens | `screenState.offline`. |
| Session | Expired staff session → re-auth; photos cleared on sign-out / kiosk timeout. |

### 6. Loading

| Aspect | Requirement |
|--------|-------------|
| Trigger | Opening visit; verification commit in flight; QR renew. |
| Presentation | Button shows pending/loading; chips show “Release commit pending” distinctly from physical completed. |
| Behavior | Skeleton for handoff list on first paint. Reduced-motion: no spinner animation required. |
| Tokens | `screenState.loading` + `action.pending`. |

---

## Confirmation dialog requirements

1. Restate student permitted display name + visit/batch context.  
2. Restate mode (Standard / Enhanced).  
3. If Enhanced, restate verification status.  
4. Primary: Confirm handoff. Secondary: Cancel (focus returns to Confirm control).  
5. After success: show **physical handoff completed**; classroom sees result without gaining pickup authority.

## Developer handoff notes

- Ship this matrix as acceptance criteria for RG Teacher (RG-009), not a single mockup image.
- Coordinate Enhanced QR visuals with Parent/delegate work later; shared state names preferred.
- No pickup-bay UI on this screen.
