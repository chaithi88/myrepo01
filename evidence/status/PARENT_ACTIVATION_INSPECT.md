# ParentView activation — inspection report (FACTS)

> **Coordinator note (2026-09-17 CT):** After this inspect was written, tip advanced through Parent board `52de941` and **SEC-001 closed** on Security re-check (`028f619` / board `03d18ba`). First wave P2-000/001/002 assignments unchanged. OpenAPI stubs still unrouted; RG-011/SEC-002 still block Enhanced E2E.


**Repo:** `/workspace/rideguard` (local D02; no origin required for this inspect)  
**Inspection clock:** 2026-09-17 ~14:37 CT (box UTC 19:37)  
**Git at inspect start:** `719bef4e8f58f92afe9ac6fddf852cac82e8ecbf` — `Mark W1-023 SEC-001 role gates integrated; await Security re-check.`  
**Git at report write:** `52de941` — `Board: activate ParentView M2 wave P2-000..009; assign first trio.`  
**Method:** Read-only inspection of listed specs, apps, contracts, delivery, design, security, handoffs. **No product code modified** (this file only).  
**Related short status:** `evidence/status/PARENT_ACTIVATION.md`, `evidence/status/DAILY_STATUS.md`.

---

## 1. What ParentView apps actually exist

### Owned paths (ROSTER)

`docs/source-package/agents/ROSTER.json` → **RG Parent** owns:
`apps/parent-web`, `apps/parent-mobile`, `apps/delegate-web`.

`docs/source-package/agents/08_Parent.md` restates the same owned paths; first task: guardian synthetic onboarding + Today, create/revoke delegation + delegate QR via real APIs, integrate TeacherView scan + single consumption.

### File trees (complete)

| Path | Files present | Runnable? |
|------|---------------|-----------|
| `apps/parent-web/` | `README.md` (72 B), `package.json` (272 B) | **No.** Scripts: `build`/`test`/`lint` = `echo 'scaffold only'` / `echo 'no tests yet'`. Description: `"RideGuard app scaffold — not implemented (M0)"`. **No `src/`.** |
| `apps/parent-mobile/` | `README.md` only (93 B): “Scaffold directory… Not active in M0 workspace scripts.” | **No.** No `package.json`, no src. |
| `apps/delegate-web/` | `README.md` (74 B), `package.json` (274 B) | **No.** Same echo scaffold scripts as parent-web. **No `src/`.** |

Evidence quotes:
- `apps/parent-web/README.md`: “Scaffold only. Implementation begins after M0 review.”
- `apps/delegate-web/README.md`: same.
- Root `package.json` workspaces include `apps/*`; npm lists `@rideguard/parent-web` and `@rideguard/delegate-web` under `node_modules/@rideguard/`. Root scripts have `start:teacher` / `test:teacher` / `build:teacher` — **no** `start:parent` / `start:delegate`.

**Conclusion:** Parent surfaces are **placeholder README (+ empty package.json scaffolds)** only. Not a runnable UI.

---

## 2. Approved stack from specs (web, native)

### Specs (`docs/source-package/specs/02_Architecture_and_Stack.md`)

Proposed (subject to bootstrap verification):
- **Web (website, RCC, staff web):** Next.js + React
- **Native parent + staff:** React Native with Expo
- **APIs:** NestJS (cloud + edge)
- **DB:** PostgreSQL; outbox; WS or SSE; OIDC; containers; Terraform; OTel; Playwright + TS test runner

Spec 09 (`09_ParentView_and_Delegate_Web.md`):
- **Responsive parent web first**
- **React Native/Expo** mobile with feature parity where supported
- Delegate: **mobile web**, no install, opaque expiring links, rotating QR

### Local ADRs (`docs/architecture/DECISIONS.md`)

| ADR | Status | Relevance |
|-----|--------|-----------|
| ADR-002 npm workspaces | accepted for local M0 | NestJS/Next.js majors still **proposed** |
| ADR-006 OIDC (+ MFA privileged) | **proposed** | No production IdP in workspace |
| ADR-008 Enhanced authz commit | **proposed** | Implementation = M2 (RG-011); M0 models states only |

### What is actually running today (evidence, not “approved final”)

