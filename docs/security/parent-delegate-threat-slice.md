# Parent / delegate threat slice (TASK-P2-007)

**Author:** RG Security  
**Input revision:** `03d18ba279d577f39ac4fc36b451535119bad7aa` (branch `task/P2-007-parent-delegate-threat` from main)  
**Specs / design read:** `05_Authorization_QR_and_Offline.md`, `09_ParentView_and_Delegate_Web.md`, `12_Security_Privacy_and_Review.md`, `18_API_Permissions_and_Configuration.md`; `docs/design/screens/delegate-qr.md`; `docs/security/threat-model.md`; OpenAPI `/delegations*` stubs; apps `parent-web` / `delegate-web` / `parent-mobile` README scaffolds only  
**Requirement IDs:** INV-02, INV-03, INV-04, INV-11; PRD-003, PRD-007; related SEC-002 / SEC-003 / SEC-005  
**Classification:** **specified** + **simulated** unit fixtures (relationship isolation / token opacity). **Not** G1 / Enhanced live / production-approved. No FERPA/COPPA certification claimed.

This slice deepens TB-R4 (guardian/delegate channel) and guardian relationship authz. SEC-002 (QR reservation→cloud commit→consume / RG-011) was **closed** 2026-09-17 on P2-004 Security re-check (synthetic). This slice still does **not** close **SEC-014** (presentation mint/claim leakage).

---

## Scope and non-goals

| In scope | Out of scope (owned elsewhere) |
|----------|--------------------------------|
| Guardian↔student relationship isolation (cross-family, cross-school, sibling over-scope) | Staff Bearer=`user-id` (SEC-003) remediation |
| Invitation / account-linking abuse → unauthorized guardianship | Full QR consume protocol implementation (SEC-002 / P2-004) |
| Opaque claim tokens + rotating presentation QR abuse (forward, replay, leakage) | Live SMS provider / real student data |
| Privacy: photos, student IDs in URLs, logging redaction, retention notes | Legal certification claims |
| Parent/delegate session & token storage (web vs mobile stubs); CSRF / fixation where applicable | Staff role-gate rework (SEC-001 closed) |
| Brief build-time agent threats when parent data appears in agent envs | Penetration test / human operational approval |

**Code reality on this tip:** OpenAPI defines `POST /v1/delegations` and revoke; cloud-api does **not** implement guardian relationship or delegation mint/claim APIs. Parent/delegate apps are scaffolds. Security fixtures below encode fail-closed rules for future Backend / Parent owners.

---

## Trust boundaries (parent/delegate)

| ID | Inside | Outside / adversary |
|----|--------|---------------------|
| TB-PD1 Relationship store | Cloud-authoritative guardian–student links, school-reviewed invitations | Self-asserted phone/email, surname matching, social engineering of admin |
| TB-PD2 Parent session | Authenticated parent-web / parent-mobile token store | XSS, stolen device, session fixation, CSRF on cookie sessions |
| TB-PD3 Claim link | Opaque expiring SMS/deep-link claim token | Forwarded SMS, shared device history, referer/analytics leakage |
| TB-PD4 Presentation QR | Short-lived rotating presentation token (server-minted) | Screenshot, screen share, SW cache, second device replay |
| TB-PD5 Staff validation channel | Enhanced verifier / pickup staff scan → cloud validate | Mis-taking validation as consumption or as driver identity (validate≠consume enforced; SEC-014 mint residual) |

---

## Threat catalog

### PD-T1 — Cross-family relationship isolation failure

| Field | Content |
|-------|---------|
| Attacker | Guardian G of student A guesses/enumerates student B UUID or uses sibling listing over-scope |
| Impact | Plans, status, photos, or delegation create for unauthorized child (**unauthorized guardianship path**) |
| Spec control | Guardian sees **linked students only**; sibling linking is authoritative per child — one child's access never implies another's (specs/09); INV-03 |
| Required enforcement | Every parent read/mutation: `actor.guardianId` ∩ `relationship(studentId, schoolId)` active; deny with non-enumerating response |
| Abuse cases | Cross-family GET child; create delegation for unlinked student; carpool approve for other household's child; multi-school guardian swaps `X-School-Id` without link |
| Residual | Compromised school admin can still approve bad links — audit + dual-control TBD (also SEC-005) |
| Finding | **SEC-012** (open) |
| Owner | Backend P2-002; Parent P2-001/005; Security fixtures |

### PD-T2 — Sibling / household over-scope

| Field | Content |
|-------|---------|
| Attacker | Guardian linked to Alice only; Bob is sibling in same household record but **no** relationship row for this guardian |
| Impact | Staging status / pickup plan / photo of Bob leaked; wrongful delegation for Bob |
| Spec control | Each student evaluated independently including siblings (AGENTS.md / PRD); specs/09 sibling linking |
| Required enforcement | Relationship rows are per `(guardian, student, school)`; list endpoints never expand “household” without explicit links |
| Finding | **SEC-012** |
| Owner | Backend; Parent |

