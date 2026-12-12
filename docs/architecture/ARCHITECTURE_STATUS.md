# Architecture status

Snapshot for local P2 (D02). Source records: `docs/architecture/DECISIONS.md` and `docs/delivery/OPEN_DECISIONS.md`.  
This list separates **accepted for this workspace** from **still proposed**. It is not a hardware-reduction approval and not a NestJS migration plan.

## Accepted

| ID | Decision | Notes |
|----|----------|-------|
| ADR-002 | TypeScript monorepo with **npm workspaces** | Accepted for local M0 tooling. Exact NestJS/Next.js majors stay **L03 (proposed)**. |
| ADR-004 | `@rideguard/domain` owns deterministic transitions | Accepted for M0 implementation. No LLM on the release path. |
| ADR-009 | No pickup-bay entities | Accepted (PRD-004). Lane + batch only. |
| ADR-010 | Parent-web on **Next.js** | Accepted for P2 (Chandra, 2026-09-17 CT). OpenAPI id **D16**. Not Vite. |
| ADR-011 | `services/cloud-api` stays **Fastify** | Accepted for this workspace (TASK-P2-033, 2026-10-02). Decision only — **not** a Nest rewrite and **not** a second backend. |
| ADR-012 | Guardian arrival = **staff-confirmed checkpoint** (RG-016 Option A) | Accepted for local synthetic (Chandra, ~9:30 PM CT 2026-10-15). Contracts P2-076/076b; implemented in cloud-api by P2-077/P2-077b (merged `fececc5`); not in the running demo. Arrival is not authority. RG-016 / SEC-004 open. P2-076b adds read `GET /visits/{visitId}/students/{studentId}/guardians` (names only, opaque restricted). |

## Proposed

| ID | Decision | Notes |
|----|----------|-------|
| ADR-001 | Modular monolith + separate edge service | Package guidance. Not yet owner-accepted as a production topology. |
| ADR-003 | PostgreSQL as authoritative store | Schema authored. Not migrated against a live instance on this box. |
| ADR-005 | Realtime WebSocket or SSE | Deferred. Same topic as **L04**. |
| ADR-006 | Identity via OIDC (+ MFA for privileged staff) | No production IdP. Local demo uses synthetic bearer (SEC-003). |
| ADR-007 | Containers / Terraform | Not applied. Docker absent locally. `SIGNAL_ACTUATION_ENABLED=false`. |
| ADR-008 | Enhanced authorization commit protocol | Specs/05. M2 / RG-011. M0 only models states. |
| L03 | NestJS / Next.js exact majors | Proposed. Lockfile pins what is installed. NestJS is **not** the cloud-api framework (see ADR-011). |
| L04 | Realtime transport (WS vs SSE) | Proposed. M1 RCC choice still open (ADR-005). |

## Future ADR items

Not decisions. Recorded so a later ADR can pick them up; nothing here is accepted or proposed policy.