| Surface | Actual stack |
|---------|--------------|
| `services/cloud-api` | **Fastify 5** + TypeScript (`services/cloud-api/package.json`) — not NestJS |
| `apps/teacher-web` | **Next.js ^16.3.0** + React 19 + `@rideguard/ui` |
| `apps/rcc` | **Vite 6** + React 19 + vitest (`apps/rcc/package.json` scripts `vite`) |
| Persistence | sql.js default; PGlite/pg optional (W1-019/022) |

`docs/delivery/OPEN_DECISIONS.md`: **L03** NestJS/Next.js exact majors = **proposed**; **D12** native distribution unresolved (PWA/staff web first proposed).

`docs/delivery/BACKLOG.md` Parent wave task **P2-000** explicitly asks Architect for “ADR note on parent-web stack (**Next vs Vite**)”.

---

## 3. Existing auth approach in cloud-api (synthetic bearer) — what Parent must reuse

### Implementation

`services/cloud-api/src/auth/actor.ts`:
- Comment: *“Local synthetic auth: Authorization Bearer = app_user id.”*
- Requires `Authorization: Bearer <app_user.id>`
- Requires `X-School-Id` (not inferred from body alone)
- Loads `app_user` + `membership` for that school; returns `ActorContext` `{ actorId, tenantId, schoolId, roles, displayName }`
- `requireRole` → 403 `ROLE_DENIED` (SEC-001 remediation W1-023)
- Mutations: `Idempotency-Key` via `requireIdempotencyKey`

### Staff roles currently coded

`services/cloud-api/src/auth/roles.ts` defines **staff only**:
`school_admin`, `rcc_operator`, `classroom_staff`, `pickup_staff`, `enhanced_verifier`, `exception_operator`, `device_adapter`.

**No `guardian` / `temporary_delegate` constant** in running `Roles` object (contrast `docs/security/ROLE_PERMISSIONS.md` which documents Guardian + Temporary delegate).

### Teacher client pattern to mirror

`apps/teacher-web/src/lib/api.ts`:
```
Auth: Authorization: Bearer <app_user_id> + X-School-Id
Mutations: Idempotency-Key required
```

### Seed: no guardian actor

`services/cloud-api/src/db/seed.ts` + `ids.ts`: synthetic users are RCC, classroom, admin, enhanced_verifier only.  
`authorized_driver.person_ref = 'driver-alice-parent'` is a **driver label**, not a guardian membership.  
**No rows inserted into `guardian_student_relationship`.**

### Security classification

`docs/security/findings.md` **SEC-003**: synthetic Bearer = app_user id — **open**; *acceptable only for labeled local synthetic*; blocks networked/pilot evidence. ADR-006 OIDC still proposed.

**Parent reuse rule (fact from AGENTS.md + Teacher pattern):** local demo Parent clients must use the same Bearer + `X-School-Id` (+ Idempotency-Key on mutations) against cloud-api; must not invent a second auth authority; label synthetic.

---

## 4. Branding assets available

### Package `@rideguard/ui` (`packages/ui/`)

| Asset | Path |
|-------|------|
| Tokens TS/JSON/CSS | `packages/ui/src/tokens.ts`, `tokens.json`, `tokens.css` |
| Dist | `packages/ui/dist/*` |
| Official logo raster | `packages/ui/assets/rideguard-kit-logo.png` (+ `.jpeg`, slide-crop mark superseded) |
| README | D03 theme **accepted**: navy `#001C49`, teal `#008B8B`, accent `#00A86B`; RideGuard Kit / Safelane Master Reference v4.0 |
| Exports | `OPERATING_MODES` `standard`/`enhanced`; `SCREEN_STATES` six; staff role labels (token vocabulary) |
| Not included | React components / Storybook (`packages/ui/README.md`) |

### Design brand docs

`docs/design/brand/` — logo + references PNGs; `docs/design/tokens.md`; OPEN_DECISIONS **D03 accepted**.

### Reuse points in live apps

- Teacher: `@import "@rideguard/ui/tokens.css"`; `transpilePackages: ['@rideguard/ui']`; logo `/rideguard-kit-logo.png`
- RCC: same tokens import + logo in `LiveHeader`

Parent/delegate scaffolds do **not** yet import `@rideguard/ui`.

---