### PD-T3 — Invitation / linking abuse (unauthorized guardianship)

| Field | Content |
|-------|---------|
| Attacker | Account with verified phone/email claims student via unreviewed self-link; forged invitation token; account recovery bypasses relationship approval |
| Impact | Wrong adult obtains parent capabilities (plans, delegation SMS) |
| Spec control | School-issued invitation or school-reviewed linking; verified channel ≠ guardianship (specs/05, 09); recovery must not bypass approval |
| Required enforcement | Invitation tokens single-use, school-scoped, short TTL; link state machine `pending_school_review` → `active`; deny surname/domain/phone alone |
| Relation | Deepens **SEC-005** (import/guardian-link gap); Parent-specific surface → **SEC-013** |
| Owner | Backend / Integrations; Parent onboarding |

### PD-T4 — Opaque claim token abuse (SMS / deep link)

| Field | Content |
|-------|---------|
| Attacker | Forwards claim URL; scrapes from SMS backup; brute-forces low-entropy token; opens link on shared kiosk leaving history |
| Impact | Unauthorized party reaches presentation mint step |
| Spec control | Opaque claim (no student name/DOB/authz in URL); expiry bounded by pickup window; possession/identity step before mint (specs/05) |
| Required enforcement | High-entropy token; one-time bind or rate-limit; do not put secrets in query strings that leak to `Referer`; prefer fragment or POST exchange after landing |
| Finding | **SEC-014** |
| Owner | Backend (mint/claim APIs); Parent (delegate-web) |

### PD-T5 — Presentation QR forwarding / replay / screenshot

| Field | Content |
|-------|---------|
| Attacker | Screenshots live QR; air-drops image; second phone shows same presentation; staff treats QR as identity |
| Impact | Wrong adult presents valid-looking QR; wrongful Enhanced release **if** consume protocol weak |
| Spec control | ~60s TTL + rolling renew; validation ≠ consumption; forwarded QR ≠ driver identity; screenshot-after-expiry must not remain scannable (specs/05, 09; delegate-qr.md) |
| Required enforcement | Server rotates presentation; old hash invalid; consume only via cloud commit (RG-011); staff UI must not imply identity from QR alone |
| **SEC-002** | **Closed** 2026-09-17 — reserve→commit→consume on cloud-api; residuals FOR UPDATE / staff-alert UX / SEC-014 |
| Finding | **SEC-014** (presentation leakage) + **SEC-002** (consume protocol) |
| Owner | Backend P2-004 / RG-011; Parent P2-005; Teacher Enhanced verifier |

### PD-T6 — Referer / analytics / service-worker leakage

| Field | Content |
|-------|---------|
| Attacker | Third-party script, browser extension, SW cache, or outbound link steals claim/presentation token |
| Impact | Token exfil without SMS forward |
| Spec control | No ads/analytics on token-bearing pages; no SW cache of active QR; prevent referer leakage; no student names in document title (specs/09; delegate-qr.md) |
| Required enforcement | CSP; `Referrer-Policy: no-referrer`; disallow SW registration on claim routes; strip tokens from logs/error text |
| Finding | **SEC-014**, **SEC-015** |
| Owner | Parent (delegate-web); Backend (response redaction) |

### PD-T7 — Privacy: photos, identifiers in URLs, logging, retention

| Field | Content |
|-------|---------|
| Attacker | Passive: log aggregator, support export, shared screenshot, browser history with student UUID |
| Impact | Student PII / photos outside authorized audience |
| Spec control | Minimize student info until approved access step; data inventory (specs/12); no certification claims |
| Required enforcement | Opaque IDs in public URLs only (not display names); media URLs capability-scoped + short TTL (ties SEC-010); redact tokens and full names from client/server logs; retention = school/contract TBD |
| Finding | **SEC-015** (parent/delegate surface); SEC-010 remains for media URL hardening |
| Owner | Parent; Backend; school privacy owner (policy, not eng certification) |

### PD-T8 — Token storage, session fixation, CSRF

| Field | Content |
|-------|---------|
| Attacker | XSS steals parent session; fixates session id pre-login; CSRF mutates delegation create/revoke on cookie auth |
| Impact | Unauthorized delegation SMS, revoke, plan change |
| Spec control | Secure session cookies or protected native tokens; CSRF where applicable (specs/12) |
| Required enforcement | **Web:** HttpOnly Secure SameSite cookies + CSRF for state-changing POSTs **or** Authorization bearer in memory (not `localStorage` for long-lived). **Mobile stubs:** OS secure storage / Keychain; no plaintext token in AsyncStorage docs as final design. Post-login session rotation (anti-fixation). |
| Finding | **SEC-016** |
| Owner | Parent P2-001; Backend auth session design |
| Separation | Staff synthetic Bearer=`user-id` is **SEC-003** — parent must **not** copy that pattern into networked parent-web |

