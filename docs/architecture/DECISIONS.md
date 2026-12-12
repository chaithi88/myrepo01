# Architecture decision records

Status legend: **proposed** (package default, not yet owner-approved) · **accepted** (reviewed for this workspace) · **superseded**.

Stack source: `docs/source-package/specs/02_Architecture_and_Stack.md`.  
Versions were selected at bootstrap against currently installed Node v20; NestJS/Next.js major lines are proposed and must be re-verified before production pinning.

---

## ADR-001 — Modular monolith + separate edge service

| Field | Value |
|-------|-------|
| Status | **proposed** (package guidance) |
| Date | 2026-09-17 |
| Owner | RG Architect |
| Reviewers | RG Security, RG Backend, Chandra (product) |
| Problem | Avoid premature microservice sprawl while keeping school-local authority. |
| Decision | Cloud modular monolith (`services/cloud-api`) + per-school edge (`services/edge`). Typed contracts between planes. No service mesh for pilot. |
| Failure/recovery | Single active edge writer with controller epoch fencing (INV-09). |
| Security | Edge outbound to cloud; no unauthenticated inbound internet management port. |
| Evidence | Specs/02; layout under `/workspace/rideguard`. |

## ADR-002 — TypeScript monorepo with npm workspaces

| Field | Value |
|-------|-------|
| Status | **accepted for local M0** (tooling constraint) / stack libs still **proposed** |
| Date | 2026-09-17 |
| Problem | Package proposes pnpm-friendly monorepo; box has npm, not pnpm/yarn. |
| Options | (a) npm workspaces (b) install pnpm (c) separate repos |
| Decision | Use **npm workspaces** for M0. Applications: NestJS (APIs), Next.js/React (staff/web) remain **proposed** until Architect review after dependency inventory. |
| Versions (resolved at install) | See root lockfile after `npm install`. Node engine `>=20` (verified v20.19.2). |
| Note | Do not invent NestJS/Next.js patch versions in docs; lockfile is source of truth. |

## ADR-003 — PostgreSQL as authoritative store

| Field | Value |
|-------|-------|
| Status | **proposed** |
| Problem | Need relational integrity for dismissals, idempotency, outbox. |
| Decision | PostgreSQL for cloud and edge DBs (separate URLs). Schema in `database/schema.sql`. |
| Constraint | `psql` and Docker **not** available on this box today — schema is authored but not migrated against a live instance. |

## ADR-004 — Deterministic domain package owns transitions

| Field | Value |
|-------|-------|
| Status | **accepted for M0 implementation** |
| Decision | `@rideguard/domain` implements pure state transition functions. No LLM in release/signal path. Clients must not write operational rows directly. |
| Evidence | `packages/domain`, `tests/state-machine/*` (runnable). |

## ADR-005 — Realtime: WebSocket or SSE for live screens

| Field | Value |
|-------|-------|
| Status | **proposed** |
| Decision | Prefer SSE or WebSocket for RCC/Teacher live views; reconnect uses sequence checkpoints (specs/04). Choice deferred until M1 RCC spike. |

## ADR-006 — Identity via OIDC (+ MFA for privileged staff)

| Field | Value |
|-------|-------|
| Status | **proposed** |
| Decision | OIDC IdP; school-scoped memberships. No production IdP configured in this workspace. |

## ADR-007 — Infrastructure as code / containers

| Field | Value |
|-------|-------|
| Status | **proposed** |
| Decision | Containers + Terraform for eventual AWS (or equivalent via ADR). **Not applied.** Docker absent locally — simulation env incomplete (see OPEN_DECISIONS / ACCESS_INVENTORY). |
| Signal actuation | `SIGNAL_ACTUATION_ENABLED=false` until commissioning gate. |

## ADR-008 — Authorization commit protocol (Enhanced)

| Field | Value |
|-------|-------|
| Status | **proposed** (specs/05) |
| Decision | Edge obtains short-lived cloud reservation → cloud commit serializes consumption → edge durably records `releaseCommitId` → staff confirms physical handoff separately. |
| Implementation | M2 (RG-011). M0 only models authorization states. |

## ADR-009 — No pickup-bay entities

| Field | Value |
|-------|-------|
| Status | **accepted** (established product rule PRD-004) |
| Decision | Forbid bay fields in schema, OpenAPI, events, and UI. Lane + batch membership only. |

## ADR-010 — Parent-web stack (Next.js) for P2