## 5. Missing backend APIs for Parent (vs specs / OpenAPI / running routes)

### Schema present, APIs absent

`database/schema.sql` already defines (unused by seed/API routes):
`guardian_student_relationship`, `pickup_plan`, `carpool` (+ participant/approval), `delegation`, `qr_presentation`, `vehicle`, `authorized_driver`, `family`.

### Specs/04 intended surface groups (Parent-relevant)

From `04_Data_Model_and_API.md`:
- Identity/onboarding: `/me`, `/schools`, `/memberships`, `/invitations`, …
- Roster: `/students`, `/guardians`, `/relationships`, `/vehicles`, …
- Planning: `/pickup-plans`, `/carpools`, `/carpools/{id}/approvals`, `/delegations`, `/delegations/{id}/revoke`
- Enhanced: `/qr-presentations/validate`, `/delegations/{id}/reserve-release`, `/delegations/{id}/commit-consumption`
- Sync/messaging: `/notifications`, `/notification-preferences`, …

### OpenAPI today (`packages/contracts/openapi/openapi.yaml`)

**Present as contract stubs (schemas + path ops):**
- `POST /qr-presentations/validate` (`ValidateQrRequest`: opaqueToken, visitId) — validation ≠ consume
- `POST /delegations` (`CreateDelegationRequest`)
- `POST /delegations/{delegationId}/revoke`

**Absent from OpenAPI vs specs/04 Enhanced list:**
- `/delegations/{id}/reserve-release`
- `/delegations/{id}/commit-consumption`
- Parent read/Today: linked children, pickup-plans GET, invitations, relationships, guardian role on `/me`, claim-link / presentation mint for delegate web, notifications

### Running cloud-api routes (`services/cloud-api/src/routes/register.ts`)

Implemented operational M1 set: `/health`, `/v1/me`, sessions, observations, visits, batches, dismissals (ack/ready/handoff/confirm/hold/retain), driver-verifications, SSE events, snapshot.

**Not registered:** any `/v1/delegations*`, `/v1/qr-presentations*`, guardians, relationships, pickup-plans, carpools, invitations, notifications.

`verificationService.ts` header: *“Does NOT implement RG-011 (delegation/QR consume protocol).”*

`authorizeRelease` (`dismissalService.ts`): mints local `uuidv4()` `releaseCommitId`; Enhanced authz check uses **`authorized_driver` active row**, not delegation consumption.

### Gap list with suggested owner

| Missing capability | Spec / contract cue | Suggested owner |
|--------------------|---------------------|-----------------|
| Parent/guardian OpenAPI + event payloads (Today read, invitations, relationships, plan change) | specs/04, 09; P2-000 | **RG Architect** |
| ADR note parent-web Next vs Vite | P2-000 / L03 | **RG Architect** |
| Synthetic guardian user + `guardian_student_relationship` (+ permissions) seed | schema; SEC-005 | **RG Backend** |
| Linked-children / Today read APIs (family-scoped) | specs/09; P2-002 | **RG Backend** |
| Invitations / pending-school-approval linking APIs with school review | specs/05, 09; SEC-005 | **RG Backend** (+ Integrations later) |
| `POST /v1/delegations` + revoke with version/revoke-vs-committed outcomes | OpenAPI stub; specs/18 | **RG Backend** |
| QR presentation mint/renew for delegate claim token (opaque; hashed storage) | specs/05, 09; schema `qr_presentation` | **RG Backend** |
| `POST /v1/qr-presentations/validate` (does not consume) | OpenAPI stub; ROLE_PERMISSIONS Enhanced verifier | **RG Backend** |
| Reserve-release + commit-consumption + wire handoff to consume grant (SEC-002 / RG-011 / ADR-008) | specs/04, 05; findings SEC-002 | **RG Backend** (RG-011 / P2-004) |
| `guardian` + `temporary_delegate` in `Roles` / membership model + gates | ROLE_PERMISSIONS; access-matrix | **RG Backend** (+ Architect if contract enum) |
| Pickup-plans / vehicles / authorized-drivers parent CRUD or request APIs | specs/09 | **RG Backend** (M2/M3; carpools blocked on **D08**) |
| SMS / claim-link delivery adapter (sandbox) | specs/05, 11; **D09** unresolved | **RG Integrations** (M4; sandbox only) |
| Generated `@rideguard/api-client` | packages/api-client README scaffold only | **RG Architect** / consumers |

