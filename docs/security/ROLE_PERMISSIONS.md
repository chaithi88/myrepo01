# Role permissions matrix (M0)

Grounded in specs/05, specs/12, and specs/18.  
**UI visibility is not authorization.** Every role must be tested on direct API, jobs, exports, and websocket topics (INV-03).

Modes: **STANDARD** | **ENHANCED_SECURITY** only. Classroom vs pickup is a **role**, not a mode.

## Roles

| Role | Scope | Primary capabilities | Explicit denials |
|------|-------|----------------------|------------------|
| District admin | Tenant | School onboarding, district policy templates | Not inherently a pickup verifier; no silent impersonation of guardians |
| School admin | School | Roster, staff memberships, policy, relationships, session setup/close | Cannot invent guardian permission; live mode change requires pause/reconcile/audit |
| RCC operator | Assigned session | Visits, batches, staging requests, authorize-exit requests, queue corrections (audited) | No device identity; cannot consume delegation; no physical signal without interlocks |
| Exception operator | Permitted exception types | Resolve typed exceptions with reason/evidence | Cannot grant guardian rights; cannot erase history |
| Classroom staff | Assigned students/classes | Acknowledge staging, mark ready, return-to-classroom corrections | Cannot confirm handoff or driver verification unless also granted those roles |
| Pickup staff | Assigned session | Confirm physical handoff; retain student with disposition | Standard: no mandatory driver verification. Enhanced: handoff blocked without verification/authz |
| Enhanced verifier | Assigned session + Enhanced mode | Record driver verification; validate QR presentations | Validation ≠ consumption; forwarded QR ≠ driver identity |
| Guardian | Linked students only | Plans, delegation create/revoke (policy), carpool approval for own child | No cross-family access; no staff operational commands |
| Temporary delegate | Single grant | View scoped invitation / rotating QR presentation | No app install required; no roster browse; no multi-student grant by inference |
| Display account | Assigned display | Read limited staging fields | No mutations; no PII beyond approved display policy |
| Device adapter | Enrolled device | Submit own observations/feedback | Cannot act as human operator; unknown fields cannot grant access |
| Edge service | School session | Local operational transitions, signal command issuance to controller | Rejects stale epoch; discards expired commands on reconnect |
| Cloud authorization service | Tenant/school grants | Serialize grant/revoke/consume | Not a second writer of physical workflow state |
| Support | Time-limited audited scope | Read/diagnose per ticket | Cannot silently impersonate guardian; access expires |

## Critical operation matrix

| Operation | District | School admin | RCC | Exception | Classroom | Pickup | Enh. verifier | Guardian | Delegate | Device |
|-----------|----------|--------------|-----|-----------|-----------|--------|---------------|----------|----------|--------|
| Create/start session | — | ✓ | ✓ (SESSION_MUTATION_ROLES) | — | — | — | — | — | — | — |
| Ingest observation | — | — | — | — | — | — | — | — | — | ✓ (own) |
| Resolve visit | — | — | ✓ | ✓ | — | — | — | — | — | — |
| Lock/stage batch | — | — | ✓ | — | — | — | — | — | — | — |
| Ack staging / ready | — | — | — | — | ✓ assigned | — | — | — | — | — |
| Driver verification | — | — | — | — | — | if role | ✓ Enhanced | — | — | — |
| Validate QR | — | — | — | — | — | if role | ✓ | — | — | — |
| Authorize release / confirm handoff | — | — | — | — | — | ✓ | — | — | — | — |
| Create/revoke delegation | — | policy | — | — | — | — | — | ✓ linked | — | — |
| Authorize exit (command) | — | — | ✓ | — | — | — | — | — | — | — |
| Close/reopen session | — | ✓ only | — (A2; 403 ROLE_DENIED) | — | — | — | — | — | — | — |
| Record absent / bus / walker disposition (P2-131a, **not built**; P2-131-Q1 APPROVED as reported by Coordinator, local synthetic only) | — | ✓ school-scoped, closed reason required | — | — | ✓ assigned classroom only | — | — | — | — | — |
| Revert a disposition to expected (P2-131 Q2, **not built**; APPROVED as reported by Coordinator, local synthetic only) | — | ✓ only; reason required; refused if any release exists; history kept | — | — | — | — | — | — | — | — |
| Visit exit / cancel; batch begin-clearing / close / discard (P2-131a, P2-131a3, **not built**) | — | — | ✓ | — | — | — | — | — | — | — |

## Offline / degraded notes

- Enhanced release commits and new delegated pickups require cloud authority (specs/05).
- Device identity ≠ operator identity.
- `SIGNAL_ACTUATION_ENABLED` must remain false until commissioning.

## Review

RG Security owns negative test cases (RG-003). Session/visit/batch/dismissal/verification **mutations** are API role-gated as of W1-023 (SEC-001 closed). Reads, observation ingest, jobs/exports/websockets, and OIDC remain incomplete relative to full M0 matrix.

---

## W1-020 / RG-003 updates (2026-09-17)

- Machine-readable matrix: `docs/security/access-matrix.csv` (roles × actions × scope; **UI-only vs API-enforced/partial**).
- Full threat model: `docs/security/threat-model.md` (runtime vs build-time sections).
- Enforcement reality check (updated W1-023 / 2026-09-17 Security re-check): cloud-api enforces **school membership** via `X-School-Id` + Bearer actor id, **and** `requireRole` on session/visit/batch/dismissal/verification mutations (SEC-001 **closed**). Rows still marked `specified-not-built` / observation ingest without device_adapter gate / SSE role gate + export/async-job scope (SEC-008 KEEP OPEN after P2-021a; SSE school-scoped but membership-only) / Bearer=user-id closed locally as SEC-003 (networked residual) remain **not** full release-ready.
- QR validation/consumption remains **specified** pending RG-011; validation ≠ consumption remains mandatory.
- Bots on the shared agent computer are shared-credential peers (build-time), not runtime principals.

## W1-023 / SEC-001 close (2026-09-17)

- Independent Security re-check: `evidence/handoffs/TASK-W1-023-security-recheck.md`
- Evidence: `docs/security/evidence/w1-023-recheck/`, `evidence/test-runs/2026-09-17-w1-023-security-recheck/`
- Synthetic only; no G1 / live-school claim.

---

## P2-007 / Parent–delegate extensions (2026-09-17)

- Threat slice: `docs/security/parent-delegate-threat-slice.md` (PD-T1..T10).
- Access matrix CSV extended with guardian isolation, invitation deny, delegate claim/presentation, and session-storage rows.
- **Guardian:** linked students only; no cross-family; no sibling inference; no cross-school without per-school relationship; create/revoke delegation per linked student only.
- **Temporary delegate:** opaque claim redeem + rotating presentation view only; no staff commands; cannot consume (cloud RG-011).
- **Session storage:** parent-web must not adopt staff Bearer=`user-id` (SEC-003); CSRF required if cookie sessions (SEC-016).
- Enforcement reality on tip `03d18ba`: OpenAPI `/delegations*` present; **cloud-api guardian/delegate routes not built**; apps scaffolds. Rows remain `specified-not-built` / `API-required`.
- **SEC-002 closed** (2026-09-17 Security re-check) — validation ≠ consumption; reserve→commit→consume on cloud-api. **SEC-014** presentation mint/claim remains open (P2-005).