| Field | Value |
|-------|-------|
| Status | **accepted for P2** (Chandra confirmed 2026-09-17 CT) |
| Date | 2026-09-17 |
| Owner | RG Architect |
| Reviewers | Chandra (product), RG Parent, RG Security |
| Problem | Parent-web scaffold is empty. Specs/02 propose Next.js for staff/web; RCC M1 used Vite+React; Teacher-web is Next 16. OPEN_DECISIONS D08 (parent-web stack section; **now D16**) asked Architect to recommend. |
| Options | (a) Next.js matching Teacher-web + specs/02 (b) Vite+React matching RCC (c) defer |
| Decision | **Freeze parent-web on Next.js** (`apps/parent-web`; eventually `apps/delegate-web` as a Next route or sibling Next app) to match Teacher-web and specs/02. Reuse `@rideguard/ui` Kit tokens. Do **not** invent a competing design system. |
| Auth for local demo | Reuse **synthetic Bearer `app_user.id`** labeled synthetic (SEC-003). Specs propose OIDC (ADR-006); production IdP is **not** configured — do not install a production IdP for the P2 demo. |
| Backend policy (conflict recorded, not changed) | Specs propose **NestJS** for cloud/edge APIs; this workspace's `services/cloud-api` is **Fastify** (accepted local M1 pattern). **Do not change stack policy and do not fork a new parent backend.** Parent/guardian clients must consume the existing cloud-api `/v1` contracts. NestJS remains a proposed package default for future greenfield work. **ADR-011** accepts Fastify for `services/cloud-api` in this workspace (decision only; not a rewrite). |
| Constraints | D02 local only; Standard/Enhanced only; no pickup-bay fields (PRD-004); no QR-consume claims until RG-011/SEC-002. |
| Evidence | `docs/source-package/specs/02_Architecture_and_Stack.md`; `apps/teacher-web` (Next 16); `evidence/status/PARENT_ACTIVATION.md`; TASK-P2-000 contracts; Chandra chat confirmation 2026-09-17. |
| Follow-up | OPEN_DECISIONS D08 parent-web stack marked accepted; RG Parent scaffolds on Next.js per P2-001. **Cross-ref (2026-09-25):** accepted stack decision ID is now **D16** (D08 retained for Guardian/carpool custody). **Cross-ref (2026-10-02):** the NestJS-vs-Fastify conflict recorded above is closed for this workspace by **ADR-011** (Fastify accepted for `services/cloud-api`; not a Nest rewrite). |

## ADR-011 — cloud-api stays Fastify (NestJS remains a package default)

| Field | Value |
|-------|-------|
| Status | **accepted for this workspace** (TASK-P2-033). Decision only — not a rewrite. |
| Date | 2026-10-02 |
| Owner | RG Architect |
| Reviewers | RG Coordinator (doc board), RG Backend (consumer; no stack change required) |
| Problem | `docs/source-package/specs/02_Architecture_and_Stack.md` and ADR-002 propose **NestJS** for cloud/edge APIs. This workspace implemented `services/cloud-api` on **Fastify** (local M1 pattern, still the running API). ADR-010 recorded that conflict and told Parent not to fork a second backend, but it left Fastify "until an explicit future ADR." Teams were treating the gap as an open policy bug. |
| Options | (a) Accept Fastify for `services/cloud-api` in this workspace and keep NestJS as the package default for a future greenfield ADR. (b) Rewrite cloud-api to NestJS now. (c) Run NestJS and Fastify side by side. |
| Decision | **Accept Fastify** as the HTTP framework for `services/cloud-api` for this workspace. **Do not rewrite** cloud-api to NestJS. **Do not** add a second parent/staff backend. Clients (Parent, Teacher, RCC) keep calling the existing Fastify `/v1` contracts. |
| NestJS | Remains the **proposed package default** for a future greenfield service ADR (exact majors still **L03 / proposed**). This ADR does **not** accept NestJS for cloud-api and does **not** retire the spec text. A later ADR would be required to introduce NestJS or to replace Fastify. |
| Edge | `services/edge` may keep its existing local host (also Fastify in the W1 follow-on). This ADR does not redesign edge. |
| Security | No new trust boundary. Synthetic bearer (SEC-003) and school scope are unchanged. No production IdP (ADR-006 still proposed). |
| Evidence | `services/cloud-api` (Fastify); specs/02 NestJS proposal; ADR-002; ADR-010 backend-policy row; OPEN_DECISIONS L03 (majors still proposed). |
| Follow-up | Coordinator may reconcile stale board/status lines that still say cloud-api is NestJS or "stack undecided." Do not treat this ADR as approval to migrate. |

## ADR-012 — Guardian arrival: staff-confirmed checkpoint (RG-016 Option A)

