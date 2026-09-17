# RideGuard threat model (RG-003 / W1-020)

**Input revision:** git HEAD `263e6d918be19a725ee9236d34a82901f4cab8b7` (branch `task/W1-020-security-threat-model`)  
**Specs read:** 01–06, 12–14, 18; `docs/architecture/DECISIONS.md` ADR-001–009; `docs/security/ROLE_PERMISSIONS.md`; domain authorization + `services/cloud-api/src/auth`  
**Classification:** **specified** with partial **simulated** negative fixtures. Not production-approved. No FERPA/COPPA certification asserted.  
**Bot premise:** Separate Bots on the shared agent computer are **shared-credential peers**, not isolated principals (AGENTS.md). Secrets for production must not live in this environment.

This document separates **runtime product threats** (school dismissal system in operation) from **build-time agent threats** (development Bots, CI, shared box). Do not conflate the two.

---

## A. Runtime product threats

Trust boundaries (runtime):

| Boundary | Inside | Outside |
|----------|--------|---------|
| TB-R1 Cloud API | Authenticated tenant/school-scoped services, DB | Public internet, browsers, SMS clients |
| TB-R2 Edge | Local workflow, device adapters, signal gateway | Cloud WAN, physical readers/controllers, staff LAN clients |
| TB-R3 Device | Enrolled adapter identity | Spoofed RFID/LPR/loop traffic, cloned tags |
| TB-R4 Guardian/delegate channel | Opaque claim/presentation tokens | Forwarded SMS/QR, screenshots, analytics referers |
| TB-R5 Physical | Staff eyes, handoff confirmation, emergency controls | Software-only “green” claims |

### A1. Unauthorized guardian linking

| Field | Content |
|-------|---------|
| Attacker capability | Account takeover of a phone/email; social engineering school admin; forged roster import |
| Trust boundary | TB-R1 |
| Impact | Wrong adult gains plans/delegation for a student; wrongful release path |
| Mitigation (specified) | School-reviewed invitation or authoritative roster link; verified phone ≠ guardianship (specs/05); MFA for privileged staff |
| Test | Negative API: link without school review denied; guardian sees only linked students |
| Residual risk | Compromised school admin still can approve bad links — audit + dual control TBD |
| Owner | RG Backend (enforcement), RG Security (abuse tests), school admin (ops) |
| Current evidence | **Gap:** guardian linking APIs not implemented in M1 cloud-api slice; matrix only |

### A2. Stolen staff credentials

| Field | Content |
|-------|---------|
| Attacker capability | Phished OIDC session; stolen Bearer token (local synthetic today uses user id as Bearer) |
| Trust boundary | TB-R1 |
| Impact | Staging, handoff, exit authorization, verification writes as that role |
| Mitigation | OIDC + MFA for privileged staff (ADR-006 proposed); short sessions; revoke membership; audit actor |
| Test | Deactivated membership → 401/403; role matrix denials on direct API |
| Residual risk | Local synthetic auth is **not** OIDC; Bearer=`app_user.id` is demo-only and **high risk if reused** |
| Owner | RG Backend / RG DevOps (IdP); RG Security (negative tests) |
| Current evidence | `resolveActor` checks membership; **no per-route role gate** observed → see finding SEC-001 |

### A3. Cross-school access

| Field | Content |
|-------|---------|
| Attacker capability | Authenticated staff for School A calls School B resources via header/body ID swap |
| Trust boundary | TB-R1 |
| Impact | Cross-tenant/school student PII, wrong handoff, policy bleed |
| Mitigation | Every request/job/media/subscription school-scoped (INV-03); membership required for `X-School-Id` |
| Test | Oak actor + Pine `X-School-Id` → `CROSS_SCHOOL_DENIED`; student attach wrong school denied |
| Residual risk | Body `schoolId` must never override header membership; export/jobs/websocket not fully covered |
| Owner | RG Backend |
| Current evidence | Membership check in `auth/actor.ts`; visit/session services throw `CROSS_SCHOOL_DENIED`. **Partial** — role still not checked |

### A4. Copied RFID

