# RideGuard Parent Enhanced catalog (T17–T30)

Owner: RG QA (independent). Synthetic Oakridge/Pinecrest data only.  
Stage: **simulated** (not bench/field/production). **G1 not complete. M2 Enhanced not claimed complete.**

Status values: `passed` | `failed` | `blocked` | `not-run`  
Evidence: `evidence/test-runs/2026-09-17-p2-008-qa-parent-acceptance/`
Re-verify (P2-015 seed/TTL, 2026-09-25 CDT): `evidence/test-runs/2026-09-25-p2-008-reverify-p2015/`
P2-028 regression + T24–T29/AB-PD-11/12 (2026-10-02 CDT): `evidence/test-runs/2026-10-02-p2-028/`

Surfaces exercised (API Fastify inject harness): Parent Today / relationships, claim approve→mint/renew (P2-010/012/013), QR validate → reserve → commit (P2-004), Teacher Enhanced verifier semantics (API payload + documented UI). Browser automation exercised in P2-021/P2-028 (simulated). Browser Jordan (`zz-jordan-shared-outcome`) is Parent → Teacher validate/consume/physical → Parent+RCC on the seeded opaque token. It is not the Parent → Delegate (no-app QR) → Teacher → RCC journey, which P2-028b recorded **not-run**. That delegate journey is `tests/e2e/specs/p2-035-delegate-journey.spec.ts` (P2-035), not a rewrite of the Jordan pass.

| ID | Title | Setup | Action | Expected | Prohibited side effects | Requirement IDs | Owner | Status |
|----|-------|-------|--------|----------|-------------------------|-----------------|-------|--------|
| T17 | Wrong-school QR | Oak active grant + opaque; Pine school header | POST `/v1/qr-presentations/validate` | `valid:false` `WRONG_SCOPE`; grant stays active | No consume; no cross-school leakage | INV-03, INV-04; AB-PD-03 | RG QA | passed |
| T18 | Wrong date/window | Seed Jordan grant window moved to **future** (before `window_start`; grant stays active). Past `window_end` → `expired` via P2-020a lazy-expire (separate). | approve-access → mint | `outcome: wrong-window`; `presentation: null` | No mint on out-of-window | INV-04; PRD-007 | RG QA | passed |
| T19 | Expired rotating presentation | Presentation `expires_at` in past | validate | `QR_EXPIRED`; not consumed | No releaseCommit | INV-04; AB-PD-06 | RG QA | passed |
| T20 | Screenshot reuse | Mint then renew presentation | validate old opaque | old `valid:false`; new `valid:true` not consumed | Screenshot must not remain live after rotate | INV-04; AB-PD-06 | RG QA | passed |
| T21 | Concurrent QR use | Reserve→commit once; second reserve | second reserve | `ALREADY_CONSUMED` | At most one consume (INV-02) | INV-02 | RG QA | passed |
| T22 | Revoke-before-commit | Reserve then parent revoke then commit | commit | `GRANT_REVOKED` | No silent success | INV-11 | RG QA | passed |
| T23 | Commit-before-revoke | Commit then revoke | revoke | `already_committed` + `staffAlertRecommended` | No silent cancel of durable commit | INV-11, INV-12 | RG QA | passed |
| T24 | Timeout after commit | Edge/signal timeout after durable releaseCommit | — | Staff must not treat timeout as cancel of commit | — | INV-10, INV-12 | RG QA | passed |
| T25 | Edge restart during reservation | Edge epoch/restart mid-reservation | — | Stale epoch denied; no dual consume | — | INV-09 | RG QA | passed |
| T26 | WAN failure | Cloud unreachable from edge/client | — | Fail closed; no forged success | — | INV-12 | RG QA | passed |
| T27 | LAN failure | Local edge LAN partition | — | Fail closed | — | INV-10 | RG QA | passed |
| T28 | Cloud authorization unavailable | Auth service down | — | Deny Enhanced release | — | INV-04, INV-12 | RG QA | passed |
| T29 | Staff token expiry | Real JWT/session TTL | — | Expired staff cannot validate/reserve/commit | Expired signed-synthetic JWT (SEC-003 local) | SEC-003 | RG QA | passed |
| T30 | Clock drift | Presentation expiry vs wall clock | expired `expires_at` validate | `QR_EXPIRED` (partial clock oracle) | Full NTP drift matrix not-run | INV-04 | RG QA | passed |

## AB-PD-01..12 fold-in (from P2-007)

| ID | Abuse class | Harness / fixture | Status P2-008 |
|----|-------------|-------------------|---------------|
| AB-PD-01 | Cross-family read | `priority-negatives.test.ts` + security model | **passed** (API + model) |
| AB-PD-02 | Sibling over-scope | Avery relationships exclude Alice | **passed** (API list isolation) |
| AB-PD-03 | Wrong-school relationship | T17 / priority wrong-school | **passed** |
| AB-PD-04 | Delegation without link | security `parent-delegate-authz.mjs` | **passed** (model); API create-unlinked **not-run** this task |
| AB-PD-05 | Claim token opacity | security model + seed claim shape | **passed** (model re-run); API opacity asserted in Backend P2-010 suite (supporting) |
| AB-PD-06 | Presentation rotate / replay | T19/T20 + priority | **passed** (API) |
| AB-PD-07 | Revoked grant present | priority-negatives | **passed** (API) |
| AB-PD-08 | Self-link without review | security model | **passed** (model) |
| AB-PD-09 | Token replay at consume | T21 + P2-004 supporting | **passed** (API consume-once) |
| AB-PD-10 | Forwarded QR ≠ identity | validate payload has no driver identity fields; Teacher chips separate | **passed** (API oracle); browser UI **not-run** |
| AB-PD-11 | Referer / SW / analytics | delegate-web checklist + Playwright headers | **passed** (code + browser; Turbopack-dev Cache-Control soft residual vs next.config no-store) |
| AB-PD-12 | CSRF on delegation mutate | parent-web cookie-less Bearer + Idempotency-Key | **passed** (API deny without Authorization; SEC-016 local-demo pattern) |

## Priority negatives (explicit)

| Case | Suite | Status |
|------|-------|--------|
| Cross-family | `priority-negatives.test.ts` | passed |
| Revoked grant | same | passed |
| Forwarded QR ≠ identity | same | passed |
| Screenshot-after-expiry / presentation rotate | T19/T20 + priority | passed |
| Wrong-school | T17 + priority | passed |
| Approve-before-mint gate | priority happy path | passed |

## Runnable commands

```bash
cd /workspace/rideguard-wt-qa-p2008
npm run build -w @rideguard/domain && npm run build -w @rideguard/device-adapters
npm run build -w @rideguard/edge && npm run build -w @rideguard/cloud-api
node --import tsx --test tests/acceptance/parent-enhanced/*.test.ts
node --test tests/security/parent-delegate-authz.mjs
```

**Explicit:** G1 not complete. M2 Enhanced not claimed complete. Stage = simulated at best.