| Item | Status | Notes |
|------|--------|-------|
| Migration ledger / forward-only migrations | **Future item (not a decision)** — recorded TASK-P2-097d, Oct 25 2026 | Today migrate.mjs re-runs every file and requires idempotency; there's no ledger or checksum runner. Coordinator decided Oct 25 to keep the in-place 0018 idempotency edit, because 0018 was never applied to a persistent DB (demo at 0017). If a migration ledger is introduced, migrations become forward-only from then on (no in-place edits of applied files). Runners: `infra/pglite/migrate.mjs`, `infra/tcp-postgres/migrate.mjs`. Owner for any ADR: Coordinator / DevOps. |
| Driver verification person binding (NF-14) | **CLOSED for contract (P2-120a / Chandra decision 12, 2026-11-07)** — Backend must implement; Security verifies before NF-14 closes | `driverPersonId` must be a validated pickup-person identity bound to the visit party + verification (422 `DRIVER_PERSON_MISMATCH` on record). Handoff must refuse unbound/mismatched person. As-built at `501fe3e2` still free-text — contract ahead of implementation. |
| Canonical lower-case UUIDs contract-wide (remaining driver split) | **Backlog (Architect recommendation), not a decision or change**, recorded TASK-P2-097r, Oct 30 2026 | Only QR validate's `visitId` is canonical-lower-only today (Backend P2-112c, main `e87e7be9`). The rest still splits by driver: Postgres/PGlite `uuid` columns fold case, sql.js `TEXT` compares bytes. Remaining `/i` regexes: `exceptionsService.ts:72`, `sessionService.ts:170`, `batchService.ts:290`, shared `UUID_RE`/`isUuid` in `authorizationProtocolService.ts:1018-1019`; Architect also found `exceptionsService.ts:2181`, `pickupPlanService.ts:679`, `dismissalService.ts:85`, `guardianArrivalService.ts:24`. Text compares of a DB id against a caller id (Backend inventory): `authorizationProtocolService.ts` :145 :242 :735 :850 :888 :976 :1347; `dismissalService.ts` :402 :453 :531 :634; `batchService.ts:179`. Commit idempotency is keyed on the raw id: UPPER then lower with the same key gives 409 `ALREADY_CONSUMED`, not a replay (Backend P2-112c). **Recommendation:** adopt canonical lower-case UUIDs contract-wide, enforced with the same 422 `VALIDATION` before any DB read on every route; key idempotency on the canonical id; then add lower-case uuid `pattern`s to the schemas (today only `ValidateQrRequest.visitId` has one). Owner for any ADR: Coordinator / Chandra; implementation Backend + Architect. **Delivery backlog:** `docs/delivery/BACKLOG.md` item **P2-113**; P2-097s (main `f5a52e12`) appended the commit-route residuals there: party-neutral `commitReservation` returns 404 `RESERVATION_UNKNOWN` for a non-uuid path id (case-insensitive check); upper-case path id untested there (Architect probe: sql.js 404, PGlite 200, so unspecified); malformed `delegationId` path param on `commitDelegationConsumption` untested (unspecified). The delegation commit body `reservationId` is now canonical-lower-only (422, P2-115b OBS-13; contract P2-097s). |
| Per-student per-school-date release (NF-18) vs proposal invariant 3 | **Formal reword DONE (P2-120a / Chandra decision 15, 2026-11-07)** | INV-01 and proposal invariant 3 carry annotated amendments. Session policy: at most one active session per school+date (`SESSION_DATE_ACTIVE`). c3 clarified. Closed-session releases still count (P2-115b). |

## Explicitly not accepted

- Rewriting `services/cloud-api` from Fastify to NestJS.
- A second backend for Parent or staff.
- Pickup-bay fields, production IdP, carpool custody (OPEN_DECISIONS **D08**, M3), or QR consume (RG-011 / SEC-002).

## Related contracts

Pickup-plan change **cancel** semantics (TASK-P2-029) are specified in `docs/architecture/PICKUP_PLAN_CHANGE_SEMANTICS.md` and `POST /v1/pickup-plan-change-requests/{changeRequestId}/cancel`. That is a contract, not an ADR.

Exception / audit / staff-membership routes (TASK-P2-031a, RG-016 first slice) are specified in `docs/architecture/EXCEPTIONS_CONTRACTS.md`. Resolve stays `exception_operator` only. That is a contract, not an ADR, and not a live-signal toggle.

RG-016 session close, secondary approval, and the C3 resolution map (TASK-P2-041) are specified in `docs/architecture/RG016_SESSION_CLOSE_AND_RESOLUTIONS.md`. RG-016 is not closed. Resolve stays `exception_operator` only. Close/reopen stay `school_admin` only. That is a contract, not an ADR.

Restricted-guardian contracts (TASK-P2-083a, after Backend P2-083 RF-1/2/3): 409 `PICKUP_RESTRICTED` on plan-change create, guardian cancel and delegation create; 403 no-link code on plan reads (see P2-084a); `GuardianRelationship.restrictionRef` null-only; restricted links omitted. Restricted = active row with non-empty `restriction_ref` (implementation definition; Q2 open). 'See office' guardian hint is PROPOSED only (`docs/architecture/GUARDIAN_RESTRICTED_LINK_HINT_PROPOSAL.md`). Contract, not an ADR. RG-016 / SEC-004 open.