| Field | Value |
|-------|-------|
| Status | **accepted** for the local synthetic build (Chandra approved Option A as written, ~9:30 PM CT 2026-10-15; overrides an earlier reject). Contracts only (TASK-P2-076); not implemented in cloud-api. RG-016 and SEC-004 stay **open**. |
| Date | 2026-10-15 |
| Owner | RG Architect |
| Reviewers | RG Coordinator; RG Backend (implements the guardian `visit_party` write); RG Teacher (checkpoint UI later) |
| Problem | Enhanced reserve/commit family match (P2-059c (c)) needs a `visit_party` row. Only QR validate writes one, and only for delegates (c2). Nothing recorded guardian arrival (c1), so in-person guardians failed closed with 409 `VISIT_MISMATCH`. |
| Options | (A) staff-confirmed checkpoint; (B) parent self-report counts; (C) parent self-report + staff confirm. See `docs/architecture/RG016_GUARDIAN_ARRIVAL_PROPOSAL.md` §2. |
| Decision | **Option A.** `POST /v1/visits/{visitId}/guardian-arrival` (`confirmGuardianArrival`), body `{studentId, guardianUserId}`, callable only by `pickup_staff` / `enhanced_verifier` at the visit's school (same set as `QR_VALIDATE_ROLES`). The server re-derives school, session, `visit_student`, active guardian relationship, disassociation and restriction, then writes one guardian `visit_party` row stamped with actor, role and time. Idempotent for the same guardian; a different existing party is 409 `VISIT_PARTY_CONFLICT`. Restricted relationship is 409 `PICKUP_RESTRICTED` with no detail (E1). |
| Effect | The row satisfies **only** the family-match (c1) input. Enhanced reserve/commit and physical-handoff preconditions are otherwise unchanged. |
| Non-goals | Arrival grants no pickup authority, confirms no handoff, clears/bypasses no hold, authorizes no exit, marks nobody collected, grants no role. No parent write (parent self-report never writes `visit_party`). No QR bypass for delegates (deferred). No GPS, geofence, hardware, bay or per-student auth expansion. Standard/Enhanced only; Standard unchanged. Synthetic data only. |
| Security | No new trust boundary: same in-person staff roles as QR validate. School scope and synthetic bearer (SEC-003) unchanged. |
| Open | P2-076-Q1 in-person ID check practice; Q2 restriction values; Q3 **closed by Chandra decision 1 / P2-120a** (refuse 409 VISIT_PARTY_CONFLICT; no overwrite); Q4 who corrects a mistaken confirmation. Event `visit.party_recorded` deferred. Optional additive columns `source`, `actor_role` recommended to Backend. |
| Evidence | `packages/contracts/openapi/openapi.yaml` (`/visits/{visitId}/guardian-arrival`, `GuardianArrivalRequest`, `GuardianArrivalResponse`); `evidence/handoffs/TASK-P2-076.md`. |

## ADR-013 — Chandra decision batch 1–17 architecture deltas (local synthetic)

| Field | Value |
|-------|-------|
| Status | **accepted** for the local synthetic build (Chandra decision batch 1–17, 2026-11-07 2:45 PM CT, as recorded by Coordinator in `/workspace/rideguard-coord/CHANDRA_DECISIONS_2026-11-07.md`). Cite as **Chandra decision N, 2026-11-07, as recorded by Coordinator**. Contracts / ADRs / Architect handoffs only (TASK-P2-120a). Product implementation is Backend's follow-on. |
| Date | 2026-11-07 |
| Owner | RG Architect |
| Reviewers | RG Coordinator; RG Backend (implements required deltas); RG Security (verifies NF-14 and RF-5 use points) |
| Scope | Local synthetic. Standard and Enhanced only. No GPS, geofence, hardware or QR bypass. Still **UNAPPROVED**: P2-076-Q1, Q2, Q4, custody policy, QR bypass, delegate-without-QR. Items 3 (AUD-R retention), 7, 8, 9, 13, 17 are out of this ADR's contract work (proposal or ops tracks). |
| Problem | OPEN rows (Q3, C1, RF-5, PF-2, Standard confirm split, rcc_operator Hold/Retain, reopen reasons, NF-14, Q5, session policy, O2 takeover) blocked contract closure and safe Backend work. |
| Decision | Record the accepted deltas below. Each OpenAPI note marks **(a) as-built documentation** or **(b) NEW required behavior** (contract ahead of implementation). Exact codes, statuses and check order are in `packages/contracts/openapi/openapi.yaml` and `evidence/handoffs/TASK-P2-120a.md`. |

### Accepted deltas (this ADR)