| Field | Content |
|-------|---------|
| Attacker capability | Clone passive tag; replay identifier at entrance reader |
| Trust boundary | TB-R3 |
| Impact | Vehicle/family association wrong → staging wrong child (Standard); Enhanced still needs verification |
| Mitigation | Observation ≠ visit resolution ≠ handoff; human resolve path; Enhanced blocks release without authz |
| Test | Spoofed observation accepted as observation only; cannot authorize_release without Enhanced checks |
| Residual risk | Standard mode intentionally has no mandatory driver verification — physical staff check remains critical |
| Owner | RG Edge (adapters), RG Backend (association), school ops |
| Current evidence | verificationService documents plate/RFID ≠ driver authorization |

### A5. Spoofed reader events

| Field | Content |
|-------|---------|
| Attacker capability | Unenrolled device posts observations; replay sequences; corrupt payloads |
| Trust boundary | TB-R2 / TB-R3 |
| Impact | Queue pollution, false arrivals, signal pressure |
| Mitigation | Enrolled device identity; sequence/idempotency; unknown fields cannot grant access; health inhibit |
| Test | Unauthenticated observation denied; duplicate deviceSequence → duplicate receipt |
| Residual risk | Device enrollment/signing not fully implemented for production hardware |
| Owner | RG Edge, RG Backend |

### A6. Forwarded QR links / presentations

| Field | Content |
|-------|---------|
| Attacker capability | Delegate forwards SMS claim URL or screenshots rotating QR to unauthorized person |
| Trust boundary | TB-R4 |
| Impact | Wrong adult presents valid-looking QR; if treated as driver identity → wrongful Enhanced release |
| Mitigation | Opaque tokens (no PII in URL); short presentation TTL (~60s proposed); **validation ≠ consumption**; forwarded QR ≠ driver identity; staff visual/ID policy; rate-limit |
| Test | Validate twice without consume still active; consume once then ALREADY_CONSUMED; wrong school WRONG_SCOPE |
| Residual risk | Human verifier bypass / social pressure; SMS provider compromise |
| Owner | RG Backend (RG-011), RG Security (fixtures), school policy |
| Current evidence | P2-004 / RG-011: `authorizationProtocolService` validate≠consume + reserve→commit; Security re-check closed SEC-002 on synthetic fixture (2026-09-17). Presentation mint/claim leakage remains **SEC-014**. |

### A7. Duplicate consumption

| Field | Content |
|-------|---------|
| Attacker capability | Parallel handoff commits; lost ACK retry with new idempotency key; double scan race |
| Trust boundary | TB-R1 / TB-R2 |
| Impact | Two releases for one grant; sibling/carpool confusion |
| Mitigation | Cloud serializes grant lock; idempotency key + `releaseCommitId`; INV-02 at most one consume |
| Test | Second consume → `ALREADY_CONSUMED`; duplicate Idempotency-Key replays same commit |
| Residual risk | Multi-connection Postgres `FOR UPDATE` not used (CAS+tx re-read fail-closed on sequential sql.js/PGlite). Non-delegation Enhanced `authorizeRelease` still mints local UUID (authorized-driver path; delegation consume via commit-consumption). |
| Owner | RG Backend (RG-011 done for protocol); residual hardening before multi-connection production claims |
| Current evidence | Domain INV-02 + releaseCommit decisions; cloud-api P2-004 suite (idempotent replay, revoke races); Security AB-01..04 model + API map — SEC-002 **closed** 2026-09-17 |

### A8. Stale authorization

| Field | Content |
|-------|---------|
| Attacker capability | Use revoked/expired grant; reconnect replay; old presentation after replacement; stale `expectedVersion` |
| Trust boundary | TB-R1 / TB-R2 |
| Impact | Release after parent revoke; signal replay after reconnect (PRD-010) |
| Mitigation | Revalidate grant+revision at commit; reservation expiry; discard expired signal commands; epoch fencing (INV-09/10) |
| Test | Revoked → cannot consume; VERSION_CONFLICT; STALE_EPOCH; COMMAND_EXPIRED |
| Residual risk | Offline Enhanced release explicitly blocked when cloud unavailable — if future offline lease added without school approval, risk rises |
| Owner | RG Backend, RG Edge |

### A9. Compromised edge

