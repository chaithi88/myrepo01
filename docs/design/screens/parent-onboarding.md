# Screen states — Parent onboarding & relationships

**Surface:** ParentView (responsive parent web first; native Expo parity later) → **Onboarding** (sign-in / invitation accept / school-reviewed linking)  
**Specs:** `09_ParentView_and_Delegate_Web.md` (Onboarding and relationships), `01_Product_Requirements.md` (PRD-006 ParentView family tasks; Parent/guardian role), PRD-010  
**Modes:** Session school mode may be **Standard** or **Enhanced Security** (server-pinned). ParentView does **not** switch school security mode during onboarding. Mode chrome may appear only as informational school context after a link is approved — never as a parent toggle.  
**Roles:** **Parent / guardian** establishing or recovering a relationship — **not** a mode. Temporary delegate uses [delegate-qr.md](./delegate-qr.md). Staff roles use TeacherView/RCC.  
**Related:** [parentview-today.md](./parentview-today.md) (post-link daily plan); [parent-settings.md](./parent-settings.md) (account recovery / school switch after link).  
**Data:** Synthetic / fictional only. **Minimize** student data: do not enumerate arbitrary students; matching surname/email/phone alone must never unlock access (specs/09).

## Modes ≠ roles (do not conflate)

| Concept | UI rule |
|---------|---------|
| Standard / Enhanced Security Mode | School/session policy context only after a relationship exists. Never a parent toggle that invents a third mode or silently changes live dismissal. |
| Parent / guardian role | Sees only invitations and relationships they are party to. |
| Temporary delegate | Separate unauthenticated web — not onboarding. |
| Separated households / multi-school | Different permissions; one child’s link never implies another’s (specs/09). |

## Product boundaries

| Allowed | Forbidden |
|---------|-----------|
| School-issued invitations; school-reviewed account linking | Granting student access from matching surname, email domain, address, or phone alone |
| Auth channel verification (OTP / magic link / SSO as product allows) | Account recovery that bypasses relationship approval |
| Pending school approval / empty-links / restricted visibility states | Fake child roster while pending |
| Multi-school invitation accept with explicit school context | Cross-tenant bleed of child lists |
| Synthetic demo families only | Real student PII, credentials, invitation secrets in docs/demos |
| | Pickup-bay UI; inventing a vector SVG logo |

Shared screen-state vocabulary with W1-002 / W1-005: `normal` · `stale` · `error` · `denied` · `offline` · `loading` (`SCREEN_STATES` / `screenState.*`).

Parent onboarding **domain status** vocabulary (from specs/09 — use these names; do not invent product states):

| Family | Names / meanings |
|--------|------------------|
| Relationship / access | `pending-school-approval` (invitation/linking awaiting school); restricted visibility when policy limits what this guardian sees; approved link → proceed to Today |
| Invitation | School-issued invite presented; expired / already-used / revoked invite → terminal denied-style outcomes without student-existence oracles |
| Auth channel | Channel verified (OTP/link/SSO) **without** implying student access until relationship approved |
| Multi-school | Explicit school context per invitation; switcher only after at least one approved link |

---

## Layout baseline (mobile-first)

1. RideGuard Kit chrome: official raster `packages/ui/assets/rideguard-kit-logo.png` (navy `#001C49`, teal `#008B8B`, accent `#00A86B`). Do not invent SVG.  
2. Short trust copy: school-issued invitation or school-reviewed linking — not open student search.  
3. Auth channel step (sign-in / verify) → relationship step (accept invite / request link) → **pending-school-approval** or approved → Today.  
4. Support / help entry; privacy footer on demos: “Fictional — synthetic demo data”.  
5. No bottom-nav “Today” actions that imply a linked child before approval.

**Fictional sample:** “Harborview Elementary (synthetic) · Invitation for guardian Avery Quinn (demo) · Child relationship: pending school approval — Fictional demo family”.

---

## Shared screen-state matrix

### 1. Normal

| Aspect | Requirement |
|--------|-------------|
| Meaning | Authenticated guardian with a valid invitation flow in progress, or approved link(s) ready to enter Today; connectivity OK; data current. |
| Presentation | Clear step progress (auth → relationship → pending/approved). After approval: CTA to Today. Calm family layout (less dense than RCC). |
| Behavior | Completing auth alone must **not** reveal student roster. Accepting an invite submits for school review when policy requires — show `pending-school-approval` honestly. |
| Tokens | `screenState.normal`. |
| Privacy | Only invitations/relationships for this guardian; no schoolwide student directory. |