Event payload already drafted: `packages/contracts/events/authorization-revoked.payload.schema.json` (includes `alreadyCommittedRelease`) — no emitting API yet.

---

## 6. Spec conflicts or gaps vs current Standard/Enhanced policy

**Policy not invented below — recorded conflicts/gaps only.**

| ID | Observation | Evidence |
|----|-------------|----------|
| C1 | Specs propose **NestJS**; running cloud-api is **Fastify** | specs/02 vs `services/cloud-api/package.json` |
| C2 | Specs propose **Next.js** for staff/web incl. parent-web; **RCC uses Vite**; Teacher uses Next; Parent stack ADR pending | specs/02, 09; `apps/rcc` vite; BACKLOG P2-000 |
| C3 | Specs/ADR propose **OIDC**; workspace uses **synthetic Bearer = user id** (SEC-003 open) | ADR-006; actor.ts; findings.md |
| C4 | OpenAPI lists create/revoke/validate QR/delegation; **routes not implemented**; reserve/commit **missing even from OpenAPI** | openapi.yaml vs register.ts vs specs/04 |
| C5 | Enhanced handoff today treats **authorized_driver** as `authorizationValid`; **does not consume `delegation`** — conflicts with Enhanced delegated QR path in specs/05 + ADR-008 | dismissalService.ts authorizeRelease; SEC-002 |
| C6 | `Roles` enum omits **guardian** / **temporary_delegate** though ROLE_PERMISSIONS + access-matrix.csv document them (`specified-not-built`) | roles.ts vs ROLE_PERMISSIONS.md / access-matrix.csv |
| C7 | UI tokens `OPERATING_MODES` = `standard`/`enhanced`; domain/API mode = `STANDARD`/`ENHANCED_SECURITY` | tokens.ts vs domain types / schema CHECK |
| C8 | Token `STAFF_ROLES` includes `classroom_teacher`; API role = `classroom_staff` | tokens.ts vs roles.ts |
| C9 | **D06** school release/driver-verification policy unresolved — blocks live Enhanced policy claims | OPEN_DECISIONS |
| C10 | **D07** offline/manual freshness unresolved — Enhanced release requires online authority (specs/05) | OPEN_DECISIONS; specs/05 |
| C11 | **D08** guardian/carpool approval / custody unresolved — blocks M3 carpool product policy (schema exists) | OPEN_DECISIONS |
| C12 | **D09** SMS/SIS providers unresolved — real SMS forbidden in Parent agent prompt; sandbox only | OPEN_DECISIONS; 08_Parent.md |
| C13 | Product boundary unchanged: **exactly Standard + Enhanced**; Standard **no mandatory driver verification**; Enhanced adds driver verification + delegated QR; **no pickup-bay**; validation ≠ consumption; vehicle match ≠ driver identity | AGENTS.md; PRD-001..004 in REQUIREMENTS_TRACEABILITY.md |

No evidence found that product modes were expanded beyond Standard/Enhanced in code or docs.

---

## 7. Design artifacts already done for Parent

| Artifact | Path | Source task | Status |
|----------|------|-------------|--------|
| ParentView Today state matrix | `docs/design/screens/parentview-today.md` | W1-005 (`evidence/handoffs/TASK-W1-005.md`) | **specified** (docs); integrated |
| Delegate QR state matrix | `docs/design/screens/delegate-qr.md` | W1-004 | **specified**; integrated |
| Enhanced verification (Teacher) | `docs/design/screens/enhanced-verification.md` | W1-004 | **specified**; for Teacher M2 |
| Parent alert banner component spec | `docs/design/components/parent-alert-banner.md` | W1-013 | **specified** |
| Shared components index | `docs/design/components/README.md` | W1-013 | KPI/chips/staging/parent banner |
| Design README vocabulary | `docs/design/README.md` | W1-004/005/013 | lists Parent Today + delegate chips |
| A11y checklist Parent/delegate rows | `docs/design/a11y-checklist.md` | W1-004/005 | extended |
| Brand pack | `docs/design/brand/` | D03 | theme + raster logo |