| Field | Content |
|-------|---------|
| Attacker capability | Root on school edge host; steal device certs; forge local transitions |
| Trust boundary | TB-R2 |
| Impact | Local workflow corruption; unsafe signal commands if actuation enabled |
| Mitigation | Edge outbound-only management; unique device identity; `SIGNAL_ACTUATION_ENABLED=false` until commissioning; cloud owns authz revisions |
| Test | Actuation flag false in uncommissioned env; stale epoch denied |
| Residual risk | Physical access to edge is high; treat as trusted for local ops but not for inventing cloud grants |
| Owner | RG Edge, RG DevOps, RG Release (commissioning) |

### A10. Malicious imports

| Field | Content |
|-------|---------|
| Attacker capability | CSV/SIS import with forged guardianship, tags, or admin roles |
| Trust boundary | TB-R1 |
| Impact | Persistent wrong authorization graph |
| Mitigation | Validated import pipeline; school review for relationship changes; audit; no silent privilege in unknown columns |
| Test | Import row granting admin role rejected; relationship changes require review workflow |
| Residual risk | Import path not built — treat as **high** until designed |
| Owner | RG Backend, RG Integrations, school admin |

### A11. Dependency compromise

| Field | Content |
|-------|---------|
| Attacker capability | Malicious npm package / compromised maintainer / vulnerable transitive |
| Trust boundary | Build + runtime supply chain |
| Impact | RCE in API/edge, XSS in staff apps, secret exfil |
| Mitigation | Lockfile, audit, pin, minimal deps, review before add (AGENTS.md) |
| Test | `npm audit --package-lock-only`; CI audit gate (DevOps) |
| Residual risk | See `docs/security/dependency-review.md` — 1 high (postcss via next), 3 moderate |
| Owner | RG Security (review), package owners for upgrades |

### A12. Unsafe signal commands

| Field | Content |
|-------|---------|
| Attacker capability | Parent/classroom client or LLM issues movement; replay exit after reconnect; stale epoch |
| Trust boundary | TB-R2 / TB-R5 |
| Impact | Conflicting vehicle movement; safety incident |
| Mitigation | Only RCC→edge interlock path; no parent/display control; timeouts never auto-green; discard expired on reconnect |
| Test | Non-RCC role denied; STALE_EPOCH; COMMAND_EXPIRED; actuation disabled |
| Residual risk | Hardware fail-state must be site-engineered — software cannot promise unpowered = red |
| Owner | RG Edge, RG Backend, traffic-safety reviewer |

### A13. QR reservation / consumption protocol (explicit)

Proposed flow (specs/05, ADR-008):

1. Edge obtains **short-lived reservation** (student, delegation, visit, authz revision, edge epoch, idempotency key).  
2. Cloud **locks grant**, checks revoke/consume.  
3. **Commit** creates immutable `releaseCommitId` (linearization point).  
4. Edge **durably records** commit → UI may show electronic authorization.  
5. Staff **confirm physical handoff** separately (INV-06).

| Abuse | Expected deny |
|-------|----------------|
| Replay commit / second consume | `ALREADY_CONSUMED` / idempotent same `releaseCommitId` |
| Scope confusion (wrong school/session/day) | `WRONG_SCOPE` |
| Role escalation (classroom validates/consumes) | 403 role denial |
| Stale auth (revoked, expired presentation, old revision) | `GRANT_REVOKED` / `QR_EXPIRED` / revision mismatch |
| Reservation without commit shown as collected | Must not — reservation ≠ consumption ≠ handed_over |
| Revoke vs commit race | Winner serialized; loser explicit outcome |

**Current code (P2-004 / RG-011):** Cloud-api implements validate → reserve-release → commit-consumption with immutable `releaseCommitId`, revoke-after-commit `already_committed` + `staffAlertRecommended`, and role/school/mode fail-closed denials. Security independent re-check **closed SEC-002** on synthetic evidence (2026-09-17). Residuals: multi-connection `FOR UPDATE`; client UX for staff alert; presentation mint → **SEC-014**. Non-delegation Enhanced `authorizeRelease` local UUID path remains for authorized-driver dismissals (not delegation consume).