### PD-T9 — Revoked / wrong-school / wrong-window grant presentation

| Field | Content |
|-------|---------|
| Attacker | Uses claim after guardian revoke; presents Oak grant at Pine session; outside pickup window |
| Impact | Release on stale/wrong-scope authz |
| Spec control | States: expired, revoked, consumed, wrong-window, unavailable, already-in-progress; wrong-school blocks (specs/05, 09) |
| Required enforcement | Revalidate grant+revision+school+window at validate **and** at consume commit (INV-11); delegate UI must not mint client-side secrets |
| Finding | Covered by **SEC-002** (consume) + fixtures AB-PD-*; do not close SEC-002 |
| Owner | Backend RG-011 |

### PD-T10 — Build-time agent environments (parent data)

| Field | Content |
|-------|---------|
| Attacker | Peer Bot on shared agent computer reads parent tokens, SMS fixtures, or synthetic-but-realistic PII from worktrees |
| Impact | Leak of secrets into prompts/logs; accidental commit of claim tokens |
| Spec control | AGENTS.md synthetic-only; Bots are shared-credential peers (SEC-011) |
| Required enforcement | Never commit real SMS provider keys or live claim tokens; redacted fixtures only; production secrets stay in protected CI/cloud |
| Finding | **SEC-011** (accepted build-time) + note in this slice |
| Owner | RG Coordinator / all agents |

---

## Separation from SEC-003 and SEC-002

| Topic | Status on this tip | Parent/delegate implication |
|-------|--------------------|-----------------------------|
| **SEC-003** Staff Bearer = `app_user.id` | **Open** high for networked deploy | Parent/delegate auth **must not** ship networked demo with Bearer=user-id. Distinct IdP / session design required for guardian accounts. |
| **SEC-002** Reservation→commit→consume | **Open** high — blocks Enhanced delegated pickup release evidence | Parent may mint/display QR (P2-005) only against simulated/specified consume until P2-004 evidence exists. Security will not mark SEC-002 closed from this task. |

---

## Abuse-case → fixture map

| ID | Case | Expected deny / behavior | Fixture |
|----|------|--------------------------|---------|
| AB-PD-01 | Guardian reads unlinked student | 403 `RELATIONSHIP_REQUIRED` / non-enumerating (canonical since P2-084a/P2-084b; `RELATIONSHIP_DENIED` was a deprecated alias, removed from cloud-api in P2-084b) | `tests/security/parent-delegate-authz.mjs` |
| AB-PD-02 | Sibling over-scope (linked Alice, not Bob) | Bob denied | same |
| AB-PD-03 | Cross-school relationship | `WRONG_SCHOOL` / `CROSS_SCHOOL_DENIED` | same |
| AB-PD-04 | Create delegation without active link | deny | same |
| AB-PD-05 | Claim token opacity (PII bits in token) | reject opaque check | same |
| AB-PD-06 | Presentation replay after rotate | old hash invalid | same |
| AB-PD-07 | Revoked grant cannot present | `GRANT_REVOKED` | same |
| AB-PD-08 | Self-link without school review | `LINK_REVIEW_REQUIRED` | same |

Cloud API / E2E parent stack cases remain **not-run** until P2-001/002/004/005 land.

---

## Residual risks (honest)

1. **SEC-002 closed** (synthetic) — consume races fail-closed at cloud commit; **SEC-014** mint/claim + client staff-alert UX still open before Enhanced-live.  
2. SMS channel compromise / SIM swap — residual for school policy + rate limits.  
3. Human verifier social pressure treating forwarded QR as identity.  
4. School admin single-approver linking — dual control TBD.  
5. No legal certification — retention/deletion remain school/contract decisions.

---

## Next owners

| Owner | Task | Needs from this slice |
|-------|------|------------------------|
| RG Backend | P2-002 / P2-004 (RG-011) | Relationship enforcement + consume protocol (SEC-002 closed); harden FOR UPDATE before multi-connection production claims |
| RG Parent | P2-001 / P2-005 | Onboarding, Today, create/revoke, delegate-web states per delegate-qr.md + PD-T4..T8 |
| RG QA | P2-008 | Negative E2E: cross-family, revoked grant, forwarded QR, screenshot-after-expiry |
| RG Security | Follow-up | Re-check when APIs exist; do not close SEC-002 without P2-004 evidence |