### 2. Stale

| Aspect | Requirement |
|--------|-------------|
| Trigger | Client missed school approval/rejection, invite expiry, or multi-device accept; long backgrounded mobile session mid-flow. |
| Presentation | Stale banner: “This invitation status may be out of date” + **Refresh**. Soft-disable consequential submits until refresh. |
| Behavior | Refresh reconstructs committed server state; must not replay accept/link mutations. If refresh shows already-approved, route to Today — do not re-prompt accept as if new. |
| Tokens | `screenState.stale`. |

### 3. Error

| Aspect | Requirement |
|--------|-------------|
| Trigger | 5xx/timeout on invite hydrate, auth verify, or link submit; unknown request outcome. |
| Presentation | Error with Retry; keep last safe step context when possible. |
| Behavior | Retry with same idempotency/request ID where applicable. Never echo invitation tokens, OTP codes, or access tokens in error text. |
| Tokens | `screenState.error`. |

### 4. Denied

| Aspect | Requirement |
|--------|-------------|
| Trigger | Invite expired / revoked / already consumed by another party; school rejected link; session lacks relationship; wrong-school scope. |
| Presentation | Denied / unavailable panel with honest recovery path (support / request new school invite). For public-ish invite edges, avoid oracles that reveal whether arbitrary student IDs exist (specs/09). |
| Behavior | Do not show another household’s children. Account recovery must not bypass relationship approval (specs/09). |
| Tokens | `screenState.denied`. |

### 5. Offline

| Aspect | Requirement |
|--------|-------------|
| Trigger | Parent device loses connectivity mid-onboarding. |
| Presentation | Offline banner; last-known step labeled with time if shown. |
| Behavior | Do not queue blind accept/link replay. On reconnect, revalidate invite and approval status before treating “pending” or “approved” as authoritative (PRD-010). |
| Tokens | `screenState.offline`. |
| Note | **D07** remains open for staff/edge; onboarding must not invent a local “linked” badge while offline. |

### 6. Loading

| Aspect | Requirement |
|--------|-------------|
| Trigger | First invite hydrate; auth verify; post-submit pending poll; school switch after multi-invite. |
| Presentation | Skeletons for invite/relationship cards; logo chrome stable. |
| Behavior | Do not flash empty-links or denied as truth while loading. Honor `prefers-reduced-motion`. |
| Tokens | `screenState.loading`. |
| Focus | Status polls must not steal focus. |

---

## Parent onboarding–specific states (spec 09 — do not invent beyond)

### A. Auth channel verified — relationship not yet approved

| Aspect | Requirement |
|--------|-------------|
| Meaning | Guardian proved control of email/phone/SSO, but student access is not granted. |
| Presentation | Explicit “Signed in — awaiting school link approval” (or equivalent). **Not** a child roster. |
| Behavior | Matching surname/email/phone alone never unlocks student access. |

### B. Pending school approval

| Aspect | Requirement |
|--------|-------------|
| Meaning | Invitation or link request awaits school review (`pending-school-approval`). |
| Presentation | Pending chip + honest “awaiting school review” copy; optional support CTA. |
| Behavior | Do not fabricate approval ETA that implies silent auto-approve. Poll/refresh must reconcile to approved or denied without double-submit. |

### C. Separated households / different permissions

| Aspect | Requirement |
|--------|-------------|
| Meaning | Two guardians may have different visibility for the same synthetic child. |
| Presentation | This guardian sees only their permitted fields; restricted fields omitted — not fabricated. |
| Behavior | Acceptance includes two households with different permissions (specs/09). Never imply the other guardian’s permissions. |

### D. Multi-school invitations

| Aspect | Requirement |
|--------|-------------|
| Meaning | Guardian holds invites or links across schools. |
| Presentation | Explicit school identity per invite; after first approved link, school switcher protects wrong-school actions. |
| Behavior | Switching schools must not bleed child lists across tenants. |

### E. Invite terminal (expired / revoked / already-used)

| Aspect | Requirement |
|--------|-------------|
| Meaning | Invite can no longer establish a relationship. |
| Presentation | Terminal denied-family state with path to request a new school-issued invite. |
| Behavior | No student-existence oracle; no token leakage in copy or logs. |

### F. Reinstall / device change / revoked access (native parity)