**Explicitly deferred in design handoffs:** full parent **delegation-create** wizard matrix (Today shows status summary only) — queued as BACKLOG **P2-003**.

No React prototypes / screenshots for Parent (handoffs: visual review **not run**).

---

## 8. Teacher Enhanced verification readiness for QR validate

| Layer | Fact | Evidence |
|-------|------|----------|
| Backend driver verification **write** | Implemented Enhanced-only `POST /v1/visits/:visitId/driver-verifications` | W1-006 handoff; verificationService.ts |
| Backend QR **validate** | **Not implemented** (OpenAPI stub only) | register.ts; openapi.yaml |
| Backend QR **consume / reserve-commit** | **Not implemented** (SEC-002 / RG-011) | findings.md; ADR-008 |
| Teacher UI Enhanced | **Stubbed/disabled for M2** — banner on pickup; handoff dialog says Enhanced UI stubbed; backend still enforces verification when Enhanced | `apps/teacher-web/docs/TWO_MODE_CHECKLIST.md`; `pickup/page.tsx`; `HandoffConfirmDialog.tsx`; W1-009 / W1-018 handoffs |
| Checklist chips | QR validated / driver verified deferred; physical/release partial | TWO_MODE_CHECKLIST.md |
| RG-013 | M2 Teacher Enhanced driver verifier + scanner — **not_started** in tasks.csv | `docs/delivery/tasks.csv` |
| BACKLOG | Teacher Enhanced verifier queued **P2-006** after P2-004 | BACKLOG ParentView wave |

**Readiness for QR validate E2E:** **not ready**. Teacher can run Standard handoff; Enhanced driver-verification **API** exists for authorized_driver path; **QR validate + consume + Teacher scanner UI** all missing. Parent first-task “prove single consumption with TeacherView” is blocked on Backend RG-011 + Teacher RG-013.

---

## 9. Security findings that block Parent Enhanced

| Finding | Severity / status | Blocks Parent Enhanced? | Owner cue |
|---------|-------------------|-------------------------|-----------|
| **SEC-002** QR reservation → cloud commit → releaseCommitId unimplemented | high / **open** — blocks Enhanced delegated pickup release evidence | **Yes** (hard block for create→QR→scan→consume) | RG Backend RG-011 |
| **SEC-005** Guardian linking / malicious import controls not in running code | high / **open** — blocks those features’ release evidence | **Yes** when shipping linking/Today with real relationships | Backend / Integrations |
| **SEC-003** Synthetic Bearer = app_user id | high for networked; OK labeled local synthetic | Blocks **pilot/networked** Parent; local synthetic demo allowed if labeled | Backend / DevOps |
| **SEC-001** API role gates | open until Security re-check; Backend W1-023 remediation present (staff ops) | Does not alone block Parent scaffold; guardian role gates still unbuilt | Security re-check; Backend extend for guardian |
| SEC-004 signals | blocks live actuation | Not Parent UI-critical | Edge / Release |
| SEC-006/007 | **closed** | N/A | — |

Threat-model notes (A1 guardian linking, A6 forwarded QR, A13 reservation protocol): domain `transitionAuthorization` consume-once exists in `packages/domain`; cloud does not yet bind handoff to delegation rows.

Security fixtures under `tests/security/` encode expected fail-closed behavior for RG-011 (per findings/threat-model) — protocol model, not live QR API.

---

## 10. Recommended first bounded implementation wave (max 3 non-overlapping)

Aligned with `docs/delivery/BACKLOG.md` ParentView activation table and ownership map. Non-overlapping path owners:

| Wave ID | Owner | Owned paths | Bounded scope | Soft deps | Hard blockers noted |
|---------|-------|-------------|---------------|-----------|---------------------|
| **P2-000** | **RG Architect** | `packages/contracts`, `docs/architecture` | Parent/guardian/delegation OpenAPI + event payloads aligned with Teacher/RCC; **ADR note Next vs Vite for parent-web**; do not invent D08 custody policy | none | — |
| **P2-001** | **RG Parent** | `apps/parent-web` (only; leave mobile/delegate until APIs) | Runnable parent-web shell: synthetic Bearer sign-in (reuse Teacher pattern), brand tokens/logo, Today UI per `parentview-today.md` for **linked children only** (call real APIs when P2-002 lands; otherwise fail closed / empty/denied — no fake authorization authority) | Design W1-005; soft Backend P2-002 | Native Expo / store: D12; no real SMS |
| **P2-002** | **RG Backend** | `services/cloud-api`, `database/` migrations as needed, seed | Guardian role + synthetic guardian seed + `guardian_student_relationship`; family-scoped Today/linked-children **read** APIs; invitation/pending states without claiming SEC-005 closed for imports | Architect P2-000 | SEC-005 remains open for import/link release evidence; **do not** implement RG-011 consume in this slice |