| # | Topic | Kind | Architecture effect |
|---|-------|------|---------------------|
| 1 | Q3 second party on bound visit | **(b)** NEW | QR validate must **refuse** with 409 `VISIT_PARTY_CONFLICT` when any different party row exists for (visit, student), including an unbound guardian row. No silent overwrite. Takeover only via item 16. Supersedes ADR-012 Open "Q3 … today it overwrites". |
| 2 | C1 Standard per-person checks | **(b)** NEW | Standard handoff/commit must check the recorded pickup party's current eligibility, per-child authorization, restrictions and holds. **Not** mandatory driver-ID verification and **not** QR (INV-05 unchanged). Does not imply mandatory identity verification. |
| 4 | RF-5 unusable passes | **(a)** + verify + **(b)** gaps | Pass types **P1–P8** and use points **E1–E18** per `docs/security/RF-5-inventory.md` @ `ac6fc9a5`. Affected when `guardianEligibility !== 'eligible'` (**Coordinator working ruling Q-RF5-C**). No auto-void of history. Server-side rejection at every use point. **Q-RF5-A** (by-id read/revoke) and **Q-RF5-B** (idempotency replay after ineligibility) are OPEN pending Chandra — contract fail-closed, do not invent policy. |
| 5 | PF-2 Enhanced identity binding | **(b)** required shape | Enhanced prerequisites: valid recorded pickup-person identity **plus** the applicable `authorized_driver` record. Guardian pickup bound to the guardian. Delegated pickup bound to the actual delegate + valid delegation. Guardian need not be present for a legitimate delegate pickup; never use guardian identity as delegate identity. `authorized_driver` write path remains seed-only today — product write path is **missing** and stays OPEN for Backend (not broadened here). |
| 6 | Standard confirm split | **(a)** resolved | **No** new Standard confirm split. Preserve existing authorize-release + distinct `confirm-physical-handoff`, including hold checks. |
| 10 | rcc_operator Hold/Retain | **(a)** document | Keep server-enforced `DISMISSAL_HOLD_RETAIN_ROLES` = `pickup_staff`, `rcc_operator`. Retain requires reason + responsible staff + safe disposition. Neither Hold nor Retain = collected. **Conflicts flagged** (do not resolve by changing behavior): `docs/security/ROLE_PERMISSIONS.md` names retain under Pickup staff only and omits Hold/Retain for `rcc_operator`; access-matrix.csv has no Hold/Retain rows for `rcc_operator`. |
| 11 | Reopen reasons | **(b)** NEW enum | Existing RCC list + `Other`; `Other` requires a meaningful explanation. **P2-120b:** after trim, length ≥ 10 and never whitespace-only (422 `REASON_EXPLANATION_REQUIRED`; OpenAPI `minLength: 10` + pattern; server trim authoritative). Audit actor/time/reason; preserve original closure report; no command replay; completed handoffs unchanged. |
| 12 | NF-14 driver person ID | **(b)** NEW | `driverPersonId` becomes a validated pickup-person identity bound to the visit party + verification. Never trust arbitrary client IDs. Security must verify before NF-14 closes. |
| 14 | Q5 invitation acceptance | **(b)** NEW | Guardian acceptance (`accepted_at`) required before school-admin approve; else 409 `INVITATION_NOT_ACCEPTED`. Atomic transitions; denial/revocation/concurrent changes cannot be overridden. |
| 15 | Sessions & release accounting | **(b)** + **(a)** | At most one **active** session per school + school-local date; competing start → 409 `SESSION_DATE_ACTIVE`, nothing written. This slice: audited reopen of the existing dated session, never a replacement. Return-to-class for committed-but-not-handed-over with reason + named staff; invalidates outstanding release permission; fresh checks; never erases physical handoff. Closed-session releases still count (**(a)** P2-115b). `absent` / `dismissed_other_method` do not count as vehicle releases but block car pickup (`STUDENT_UNAVAILABLE`). Document authorization commit vs physical handoff. Formally reword invariant 3 / INV-01 (annotated history). c3 clarification: reservations are not exclusive; first commit consumes; others 409 `ALREADY_CONSUMED`; validate then `ALREADY_CONSUMED`; another visit's handoff 403 `AUTHORIZATION_INVALID`. |
| 16 | O2 guardian takeover | **(b)** NEW | Explicit audited guardian takeover only after the delegate's pass and any reservation/release can no longer complete; verify no physical handoff; atomic; revalidate guardian eligibility; fresh guardian authorization. No auto-takeover, silent overwrite, or revival of the delegate's old permission. |

### Error codes in this ADR's contracts (list maintained here)

