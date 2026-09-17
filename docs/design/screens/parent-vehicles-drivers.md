# Screen states — Parent vehicles & authorized drivers

**Surface:** ParentView (responsive parent web first; native Expo parity later) → **Vehicles / tags / authorized drivers**  
**Specs:** `09_ParentView_and_Delegate_Web.md` (Daily plan — vehicle enrollment; carpool mentions driver), `01_Product_Requirements.md` (PRD-002/003/006/008), PRD-010  
**Modes:** **Standard** supports vehicle identification / family association without mandatory driver identity verification. **Enhanced Security** adds driver authorization/verification consequences for pickup — ParentView still does **not** switch school mode.  
**Roles:** **Parent / guardian** managing own household vehicles/tags and authorized drivers for linked students — **not** a mode. Temporary delegate is not this surface ([delegate-qr.md](./delegate-qr.md)).  
**Related:** [parentview-today.md](./parentview-today.md) (Today must not show other families’ vehicles); [parent-create-delegation.md](./parent-create-delegation.md) (temporary delegate ≠ lasting authorized driver).  
**Data:** Synthetic / fictional only. Collect **minimum** plate/jurisdiction and description; no other families’ vehicles; no schoolwide queue.

## Modes ≠ roles (do not conflate)

| Concept | UI rule |
|---------|---------|
| Standard Mode | Vehicle/tag enrollment and family association UI; **no** mandatory driver-verification task for parents. |
| Enhanced Security Mode | May require authorized-driver records that staff verify at pickup — still not a parent mode toggle. |
| Parent / guardian role | Manages own vehicles/tags/drivers within policy. |
| Temporary delegate | Scoped one-time QR — separate from lasting authorized-driver list. |

## Product boundaries

| Allowed | Forbidden |
|---------|-----------|
| Minimum plate/jurisdiction + description; school-reviewed association or tag issuance | Exposing other families’ vehicles or schoolwide LPR feeds |
| Lost tag deactivate + replace with history | Invented “GPS proves identity” or facial recognition claims |
| Authorized driver list for own linked students (Enhanced-relevant) | Treating vehicle match as driver identity (staff rule; parent UI must not claim otherwise) |
| Parent self-reported arrival as request/signal (Today) — not this list’s proof | Pickup-bay assignment UI |
| Synthetic plates / fictional drivers only | Real PII, real plates in docs/demos |

Shared screen-state vocabulary: `normal` · `stale` · `error` · `denied` · `offline` · `loading`.

Parent vehicles/drivers **domain status** vocabulary (specs/09 — do not invent beyond):

| Family | Names / meanings |
|--------|------------------|
| Vehicle / tag | Draft enrollment → school-reviewed association / tag issued → active · lost/deactivated · replaced (with history) |
| Authorized driver | Proposed → school/guardian review as policy requires → active · revoked · expired (align with authz lifecycle names where shared: `proposed` · `pending_school_approval` · `active` · `revoked` · `expired`) |
| Privacy | Own household vehicles only; never other families’ vehicles |

---

## Layout baseline (mobile-first)

1. Chrome: guardian, school switcher, official logo `packages/ui/assets/rideguard-kit-logo.png`. Brand navy `#001C49`, teal `#008B8B`, accent `#00A86B`.  
2. Tabs or sections: **Vehicles & tags** | **Authorized drivers** (labels may vary; both required by specs/09 surface list).  
3. Vehicle card: plate (minimized display), jurisdiction, short description, association/tag status, lost/replace actions.  
4. Driver card: permitted display name, linked student scope (own children only), status chips, revoke.  
5. Empty states for zero vehicles / zero drivers — not errors.  
6. Demo footer: “Fictional — synthetic demo data”.

**Fictional sample:** “Harborview Elementary (synthetic) · Vehicle TX-DEMO-4821 (blue SUV) · Tag status: active · Driver: Casey Quinn (demo) — Fictional”.

---

## Shared screen-state matrix

### 1. Normal

| Aspect | Requirement |
|--------|-------------|
| Meaning | Authenticated guardian; can view/manage own vehicles/tags/drivers per policy; data current. |
| Presentation | Lists with status chips; enroll/edit/lost-tag/replace; add/revoke driver where allowed. |
| Behavior | Enrollment submits for **school-reviewed** association or tag issuance — do not claim instant schoolwide recognition. Lost tags deactivate and support replace with history (specs/09). |
| Tokens | `screenState.normal`. |
| Privacy | Own household only. |