**Explicitly deferred to next waves (not in first 3):**
- **P2-004** RG-011 / SEC-002 reservation→commit→consume (Backend)
- **P2-003** Design delegation-create + remaining Parent screens
- Delegate-web QR UI (`apps/delegate-web`) after mint/validate APIs
- Teacher QR scanner (RG-013 / P2-006) after P2-004
- parent-mobile Expo (after web + D12)

**First runnable demo target (from PARENT_ACTIVATION.md + Parent agent first task, trimmed to unblocked):**  
Guardian synthetic sign-in → Today shows only authorized children → (delegation/QR/consume later when P2-004 + Teacher scanner ready).

---

## Delivery backlog / tasks.csv Parent-related rows (evidence)

| ID | Milestone | Owner | Status (tasks.csv / BACKLOG) |
|----|-----------|-------|------------------------------|
| RG-011 | M2 | RG Backend | not_started — Enhanced authority commit protocol |
| RG-012 | M2 | RG Parent | not_started — Parent enrollment + delegate web |
| RG-013 | M2 | RG Teacher | not_started — Enhanced verifier + scanner |
| RG-014 | M2 | RG QA | not_started — Enhanced race suite |
| RG-018 | M3 | RG Parent | not_started — full plans/carpools/native |
| W1-004 | Design | RG Design | **done** — Enhanced + delegate QR matrices |
| W1-005 | Design | RG Design | **done** — ParentView Today matrix |
| W1-013 | Design | RG Design | **done** — shared components incl. parent banner |
| P2-000..002 | Parent activation | Architect / Parent / Backend | **assigned** (BACKLOG 2026-09-17) |
| P2-003.. | queued | Design / Backend RG-011 / … | queued |

---

## OPEN_DECISIONS relevant to Parent (verbatim status)

| ID | Topic | Status | Blocking? |
|----|-------|--------|-----------|
| D02 | Repo/cloud owner | unresolved | remote publish blocked |
| D03 | Logo / brand | **accepted** | SVG optional |
| D06 | School release/driver-verification policy | unresolved | live Enhanced |
| D07 | Offline/manual freshness | unresolved | live degraded |
| D08 | Guardian/carpool approval / custody | unresolved | M3 carpools |
| D09 | SMS / identity / SIS | unresolved | M4 |
| D12 | Native distribution | unresolved | native apps |
| L03 | Nest/Next majors | proposed | before pinning |
| L04 | WS vs SSE | proposed | M1 RCC (SSE already used in practice for RCC) |

---

## Quick inventory — contracts / ADRs / AGENTS

- Root `AGENTS.md` present; **`docs/source-package/AGENTS.md` does not exist** (source-package has `PACKAGE_README.md`, `START_HERE_PROMPT.md`, `agents/`, `specs/`, `contracts/`, `templates/`).
- OpenAPI: `packages/contracts/openapi/openapi.yaml`
- Event schemas: `packages/contracts/events/*` (incl. `authorization-revoked`)
- ADRs: `docs/architecture/DECISIONS.md` (ADR-001..009)
- `packages/api-client/`: README scaffold only

---

## Readiness classification (ParentView)

| Layer | Stage |
|-------|-------|
| Specs / design matrices (Today, delegate QR, parent banner) | **specified** |
| parent-web / parent-mobile / delegate-web apps | **scaffold only** (not implemented) |
| Guardian/Today/delegation/QR APIs | **specified** (partial OpenAPI) / schema present / **not implemented** |
| Enhanced QR consume protocol | **specified** (ADR-008) / **blocked** SEC-002 |
| Local synthetic auth for Parent | **usable for labeled local demo only** (SEC-003) |