| Code | Status | Where | Kind |
|------|--------|-------|------|
| `VISIT_PARTY_CONFLICT` | 409 | item 1 / 16 (QR validate second party; takeover only via item 16) | (b) NEW (built P2-123) |
| `AUTHORIZATION_INVALID` | 403 | item 4 / 12 (RF-5 use points; verification and handoff on an ineligible matched party; P2-120e consumed without a live commit) | (a) as built |
| `DRIVER_PERSON_MISMATCH` | 422 | item 12 (NF-14 `driverPersonId` not a recorded party) | (b) NEW (built P2-123b) |
| `ALREADY_CONSUMED` | 409 | item 15 (commit / per-date guard) | (a) |
| `STUDENT_UNAVAILABLE` | 409 | item 15 (absent / dismissed other method blocks car pickup) | (a) |
| `SESSION_DATE_ACTIVE` | 409 | item 15 (second active session for the school date) | (b) NEW |
| `INVITATION_NOT_ACCEPTED` | 409 | item 14 (Q5) | (b) NEW |
| `REASON_EXPLANATION_REQUIRED` | 422 | item 11 (reopen "Other") | (b) NEW |
| `STALE_AUTHORIZATION` | 409 | **P2-120f (follow-on from Security P2-125s2 AR-1/2/3).** (a) as built on delegation-route and party-route **reserve** and both **commits** (`releaseCommit.ts` `decideReserve` / `decideCommit`: sent or reserved `authorizationRevision` is not the grant's current `authorization_revision`). (b) NEW on `recordDriverVerification`: a sent revision that is not the matched delegate grant's current `authorization_revision`; nothing written; checked last, after `AUTHORIZATION_INVALID`. | (a) + (b) NEW |
| `VALIDATION` | 422 | **P2-120f:** present `authorizationRevision` on `recordDriverVerification` that is not an integer in `1..2147483647` (replaces as-built 400 `INVALID_VERIFICATION` for a missing / NaN revision) | (b) NEW |

Follow-on (P2-120f, 2026-11-12): server-derived `authorizationRevision` and additive `audit_event` coverage for delegation create / revoke / lazy expiry, delegation-route reserve / commit and invitation lazy expiry. See `docs/architecture/P2-120f_AUTHZ_REVISION_AND_AUDIT_COVERAGE.md`. No retention, deletion or purge (Chandra decision 3, 2026-11-07, as recorded by Coordinator).

### P2-120g — authorization revision invariant (Security P2-120f C2)

**INV-AR-TERMINAL (as built at `7142e4f3`; architectural constraint):** after initialization,
`delegation.authorization_revision` may change **only by increasing it in the same atomic write that
ends the grant in a terminal state** (`revoked`, `expired`, or `consumed`). A terminal grant never
returns to a usable state. This is a necessary constraint, not a requirement to bump on every terminal
transition: today **only revoke** increments it; consume and expiry leave it unchanged. Initialization
at 1 on create/seed/default is not a revision change. `delegation.version` is a separate CAS counter.

Any feature that bumps `authorization_revision` on a still-usable grant (window edit, changing the
delegate, re-approval, etc.) **reopens the P2-120f ruling and requires Security re-review before landing**.
Security C2 says such a design must then require a client-observed revision for delegate verification
(or compare the handoff against a client-observed value); do not silently keep omission semantics.
Whether the request field is required is **OPEN for Chandra**; P2-120f optional is the provisional
contract, not a Chandra decision. Null remains 422 `VALIDATION`, not omission.

Verification at `7142e4f3`: runtime grant INSERT `delegationService.ts:353–379` initializes 1;
`seed.ts:399–419` initializes 1; PostgreSQL/SQLite schema defaults initialize 1. Sole runtime
revision UPDATE `delegationService.ts:507–510` increments with `state='revoked'` and an active/version
CAS. No live-grant revision writer or terminal-to-live production transition found. **Violations: none
found in supported production paths.** No DB trigger enforces this; Backend must add C3 regression
coverage for all revision UPDATEs. Test fixture/direct SQL mutations are not product transitions.
Full writer inventory and AU-3 design: `P2-120g_REVISION_INVARIANT_AU3.md`.

### Coordinator working rulings (integrator, 2026-11-07)

Cite as **Coordinator working ruling (integrator), 2026-11-07** — not as Chandra decisions:

| ID | Ruling |
|----|--------|
| Q-RF5-C | RF-5 enforcement keys on `guardianEligibility !== 'eligible'`. |
| Q-RF5-D | Return-to-class invalidates the release permission; every later attempt re-runs the full checks. |
| Q-RF5-E | O2 takeover records a superseding party, keeps the grant row and its history, and never revives the delegate's permission. |

Pending Chandra (contract as **fail-closed**, labelled OPEN / pending Chandra decision — do not invent final policy):

| ID | Topic |
|----|--------|
| Q-RF5-A | By-id read or revoke after restriction (E1/E2). |
| Q-RF5-B | Idempotency replay after ineligibility (E10). |

### RF-5 inventory (Security-owned, read-only)

Pass types **P1–P8** and enforcement points **E1–E18** are inventoried in `docs/security/RF-5-inventory.md` at main merge `ac6fc9a5` (P2-125s-prep). Architect contracts cite that path + SHA; this branch is based on `501fe3e2` and does not rebase onto the inventory commit.

### Non-goals / still open

- P2-076-Q1, Q2, Q4, custody (D08), QR bypass, delegate-without-QR.
- AUD-R retention duration/access/delete (item 3) — proposal track P2-122a; do not purge.
- RG-016 next-wave bus/walker/absent/visit-exit/batch/indoor (item 9) — proposal track P2-121a.
- parentStatus label (7), edge parity (8), demo token cleanup (13), worktree cleanup (17).

| Evidence | `packages/contracts` (TASK-P2-120a); `evidence/handoffs/TASK-P2-120a.md`; Coordinator record `CHANDRA_DECISIONS_2026-11-07.md`. |

## ADR-014 — Classroom dispositions (absent / bus / walker), visit exit, batch clearing + close (local synthetic)

| Field | Value |
|-------|-------|
| Status | **accepted as contract** for the local synthetic build — authority Chandra message **t529u** (Thu 2026-12-03 6:49 PM CT), **as reported by Coordinator**; standing ADR-013 (decision 15; items 3, 7, 8, 10, 11). (b) NEW required behavior ahead of Backend (TASK-P2-131a). Contracts / ADR / docs only. |
| Date | 2026-12-03 |
| Owner | RG Architect |
| Reviewers | RG Coordinator; RG Backend (P2-131b/c implement); RG Security (P2-131s); RG QA (P2-131q) |
| Scope | Local synthetic. Standard and Enhanced only. No GPS, geofence, hardware or QR bypass. Out: bus routing, transport logistics, vehicle identification, new custody authority, displays, native, website, SMS, identity, analytics, publishing, cloud, pilot, live hardware. Untouched: audit retention, custody, offline policy, old P2-076-Q1/Q2/Q4, QR bypass, delegate-without-QR; SEC-004 open; edge parity deferred. |
| Problem | Session close is enforced but not achievable through product APIs: no route writes `absent`, bus/walker, visit `exited`, or batch `clearing`/`closed`; students without a car visit have no dismissal row. |
| Decision | See `docs/architecture/P2-131a_DISPOSITIONS_VISIT_EXIT_BATCH_CLOSE.md` and `packages/contracts` (OpenAPI paths, events, `audit/audit-events.p2-131a.json`). Summary below. |

| # | Ruling |
|---|--------|
| R1 | Bus/walker **reuse** domain `dismiss_other` → `dismissed_other_method` plus a method tag `bus`/`walker` (`student_dismissal.other_method`, `DismissalRow.otherMethod`). Source states narrowed to `expected`/`staging_requested`; `held` refused (holds stay effective; retain is the only exit). No new dismissal state. |
| R2 | **Roster provisioning at session start**: one `expected` row (visit null) per active student, inside the start transaction, idempotent (`NOT EXISTS` + `UNIQUE (session_id, student_id)`); car visit creation binds the provisioned row; an `absent`/`dismissed_other_method` row → visit creation 409 `STUDENT_UNAVAILABLE`. Once per school date under decision 15; reopen never re-provisions. |
| R3 | **Additive migration 0020 needed** (Backend writes it): `student_dismissal.other_method TEXT NULL` with CHECK `IN ('bus','walker')` and CHECK `other_method IS NULL OR state = 'dismissed_other_method'`. Nothing else. |
| R4 | **PRD-009.1 stays Not met / OPEN**: recording alone is not the "approved method-specific confirmation" (spec 08:19) until Chandra says so; Q3 mismatches cannot be recorded; no implementation/test evidence yet. |
| Ops | `POST /dismissals/{id}/mark-absent`, `POST /dismissals/{id}/dismiss-other-method` (classroom_staff assigned, school_admin school-scoped with required reasonCode); `POST /dismissals/{id}/revert` (school_admin); `POST /visits/{id}/exit`, `POST /batches/{id}/begin-clearing`, `POST /batches/{id}/close` (rcc_operator). Existing session close/reopen reused unchanged. |
| Invariants | Recording a disposition never releases a student, clears holds, resolves cases, or grants guardian authority. `absent`/`dismissed_other_method` block car pickup via 409 `STUDENT_UNAVAILABLE` (decision 15), also after close. No audit deletion or retention change. Bus/walker carry no vehicle fields (PRD-009.3). Visit exit / batch close never change a dismissal; batch close never exits visits. |
| Codes | Reused: `VALIDATION`, `ROLE_DENIED`, `CLASSROOM_DENIED`, `DISMISSAL_NOT_FOUND`, `VISIT_NOT_FOUND`, `BATCH_NOT_FOUND`, `SESSION_CLOSED`, `SESSION_NOT_ACTIVE`, `VERSION_CONFLICT`, `STALE_VERSION`, `INVALID_TRANSITION`, `INVALID_STATE`, `BATCH_UNRESOLVED`, `EXIT_NOT_CONFIRMED`, `RECONCILIATION_INCOMPLETE`, `VISIT_DISASSOCIATED`, `IDEMPOTENCY_KEY_REUSE`, `STUDENT_UNAVAILABLE`. **NEW:** 409 `METHOD_MISMATCH` (bus/walker; plan missing or different, or row bound to a car visit). |

**OPEN (asked of Chandra via Coordinator; contract is fail-closed, not final policy):**

| ID | Question | Fail-closed default |
|----|----------|---------------------|
| P2-131-Q1 | May `school_admin` and/or `rcc_operator` also record dispositions from RCC? | **Approved (Chandra, 2026-12-03 7:47 PM CT, as reported by Coordinator (t529s2288)):** `school_admin` may also record, school-scoped, with a required closed `reasonCode`. `classroom_staff` stays assigned-only; `reasonCode` optional for them. `rcc_operator` stays denied. |
| Q2 | Who, if anyone, may correct a wrong disposition? | **Approved (same authority):** `school_admin` may revert absent/bus/walker to `expected` via `POST /dismissals/{id}/revert` (closed reason, history kept, refused if any release exists on the school date). Never grants pickup authority; never revives a cancelled visit. |
| Q3 | Method differs from the live plan, or no plan? | **Approved (same authority):** 409 `METHOD_MISMATCH`; use the existing plan-change workflow. |

Also for Coordinator to route (R4): whether the classroom record counts as the approved method-specific confirmation for PRD-009.1.

| Evidence | `docs/architecture/P2-131a_DISPOSITIONS_VISIT_EXIT_BATCH_CLOSE.md`; `evidence/handoffs/TASK-P2-131a-architect.md`; `packages/contracts` P2-131a validator block. |

**P2-131a3 notes (Thu 2026-12-03 7:32 PM CT; authority t529u as reported by Coordinator; RCC P2-131r; contracts and docs only):**

| # | Ruling |
|---|--------|
| R5 | **Reconciliation gaps closed by cancel, not by extending exit.** `POST /visits/{visitId}/cancel` (`rcc_operator`; source `detected\|needs_resolution\|queued\|assigned_to_batch\|loading`; closed `reasonCode` `all_students_non_car\|false_detection`, server-verified) and `POST /batches/{batchId}/discard` (`rcc_operator`; every member visit cancelled; new domain batch command `discard`, no new state). Exit still means a confirmed physical exit. Refuses with 409 `INVALID_STATE` + closed `details.blockers` when a student is held, committed, in a live reservation, handed over or staging. Never releases a student, clears holds, resolves cases or grants authority. No new error codes. |
| R6 | `RECONCILIATION_INCOMPLETE` gains optional closed `details` (ids, states, versions, closed blocking codes; no PII). |
| R7 | `SessionSnapshot.visits` = `Visit`, `batches` = `BatchRow`, both `additionalProperties:false`; no drift found by key. |
| R8 | No student label on dismissal rows (Q-LBL1 OPEN; Q-ID1/Q-ID2 undecided). |

**OPEN (fail-closed, asked of Chandra via Coordinator):** **Q-VC1** may staff cancel a visit whose students are still `expected` because the pickup was abandoned? Default: no. **Q-VC2** a `pickup_resolved` visit in a `held` batch (or a batch mixing cancelled and live visits) has no terminal path; default: session stays unclosable, `details` names it. **Q-LBL1** student label on dismissal rows; default: none. Evidence: `docs/architecture/P2-131a3_RECONCILIATION_GAPS.md`; `evidence/handoffs/TASK-P2-131a-architect.md` section 7; `packages/contracts` P2-131a3 validator block.


**P2-131a4 notes (Thu 2026-12-03 7:47–7:52 PM CT; Chandra t529s2288 as reported by Coordinator; Security review `6638d10b`; P2-131s plan `9eda4401`):**

| # | Ruling |
|---|--------|
| R9 | **P2-131-Q1 approved, Q2 approved, Q3 approved** as in the table above. Closed enums only; no free text. |
| R10 | **Check precedence (ruling 1):** `INVALID_TRANSITION` before `METHOD_MISMATCH` was already the contract and matches Backend `1902b424`. No Backend change. |
| R11 | **mark-absent keeps `visitId` (ruling 2).** Intended; `all_students_non_car` depends on the binding; sibling visits continue; absent student stays blocked by `STUDENT_UNAVAILABLE` on reserve/commit/handoff/confirm. Exit/batch must not release them. No Backend change for the binding. |
| R12 | Security `6638d10b`: close/roster driven by `student_dismissal` (not leftover `visit_student` / `Visit.studentIds`); `student_not_expected` refuses a whole `false_detection` cancel (no partial unbind); discard re-checks membership in-transaction. |
| R13 | **Q-A1 = Q-VC2 OPEN** (fail-closed: no new terminal path for a held batch/visit). **Q-A2 / Q-C4 OPEN** (no close override; school_admin can record). **Q-A3 OPEN** (fail-closed default: `STUDENT_UNAVAILABLE` also on driver-verification, QR validate, presentation mint/renew, guardian-arrival). **Q-A4:** do not auto-invalidate a commit; revert is refused while a release exists. **Q-A5–Q-A11** technical, in the design doc. |

**Still OPEN:** Q4 / PRD-009.1, Q-VC1, Q-VC2 / Q-A1, Q-LBL1, Q-A2/Q-C4, Q-A3, Q-A15 (breadth of "any release"; fail-closed default ships; P2-131a6 adds `visit_party_on_cancelled_visit` additively and does not narrow Q-A15), Q-C10 (extra revert safeguards; Q2 stays approved with none added). Evidence: `docs/architecture/P2-131a_DISPOSITIONS_VISIT_EXIT_BATCH_CLOSE.md` §§10–15; `evidence/handoffs/TASK-P2-131a-architect.md` §§8–13.

**P2-131a6 notes (Thu 2026-12-03 9:28 PM CT; Coordinator, Security NF-33 on `13e15198`):** **INV-TERMINAL-VISIT-NO-AUTH** — Enhanced authorization writes tied to a visit refuse `cancelled` / `exited` / `pickup_resolved` with 409 `INVALID_TRANSITION` (reuse `TERMINAL_VISIT_STATES`), after not-found and scope, before student-level checks, zero writes, not bypassable via a stale `visit_student` or `visit_party` while the dismissal is unbound. Routes listed in design §15 (including both commits, QR validate as 409 not 200 `WRONG_SCOPE`, arrival already contracted, handoff `visitId` body, confirm-physical when the commit's visit is terminal). Revert blocker `visit_party_on_cancelled_visit` (any `visit_party` on a cancelled visit, including `checkpoint_confirm`). Q-A15 `qr_presentation_validated` remains QR-validate-only. Regression `C2W-STALE-PARTY` must flip to PASS.


**P2-131a7 notes (Sat 2026-12-12 12:10 AM CT; Coordinator, QA P2-131q a6 regressions on `b759c2ba`; main `730f537c` has the same runtime):** (1) **Session close precedence pinned** (as built, fail closed, no behaviour change): role and body validation, then `SESSION_NOT_FOUND` / `STALE_VERSION` / `ALREADY_CLOSED` / `INVALID_STATE`, then `DISPOSITION_INCOMPLETE`, `HELD_STAFF_REQUIRED`, `RECONCILIATION_INCOMPLETE`, `ACKNOWLEDGEMENT_INCOMPLETE`. R2 provisioning means a roster with any `expected` row always returns `DISPOSITION_INCOMPLETE` first; QA fixtures settle the roster (design R2 consequence (d): Backend/QA update fixtures, not the rule). (2) Start provisioning does not bump the session version; the car-visit bind bumps the **dismissal** version 1 to 2 (pinned in the start description); T01's hardcoded `expectedVersion` is a stale fixture. (3) `HoldDismissalResponse` gains optional `otherMethod` (null only), matching cloud-api's single dismissal DTO; additive. (4) `confirmGuardianArrival` is in NF-33 scope (design §15 table). No new OPEN question. Evidence: `evidence/handoffs/TASK-P2-131a-architect.md` `14.
**P2-131a8 notes (Sat 2026-12-12, 12:36 AM CT; Coordinator, Backend c3 ruling requests):** (1) `authorizeHandoff` and `confirmPhysicalHandoff` refuse a visit in `cancelled` / `exited` / `pickup_resolved` in **Standard and Enhanced** (409 `INVALID_TRANSITION`, zero writes); INV-TERMINAL-VISIT-NO-AUTH amended to every mode for these two routes; no Standard exception found; as built at `d07af09b` the guards are Enhanced-only (Backend delta, handoff `15.4). (2) NF-30 canonical ids cover revert, mark-absent and dismiss-other-method: lower-case a uuid-shaped path id at entry so the idempotency `target` is canonical. Other uncovered mutating routes are inventoried in handoff `15.3 (P2-113 backlog, not a delta). Q-A15 untouched. Design `16.



**P2-131a5 notes (Thu 2026-12-03 8:19 PM CT; Coordinator, RCC P2-131r round 3 `ebeb001f`):** `held` is not a `discard` source (409 `INVALID_TRANSITION`). Cancel of a visit in a `held` batch is 409 `INVALID_STATE` / `batch_held` (a held student was already `student_held`). RCC `NOT_OFFERED` for both is correct. Q-A1 / Q-VC2 stay OPEN: no terminal path for a held batch; the session stays unclosable; no force-close. Session-close details use `hold_resolution_required` for a held batch (not `discard_or_complete_required`).


**P2-131a4b notes (Thu 2026-12-03 7:58 PM CT; Coordinator folding Security plan `e7cd2fe4`):** Adopted route `POST /dismissals/{dismissalId}/revert` = Security placeholder `POST /v1/dismissals/{id}/revert` (OpenAPI omits `/v1`). Q-A12: one shared record schema; `school_admin` required closed `reasonCode`; `classroom_staff` may omit. Q-A13: refuse 409 `INVALID_STATE` / `visit_binding_live` while a live visit is bound; after cancel, revert clears `visit_id`; a revert never re-binds (overrides the P2-131a4 keep-live-binding effect). Q-A14: `held` / retained / `handed_over` are 409 `INVALID_TRANSITION`. Q-A15 fail-closed default (OPEN for Chandra): any reservation, commit, handover or QR-validate row for that student and school date, whatever its status including expired or invalidated, blocks revert. **INV-REVERT-1:** a revert never clears a hold, never releases a student, and never re-binds a visit. Q2 remains exactly as approved; no extra safeguards; Q-C10 pending.

