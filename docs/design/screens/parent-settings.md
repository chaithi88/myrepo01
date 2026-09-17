# Screen states — Parent settings, preferences & support

**Surface:** ParentView (responsive parent web first; native Expo parity later) → **Settings / preferences / notifications / history / support**  
**Specs:** `09_ParentView_and_Delegate_Web.md` (ParentView surfaces list; native requirements), `01_Product_Requirements.md` (PRD-006/010)  
**Modes:** School session may be **Standard** or **Enhanced Security** (server-pinned). Settings may show informational mode context for linked schools — ParentView does **not** switch live dismissal mode. Exactly two modes.  
**Roles:** **Parent / guardian** for own account and authorized relationships — **not** a mode. Temporary delegate has no Parent settings.  
**Related:** [parent-onboarding.md](./parent-onboarding.md) (recovery must not bypass relationship approval); [parentview-today.md](./parentview-today.md) (school switcher behavior).  
**Data:** Synthetic / fictional only. Privacy-aware notification content; no student details or access tokens in crash analytics (specs/09).

## Modes ≠ roles (do not conflate)

| Concept | UI rule |
|---------|---------|
| Standard / Enhanced Security Mode | Read-only informational badges per linked school/session policy. Never a parent control that silently changes live dismissal or invents a third mode. |
| Parent / guardian role | Manages account, notification prefs, school switch, sign-out for own session. |
| Temporary delegate | No access to this surface. |
| Separated households | Preferences do not grant the other guardian’s permissions. |

## Product boundaries

| Allowed | Forbidden |
|---------|-----------|
| Account profile (minimal), notification preferences, privacy-aware push permission handling, history of own family events, support entry, sign-out | Putting student names/details or access tokens into crash analytics or unauthenticated notification previews |
| School switcher with explicit context | Cross-tenant bleed of child lists or prefs |
| Secure OS token storage guidance for native parity | Account recovery that bypasses relationship approval |
| Short sessions appropriate to risk; deep-link validation notes | Pickup-bay UI; inventing SVG logo |
| Synthetic demo only | Real credentials in docs/demos |

Shared screen-state vocabulary: `normal` · `stale` · `error` · `denied` · `offline` · `loading`.

Parent settings **domain status** vocabulary (specs/09 — do not invent beyond):

| Family | Names / meanings |
|--------|------------------|
| Session | Signed-in · signed-out · revoked access · reinstall / device-change revalidation |
| Notifications | Push permission: prompt / granted / denied-by-OS; privacy-aware content rules |
| Schools | Multi-school switcher; restricted visibility per relationship |
| History | Own authorized children’s past broad events only — no schoolwide queue history |

---

## Layout baseline (mobile-first)

1. Chrome: official logo `packages/ui/assets/rideguard-kit-logo.png`; navy `#001C49`, teal `#008B8B`, accent `#00A86B`.  
2. Sections: **Account** · **Schools** · **Notifications** · **History** · **Support** · **Sign out**. Native: mention secure storage / biometric unlock only as OS-provided — not a RideGuard identity claim.  
3. School cards: school name (synthetic), informational mode badge when known, restricted-visibility note when applicable.  
4. Notification prefs: toggles with honest “privacy-aware — no student names in lock-screen previews” copy.  
5. Demo footer: “Fictional — synthetic demo data”.

**Fictional sample:** “Guardian Avery Quinn (demo) · Schools: Harborview Elementary (synthetic), Lakeside K-8 (synthetic) · Push: granted — Fictional”.

---

## Shared screen-state matrix

### 1. Normal

| Aspect | Requirement |
|--------|-------------|
| Meaning | Authenticated guardian; prefs and school list current; connectivity OK. |
| Presentation | Editable prefs within policy; school switcher; support links; sign-out. |
| Behavior | Saving prefs is idempotent. School switch updates Today/child scope without bleeding tenants (specs/09 acceptance: parent switching schools). |
| Tokens | `screenState.normal`. |
| Privacy | Notification previews must not include student names on unauthenticated surfaces. |

### 2. Stale

| Aspect | Requirement |
|--------|-------------|
| Trigger | Missed school unlink, preference change on another device, or access revocation. |
| Presentation | Stale banner + **Refresh**; soft-disable consequential saves until refresh. |
| Behavior | Refresh reconstructs committed prefs/relationships; no blind replay. If refresh shows revoked access, transition to denied / re-onboarding. |
| Tokens | `screenState.stale`. |

