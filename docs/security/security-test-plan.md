# Security test plan (RG-003 / W1-020)

**Scope:** Direct API / domain / protocol abuse — **not** UI screenshots.  
**Readiness:** Plan = **specified**; selected fixtures = **simulated** (executed). Not a penetration test report. Not human operational approval.

## Review types (do not conflate)

| Type | Who | What it proves | What it does **not** prove |
|------|-----|----------------|----------------------------|
| Code / design review | RG Security (≠ author of change) | Spec alignment, missing gates, threat coverage | Live exploitability in deployed env |
| Automated negative tests / attack fixtures | RG Security + owners | Fail-closed behavior for encoded cases | Full attacker creativity; hardware safety |
| Dependency audit | RG Security / DevOps | Known advisory inventory at lockfile revision | Zero-days; malicious maintainer tomorrow |
| Penetration test | Qualified independent reviewer | Focused runtime abuse before live school | Continuous assurance |
| Human approval | Accountable engineering + controls reviewers | Authorization to run in a **named** environment | Automatic from green CI |

## Abuse classes (required)

| ID | Abuse class | Primary assertions | Fixture / API target | Status W1-020 |
|----|-------------|--------------------|----------------------|---------------|
| AB-01 | QR/auth **replay** | Second consume denied; idempotent replay returns same commit; validation≠consume | `tests/security/attack-fixtures.test.ts`; `POST /v1/qr-presentations/validate` + reserve/commit | Model **executed**; API **executed** (P2-004 Security re-check 2026-09-17) |
| AB-02 | **Scope confusion** (cross-school) | Wrong school/session/day → WRONG_SCOPE / CROSS_SCHOOL_DENIED | Protocol fixture + cloud-api P2-004 cross-school | Model + API **executed** |
| AB-03 | **Role escalation** | Classroom/guardian/device cannot handoff, verify, or consume | Protocol fixture + cloud-api ROLE_DENIED on reserve/commit | Model + API **executed** (SEC-001 closed; P2-004 gates) |
| AB-04 | **Stale authorization** | Revoked/expired/old revision/stale version/stale epoch denied | Domain + protocol + cloud-api P2-004 | Model + API **executed** |
| AB-05 | Duplicate consumption race | Parallel commits → one winner | Domain INV-02; cloud CAS+tx re-read; sequential P2-004 suite | Partial — multi-connection `FOR UPDATE` residual |
| AB-06 | Wrong school QR token | Grant.school ≠ session.school | Protocol fixture | Executed (model) |
| AB-07 | QR token leakage | Responses/logs must not echo reusable secret; analytics scrub | Code review checklist | Review note only — not automated here |

## Direct API abuse cases (when endpoints exist)

1. `POST /v1/qr-presentations/validate` — expired, revoked, wrong scope, already consumed, authority unavailable, rate limit.  
2. `POST /v1/dismissals/{id}/handoff` — Enhanced without verification; stale version; wrong visit; missing idempotency.  
3. `POST /v1/dismissals/{id}/confirm-physical-handoff` — mismatched `releaseCommitId`; confirm without prior authorize.  
4. Cross-school: valid Bearer for Oak + `X-School-Id: Pine` → deny.  
5. Role: actor with only `classroom_staff` calling handoff/verify → deny (**currently gap**).  
6. Device adapter calling handoff → deny.  
7. Signal: dispatch with stale epoch / expired command → deny; parent token → deny.  
8. Jobs/exports/websocket — same scope rules (not yet evidenced).

## Distinguishing electronic auth vs physical handoff

Tests must assert: `release_authorized` ≠ `handed_over`; reservation ≠ consumption; successful HTTP ≠ physical signal state.

## Execution commands (Security fixtures)

```bash
cd /workspace/rideguard-wt-security
# After npm install (tsx + domain deps):
node --import tsx --test tests/security/*.test.ts
npm test -w @rideguard/domain   # existing INV-02 / signal stale epoch
```

Record outcomes in the task handoff. **A test not executed is not passed.**

---

## Parent / delegate negative tests (P2-007)

**Scope addendum:** Relationship isolation, invitation abuse, claim/presentation opacity — **specified** + **simulated** fixtures. Full Parent stack / live SMS **not-run**. SEC-002 consume protocol **closed** on P2-004 Security re-check (synthetic); **SEC-014** mint/claim and client staff-alert UX remain open — do not mark Enhanced-live / G1 from Parent fixtures alone.

| ID | Abuse class | Primary assertions | Target | Status P2-007 |
|----|-------------|--------------------|--------|---------------|
| AB-PD-01 | Cross-family read | Unlinked student → 403 `RELATIONSHIP_REQUIRED` (canonical; `RELATIONSHIP_DENIED` deprecated alias removed from cloud-api in P2-084b; re-checked P2-084s on d4f4b38) | `tests/security/parent-delegate-authz.mjs` | **executed** (model) |
| AB-PD-02 | Sibling over-scope | Linked Alice ≠ access Bob | same | **executed** (model) |
| AB-PD-03 | Wrong-school relationship | Link school ≠ request school → deny | same | **executed** (model) |
| AB-PD-04 | Delegation without link | createDelegation unlinked → deny | same | **executed** (model) |
| AB-PD-05 | Claim token opacity | Token must not embed student display name / DOB / grant payload | same | **executed** (model) |
| AB-PD-06 | Presentation rotate / replay | Old presentation hash invalid after renew | same | **executed** (model) |
| AB-PD-07 | Revoked grant present | `GRANT_REVOKED` — no presentation | same | **executed** (model) |
| AB-PD-08 | Self-link without review | `LINK_REVIEW_REQUIRED` | same | **executed** (model) |
| AB-PD-09 | Token replay at consume | Second consume denied | Existing AB-01 + P2-004 API suite | Model + API **executed** (SEC-002 closed); presentation mint still **SEC-014** |
| AB-PD-10 | Forwarded QR ≠ identity | Staff validate must not imply driver identity | Design review / Teacher Enhanced | **not-run** (needs P2-004/013) |
| AB-PD-11 | Referer / SW / analytics | No token in Referer; no SW cache; no analytics scripts | delegate-web checklist | **partial** — code+unit+live-smoke vs P2-011 live mint (CSP soft residual; browser header assert not-run); SEC-014 still open on rate-limit |
| AB-PD-12 | CSRF on delegation mutate | Cookie session without CSRF → deny | parent-web | **not-run** (SEC-016) |

### Execution commands (P2-007 fixtures)

```bash
cd /workspace/rideguard-wt-security-p2007
node --test tests/security/parent-delegate-authz.mjs
# Existing protocol fixtures (requires tsx + workspace deps when installed):
# node --import tsx --test tests/security/attack-fixtures.test.ts
```

Record outcomes in `evidence/handoffs/TASK-P2-007.md`. **A test not executed is not passed.**
