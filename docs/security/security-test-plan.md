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
| AB-01 | QR/auth **replay** | Second consume denied; idempotent replay returns same commit; validation≠consume | `tests/security/attack-fixtures.test.ts`; future `POST /v1/qr-presentations/validate` + handoff commit | Fixtures **executed** (protocol model + domain) |
| AB-02 | **Scope confusion** (cross-school) | Wrong school/session/day → WRONG_SCOPE / CROSS_SCHOOL_DENIED | Protocol fixture + existing cloud-api cross-school tests | Fixtures **executed**; API cross-school exists (Backend) |
| AB-03 | **Role escalation** | Classroom/guardian/device cannot handoff, verify, or consume | Protocol fixture role matrix | Fixtures **executed** (model); **API role gates missing** (SEC-001) |
| AB-04 | **Stale authorization** | Revoked/expired/old revision/stale version/stale epoch denied | Domain + protocol fixtures | Fixtures **executed** |
| AB-05 | Duplicate consumption race | Parallel commits → one winner | Domain INV-02; RG-011 concurrency TBD | Partial |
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