### 3. Error

| Aspect | Requirement |
|--------|-------------|
| Trigger | 5xx/timeout on prefs save, school list hydrate, or sign-out revoke. |
| Presentation | Error + Retry; keep last safe prefs when possible. |
| Behavior | Never echo access tokens in error text. Sign-out failure must still clear local session where OS allows and revalidate on next launch. |
| Tokens | `screenState.error`. |

### 4. Denied

| Aspect | Requirement |
|--------|-------------|
| Trigger | Session revoked; relationship removed; wrong-school deep link into settings slice; support ticket surfaces that would oracle student IDs. |
| Presentation | Denied / signed-out panel with path back to [parent-onboarding.md](./parent-onboarding.md). |
| Behavior | Account recovery must not bypass relationship approval (specs/09). |
| Tokens | `screenState.denied`. |

### 5. Offline

| Aspect | Requirement |
|--------|-------------|
| Trigger | Connectivity loss. |
| Presentation | Offline banner; last-known prefs labeled with time if shown. |
| Behavior | Queueing preference writes for blind replay is discouraged — show pending until server ack. Sign-out should clear local secrets even offline when feasible; server revoke reconciles on reconnect (PRD-010). |
| Tokens | `screenState.offline`. |
| Note | **D07** unresolved for staff/edge; settings must not claim Enhanced offline authority. |

### 6. Loading

| Aspect | Requirement |
|--------|-------------|
| Trigger | First settings hydrate; school switch; post-save reconcile. |
| Presentation | Skeletons for sections; logo chrome stable. |
| Behavior | Do not flash empty schools as truth while loading. Reduced-motion safe; no focus steal. |
| Tokens | `screenState.loading`. |

---

## Parent settings–specific states (spec 09)

### A. Notification permission flows

| Aspect | Requirement |
|--------|-------------|
| Meaning | OS push permission prompt / granted / denied. |
| Presentation | Explicit status; guidance if denied-by-OS; privacy-aware content rules visible. |
| Behavior | Test notification duplicate handling at product level (specs/09 acceptance) — UI must tolerate duplicate delivery without double-destructive actions. Never put student details into crash analytics. |

### B. Multi-school switcher

| Aspect | Requirement |
|--------|-------------|
| Meaning | Guardian linked to multiple schools. |
| Presentation | Explicit current school; confirmation when switching before consequential actions. |
| Behavior | Switching must not bleed child lists, vehicles, or prefs across tenants. |

### C. Restricted visibility

| Aspect | Requirement |
|--------|-------------|
| Meaning | Policy limits fields for this relationship. |
| Presentation | Omitted/masked fields — not fabricated. |
| Behavior | Settings must not unlock Today fields that relationship forbids. |

### D. History (own family only)

| Aspect | Requirement |
|--------|-------------|
| Meaning | Past broad pickup/plan/delegation events for authorized children. |
| Presentation | Broad status history only — no schoolwide queue, no other families’ vehicles. |
| Behavior | Empty history ≠ error. |

### E. Sign-out / reinstall / device change

| Aspect | Requirement |
|--------|-------------|
| Meaning | Native/web session end; secure storage cleared on reinstall (specs/09). |
| Presentation | Confirm sign-out; post-sign-out lands on auth without cached roster. |
| Behavior | Test token refresh, sign-out, reinstall, device change, revoked access, poor network, background/foreground (specs/09). |

### F. Support

| Aspect | Requirement |
|--------|-------------|
| Meaning | Help entry without leaking tokens or enabling student-ID oracles. |
| Presentation | Contact/support CTA; optional ticket metadata without unnecessary student PII. |
| Behavior | Support must not become a backdoor past relationship approval. |

---

## Developer handoff notes

- Acceptance: school switch isolation, privacy-aware notifications, revoked access → denied, offline prefs honesty, recovery without bypassing approval, uninstall/reinstall.  
- Coordinate school switcher behavior with Today and onboarding matrices.  
- Brand Kit + official raster; no SVG invention; no pickup-bay UI; synthetic only.  
- State-by-state contract for developers — not one ideal screenshot.
