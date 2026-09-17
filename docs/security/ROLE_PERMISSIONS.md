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
| Create/start session | — | ✓ | delegated | — | — | — | — | — | — | — |
| Ingest observation | — | — | — | — | — | — | — | — | — | ✓ (own) |
| Resolve visit | — | — | ✓ | ✓ | — | — | — | — | — | — |
| Lock/stage batch | — | — | ✓ | — | — | — | — | — | — | — |
| Ack staging / ready | — | — | — | — | ✓ assigned | — | — | — | — | — |
| Driver verification | — | — | — | — | — | if role | ✓ Enhanced | — | — | — |
| Validate QR | — | — | — | — | — | if role | ✓ | — | — | — |
| Authorize release / confirm handoff | — | — | — | — | — | ✓ | — | — | — | — |
| Create/revoke delegation | — | policy | — | — | — | — | — | ✓ linked | — | — |
| Authorize exit (command) | — | — | ✓ | — | — | — | — | — | — | — |
| Close session | — | ✓ | delegated | — | — | — | — | — | — | — |

## Offline / degraded notes

- Enhanced release commits and new delegated pickups require cloud authority (specs/05).
- Device identity ≠ operator identity.
- `SIGNAL_ACTUATION_ENABLED` must remain false until commissioning.

## Review

RG Security owns negative test cases (RG-003). This matrix is **specified** for M0, not yet API-enforced end-to-end.

---

## W1-020 / RG-003 updates (2026-09-17)

- Machine-readable matrix: `docs/security/access-matrix.csv` (roles × actions × scope; **UI-only vs API-enforced/partial**).
- Full threat model: `docs/security/threat-model.md` (runtime vs build-time sections).
- Enforcement reality check: cloud-api currently enforces **school membership** via `X-School-Id` + Bearer actor id, and some resource school filters. **Per-operation role gates are incomplete** — treat matrix rows marked `partial-API` / `specified-not-built` as **not** release-ready. See finding SEC-001.
- QR validation/consumption remains **specified** pending RG-011; validation ≠ consumption remains mandatory.
- Bots on the shared agent computer are shared-credential peers (build-time), not runtime principals.