| Aspect | Requirement |
|--------|-------------|
| Meaning | Secure OS storage cleared or relationship revoked after prior install (specs/09 native requirements). |
| Presentation | Re-auth + relationship revalidation — not a silent restore of student access from cached roster. |
| Behavior | Test sign-out, reinstall, device change, revoked access (specs/09). Never put student details or access tokens into crash analytics. |

---

## Gap-fill (TASK-P2-020b) — beyond local demo selector

Parent web today ships a **local demo actor picker** (`SignInPanel` / synthetic Bearer) for engineering. That harness is **not** product onboarding. RG Parent must implement the real states below (and A–F above). Do not treat demo actor choice as invite accept, school approval, or relationship creation.

### Demo harness vs product (do not conflate)

| Surface | Allowed use | Forbidden claim |
|---------|-------------|-----------------|
| Local demo actor picker | Synthetic sign-in for Today/dev only (SEC-003/016) | “Onboarding complete”; school-approved link; production auth |
| Product onboarding | School-issued invite / school-reviewed linking per specs/09 | Granting access from surname / email domain / phone alone |

### G. Invite deep-link entry (product)

| Aspect | Requirement |
|--------|-------------|
| Meaning | Guardian opens school-issued invite URL (opaque token). |
| Presentation | School identity (synthetic) + accept/decline; no student roster until policy allows after approval. |
| Behavior | Invalid/expired/revoked/already-used → terminal denied-family (section E). Never echo raw invite secrets in UI/logs. |

### H. Auth channel in flight (OTP / magic link / SSO)

| Aspect | Requirement |
|--------|-------------|
| Meaning | Channel verification running (code sent, link opened, SSO redirect). |
| Presentation | “Check your email/phone” / “Completing sign-in…” — **not** a child list. |
| Behavior | Success → section A (signed in, relationship not yet approved) unless an approved link already exists. Failure → error + retry; no token leakage. |

### I. School link request (no invite in hand)

| Aspect | Requirement |
|--------|-------------|
| Meaning | Guardian requests school-reviewed linking without a live invite (if product allows). |
| Presentation | Minimal form (school + guardian contact); honest “school must review” copy. |
| Behavior | Submit → `pending-school-approval`. Matching directory fields alone never unlock students. |

### J. School rejected link / invite

| Aspect | Requirement |
|--------|-------------|
| Meaning | School denied the relationship or invite. |
| Presentation | Denied panel + support / request-new-invite path — not an empty Today. |
| Behavior | No student-existence oracle; recovery must not bypass approval. |

### K. First-run after approval

| Aspect | Requirement |
|--------|-------------|
| Meaning | At least one relationship approved; first entry to Parent chrome. |
| Presentation | Short confirmation + CTA to Today; optional notification-permission prompt (privacy-aware — no student names on lock screen). |
| Behavior | Do not force vehicles/delegation before Today. Hand off to [parentview-today.md](./parentview-today.md). |

### L. Signed in — zero invites and zero approved links

| Aspect | Requirement |
|--------|-------------|
| Meaning | Auth OK; nothing to accept; no approved children. |
| Presentation | Empty-links / “Ask your school for an invitation” — distinct from loading, denied, and demo picker. |
| Behavior | Do not invent a searchable student directory. |

### M. Demo picker still present in local builds

| Aspect | Requirement |
|--------|-------------|
| Meaning | Engineering may keep the actor picker behind a local-demo label. |
| Presentation | Clearly labeled “Local demo only — synthetic”; separate route/entry from product onboarding. |
| Behavior | Product QA acceptance for onboarding must exercise G–L (and A–F), not only demo actor selection. |

---

## Developer handoff notes

- Ship **state-by-state** acceptance: pending vs approved, expired invite, two households different permissions, multi-school switch, poor network mid-accept, account recovery without bypassing approval; plus P2-020b G–M (deep-link, auth in flight, link request, school rejected, first-run, zero-links, demo≠product).  
- Synthetic families only; label demos honestly. No student names in document titles / unauthenticated surfaces.  
- After approval, hand off to [parentview-today.md](./parentview-today.md) empty-day / no-linked-children rules — do not contradict.  
- Brand: RideGuard Kit (D03 accepted); official raster logo; do not invent SVG. **D07** unresolved — no local “authorized” while offline.  
- No pickup-bay UI. No apps/, tokens rewrite, or delivery/backlog edits in this design task.  
- This matrix is the implementation contract for Parent onboarding — not one ideal screenshot.