### 2. Stale

| Aspect | Requirement |
|--------|-------------|
| Trigger | Missed school association decision, tag deactivate elsewhere, driver revoke, or multi-device edit. |
| Presentation | Stale banner + **Refresh**; soft-disable consequential submits (deactivate, revoke) until refresh. |
| Behavior | Refresh reconstructs committed state; no blind mutation replay. |
| Tokens | `screenState.stale`. |

### 3. Error

| Aspect | Requirement |
|--------|-------------|
| Trigger | 5xx/timeout on list hydrate or enroll/deactivate/revoke. |
| Presentation | Error + Retry; keep last safe list when possible. |
| Behavior | Idempotent retry; never echo plates into crash analytics or error URLs beyond what UI already shows. |
| Tokens | `screenState.error`. |

### 4. Denied

| Aspect | Requirement |
|--------|-------------|
| Trigger | No relationship; restricted visibility; wrong-school; policy forbids driver management for this guardian. |
| Presentation | Denied panel — not an editable empty form implying success. |
| Behavior | Do not leak whether another household’s plate exists. |
| Tokens | `screenState.denied`. |

### 5. Offline

| Aspect | Requirement |
|--------|-------------|
| Trigger | Connectivity loss. |
| Presentation | Offline banner; last-known list labeled with time if shown. |
| Behavior | Do not queue deactivate/revoke for blind replay. On reconnect, revalidate before treating “active” as authoritative (PRD-010). |
| Tokens | `screenState.offline`. |
| Note | **D07** unresolved — do not mint local “authorized driver verified” while offline. |

### 6. Loading

| Aspect | Requirement |
|--------|-------------|
| Trigger | First hydrate; school switch; post-mutation reconcile. |
| Presentation | Skeletons for vehicle/driver cards. |
| Behavior | Do not flash empty as “no vehicles” truth while loading. Reduced-motion safe. |
| Tokens | `screenState.loading`. |

---

## Parent vehicles/drivers–specific states (spec 09)

### A. Vehicle enrollment pending school review

| Aspect | Requirement |
|--------|-------------|
| Meaning | Plate/jurisdiction/description submitted; association/tag not yet issued. |
| Presentation | Pending chip; minimum fields only. |
| Behavior | Matching plate alone in UI copy must not imply authorization proof. |

### B. Lost tag → deactivate → replace

| Aspect | Requirement |
|--------|-------------|
| Meaning | Guardian reports lost tag (acceptance: lost tag). |
| Presentation | Confirm deactivate; replace flow with history retained. |
| Behavior | Deactivated tag must not remain visually “active”. History available without exposing other families. |

### C. Authorized driver active (Enhanced-relevant)

| Aspect | Requirement |
|--------|-------------|
| Meaning | Lasting driver record for linked student(s) under policy. |
| Presentation | Per-student scope chips; active/revoked/expired. |
| Behavior | Independent evaluation per student — never one green badge hiding a failed sibling grant (PRD-008). Vehicle match ≠ driver identity — parent copy must not claim RideGuard verified government ID. |

### D. Temporary delegate vs authorized driver

| Aspect | Requirement |
|--------|-------------|
| Meaning | Specs separate delegated pickup (QR) from lasting drivers. |
| Presentation | Clear link to create-delegation for one-time pickup; do not mix lists into one ambiguous “drivers” success. |
| Behavior | Revoking a lasting driver does not silently revoke an unrelated active QR grant without explicit flow — and vice versa unless server policy ties them (show server truth). |

### E. Empty lists

| Aspect | Requirement |
|--------|-------------|
| Meaning | No vehicles or no authorized drivers yet. |
| Presentation | Explicit empty + enroll CTA — **not** error, **not** denied. |
| Behavior | Distinguish from loading and from denied. |

### F. Multi-school / restricted visibility

| Aspect | Requirement |
|--------|-------------|
| Meaning | Vehicles/drivers scoped per school relationship. |
| Presentation | Explicit school context; restricted fields omitted. |
| Behavior | School switch must not bleed another school’s plates/drivers. |

---

## Developer handoff notes

- Acceptance: enroll pending review, lost tag deactivate/replace, failed submit, offline revoke honesty, two households isolation, Enhanced copy without inventing verification theater.  
- Align Today privacy: never show other families’ vehicles.  
- Brand Kit + official raster; no SVG invention; no pickup-bay UI; synthetic only.  
- State-by-state contract for developers — not one ideal screenshot.