Guardian no-link code (TASK-P2-084a): canonical 403 `RELATIONSHIP_REQUIRED` on every guardian route; `RELATIONSHIP_DENIED` is a deprecated alias, no longer emitted by cloud-api (P2-084b) (`docs/architecture/GUARDIAN_RELATIONSHIP_ERROR_CODES.md`). List reads omit restricted and expired-only children (current behavior). Delegation by-id read/revoke for an ineligible creator is opaque **404 `NOT_FOUND`** as built (Backend P2-123c / Architect P2-120c); older ungated by-id OPEN (Q2/Q3) prose is **superseded** by the P2-120a fail-closed working rule (Q-RF5-A pending Chandra). Contract, not an ADR.

Handoff codes (TASK-P2-086a, for Backend P2-086 / Security R-1, R-2): authorizeHandoff returns 409 `NOT_ASSOCIATED` for any visit/dismissal association failure (both modes) and 403 `AUTHORIZATION_INVALID` in Enhanced without a committed consumption. `VISIT_MISMATCH` stays on reserve/commit/arrival. See `docs/architecture/HANDOFF_ASSOCIATION_AND_CONSUMPTION_CODES.md`. C1 open. Contract, not an ADR.

APPROVED D1–D9 (TASK-P2-087, Chandra Oct 16 2026 9:37 AM CT): Enhanced guardian reserve/commit without a delegation, bound to the recorded visit_party (NF-1) with handoff eligibility recheck (NF-2) — `docs/architecture/ENHANCED_GUARDIAN_RESERVE_COMMIT_PROPOSAL.md`. Implementation DEFERRED to P2-088 until QA P2-085 and the demo refresh pass.

Contracts (TASK-P2-088c, P2-087 D1–D9 approved as reported by Coordinator): `POST /visits/{visitId}/students/{studentId}/reserve-release` and `POST /release-reservations/{reservationId}/commit-consumption` (pickup_staff; party from visit_party; partyType only), D4/NF-1 on delegation routes, D3/NF-2 at handoff. Backend P2-088 not merged. Refusal-audit wording (§8 vs nothing-written) with Chandra. Contract, not an ADR.

Delegate-pass timezone (TASK-P2-097 Part 1, authorized by Chandra Oct 25 2026 2:15 PM CT as reported by Coordinator; for Backend P2-094 / Parent P2-095): `DelegatePassSnapshot.timezone` (optional, nullable IANA string) on all four `/claims/{claimToken}…` responses, sourced from the existing `school.timezone` column (no migration). Display only; the server remains the authority on presentation expiry. Fallback (amended per Coordinator decision): explicit "time zone unavailable" state, no device-time substitution. `schoolDate`/`windowStart`/`windowEnd` are null only when outcome is `invalid` or `denied` (no trustworthy grant; widened in P2-097d `1cb1ea7`), never "". Contract, not an ADR.

Session-close remaining students (TASK-P2-097 Part 4, RG-016 PRD-009.2): 409 `DISPOSITION_INCOMPLETE` uses `DispositionIncompleteError` (ErrorBody plus `details.remainingCount` / `remainingStudents`, a complete, ordered, names-only list with non-terminal states only). Other 409 codes keep the plain ErrorBody. Backend P2-094 pending. Contract, not an ADR. RG-016 / SEC-004 open.

`authorized_driver` write path (TASK-P2-097p, re-verified at main `efce4fd`): seed-only. No cloud-api route, service or migration inserts or updates `authorized_driver`; the only product-code writer is the synthetic seed (`services/cloud-api/src/db/seed.ts:312-319`). The e2e harness toggles rows directly in the DB as a test fixture (`tests/e2e-journeys/p2-091/lib/common.ts:113,123`). Recorded as PF-2, decision 5 (as reported by Coordinator); `docs/delivery/OPEN_DECISIONS.md` row 5 is still listed as unanswered by Chandra, so this records the as-built fact only. The Enhanced handoff gate (`dismissalService.ts:573-577`) is contracted as built; whether it applies to a guardian party, and whether a walk-up guardian needs a driver verification, stay OPEN for Chandra. Contract, not an ADR.