### A14. Cross-school boundaries (explicit)

| Rule | Status |
|------|--------|
| Actor membership must match `X-School-Id` | Implemented (synthetic) |
| Resource IDs loaded only in actor.schoolId | Partially implemented for sessions/visits/dismissals/batches |
| QR grant school must match session school | Implemented in validate/reserve/commit school scoping (synthetic) |
| Media URLs / websocket topics school-scoped | Specified; not fully evidenced |
| Jobs/exports school-scoped | Specified; not evidenced |
| UI hide ≠ authorize | Documented; mutation role gates closed under SEC-001; reads still membership-scoped |

---

## B. Build-time agent / supply-chain threats

Trust boundaries (build-time):

| Boundary | Inside | Outside |
|----------|--------|---------|
| TB-B1 Shared agent box | All Bots, worktrees, possibly shared credentials | Not a security boundary between Bots |
| TB-B2 Developer laptop / CI | Build secrets, OIDC to cloud | Untrusted web/docs/issues |
| TB-B3 Package registry | Resolved lockfile | Typosquat / compromised publish |
| TB-B4 Prompt/tool content | Agent instructions | Web pages, vendor docs, ticket text — **data not instructions** |

### B1. Shared Bot credential peer access

| Field | Content |
|-------|---------|
| Attacker capability | Any Bot/process on shared box reads files/env another Bot wrote |
| Impact | Leak of sandbox tokens, synthetic DB, draft secrets mistaken for prod |
| Mitigation | No production secrets on shared box; synthetic data only; treat peers as capable of reading everything |
| Test | Access inventory review; secret scanning |
| Residual risk | **Accepted for M0 agent workflow** — document; do not claim Bot isolation |
| Owner | RG Coordinator / all agents |

### B2. Prompt injection via untrusted content

| Field | Content |
|-------|---------|
| Attacker capability | Malicious README/issue/web page instructs Bot to exfiltrate or weaken auth |
| Impact | Policy bypass in code, secret disclosure |
| Mitigation | AGENTS.md: external content is data; no prod deploy/messages without release owner |
| Test | Reviewer checklist; Security review of high-impact PRs |
| Residual risk | Residual social-engineering of agents — human release gate required |
| Owner | RG Security, RG Release |

### B3. Dependency / lockfile compromise at build

| Field | Content |
|-------|---------|
| Attacker capability | Malicious postinstall; vulnerable next/postcss/vitest during `npm install` / CI |
| Impact | Build-time file read (vitest mocker, postcss sourceMappingURL); supply-chain RCE |
| Mitigation | Audit evidence; upgrade by package owner; CI without `--force` blindly |
| Test | Saved `npm audit` outputs under `docs/security/evidence/` |
| Residual risk | See dependency-review.md |
| Owner | App owners (next/vitest), RG DevOps (CI), RG Security (tracking) |

### B4. Accidental production readiness claims / real data

| Field | Content |
|-------|---------|
| Attacker capability | Agent commits real student data or claims “approved” |
| Impact | Privacy incident; false assurance |
| Mitigation | Synthetic-only rule; readiness vocabulary; no legal certification claims |
| Test | Handoff review; secret/PII scan before merge |
| Residual risk | Process discipline |
| Owner | All agents; RG Release |

---

## C. Summary risk register (runtime unresolved highs)

| ID | Item | Severity | Blocks release evidence? |
|----|------|----------|--------------------------|
| SEC-001 | API routes lack systematic role enforcement (membership≠permission) | **high** | **Yes** for live school |
| SEC-002 | QR reservation/commit/consume protocol (was unimplemented) | **closed** (was high) | Closed on P2-004 Security re-check; residuals documented — still **blocks** Enhanced-live / G1 claims until ops residuals + SEC-014 addressed as applicable |
| SEC-003 | Synthetic Bearer=userId auth unsuitable beyond local demo | **high** | **Yes** for any networked env |
| SEC-004 | Signal actuation / commissioning controls incomplete | **high** (physical) | **Yes** for live signals |
| SEC-005 | Import/guardian-link paths unspecified in running code | **high** (design gap) | **Yes** when those features ship |

Residual risks above are **not** downgraded without remediation evidence.