QR validate refusal for a pass whose student is not on the visit (TASK-P2-097p, Backend P2-111 NF-17): 200 `valid: false` `WRONG_SCOPE`, nothing written, no identifiers echoed; not `VISIT_MISMATCH` (that stays the 409 code on reserve/commit). The 200 body is now `ValidateQrResult` in OpenAPI. Q3 unchanged and OPEN. Contract, not an ADR.

QR validate binding order (TASK-P2-097q, Backend P2-112b, as built at main `b2e01c1f`): validate applies reserve's visit binding (visit_student, dismissal bound to this visit, no disassociation, delegation date = session date) as a read-only check before `QR_EXPIRED`, lazy expiry and grant-state checks. Every `WRONG_SCOPE` is one neutral body ("Visit not found in school scope", no identifiers). On reserve/commit the same conditions stay 409 `VISIT_MISMATCH` / `VISIT_DISASSOCIATED` / `DELEGATION_DATE_MISMATCH` (documented difference). A non-UUID `visitId` is 422 `VALIDATION`. Updated by TASK-P2-097r (Backend P2-112c, main `e87e7be9`): validate accepts only a canonical lower-case `visitId`; upper- or mixed-case is the same 422 "visitId must be a uuid" before any DB read, with nothing written and no idempotency record. Other routes are unchanged (see the Future ADR items backlog row). Contract, not an ADR.


P2-120a (Chandra decisions 1, 2, 4, 5, 6, 10, 11, 12, 14, 15, 16 + P2-097t; ADR-013; 2026-11-07): closes contract OPEN for Q3, C1, Standard confirm split, session policy, rcc_operator Hold/Retain (documented + conflicts flagged), reopen reasons, driverPersonId/NF-14, Q5 acceptance-before-approve, O2 takeover, RF-5 use-point documentation (P1–P8 / E1–E18 cite `docs/security/RF-5-inventory.md` @ `ac6fc9a5`). Q-RF5-A/B remain OPEN pending Chandra (fail-closed). Still UNAPPROVED: P2-076-Q1, Q2, Q4, custody, QR bypass, delegate-without-QR. Contract, not product code.

P2-120c (2026-11-07): docs/contract prose only (no behaviour change). Aligns OpenAPI with Backend P2-123a/b/c: revoke-delegation opaque 404; as-built `AUTHORIZATION_INVALID` on verification (`assertDriverPersonBound` + ineligible match) and confirm (`recordedPickupEligible`); NF-14 `driverPersonId` binds to guardian user id or actual delegation id (422 `DRIVER_PERSON_MISMATCH`; no `authorized_driver` API — PF-2 guardian-on-foot pending Chandra, fail-closed); approve lazy-sweep moved inside the write transaction so `INVITATION_NOT_ACCEPTED` writes nothing; ungated by-id and ungated verbatim-replay prose superseded by P2-120a fail-closed (Q-RF5-A/B pending Chandra). **OPEN gap:** no invitation-revoke HTTP route (tests revoke via DB writer) — recommend a future Architect+Backend task for a school_admin/guardian-scoped `POST /invitations/{id}/revoke` that mirrors deny's concurrency model; do not invent the route in this task. C1 Standard per-child and RF-5 E1–E18 prose cite `evidence/handoffs/TASK-P2-123c.md`. Contract, not an ADR.
P2-120f (2026-11-12, base `89383f39`): contracts and docs only; Backend implements after. (b) NEW: server-derived, optional `authorizationRevision` on `recordDriverVerification` (compared against `delegation.authorization_revision`; 409 `STALE_AUTHORIZATION`; 422 `VALIDATION` for a present non-integer or out-of-int32 value; guardian party stores 0; check order recorded; `STALE_AUTHORIZATION` added to the ADR-013 error-code list). Additive `audit_event` design for delegation create / revoke (stores the required reason) / lazy expiry, delegation-route reserve and commit, and invitation lazy expiry (Security AU-1 Low, AU-2 Medium); refusal auditing (Q-C) and read access OPEN; no retention, deletion or purge. P2-120d lazy-expiry wording corrected (as built no `audit_event` is written for the expiry). Ruling: `docs/architecture/P2-120f_AUTHZ_REVISION_AND_AUDIT_COVERAGE.md`; catalog `packages/contracts/audit/audit-events.p2-120f.json`. Contract, not an ADR.
