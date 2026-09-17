# Engineering handoff

Task ID and requirement IDs: **TASK-P2-010 Security re-check** — independent confirmation whether integrated P2-010 closes **SEC-014** (delegate opaque claim / presentation QR abuse controls)
Author and reviewer: RG Security (independent of implementer RG Backend)
Repository branch and commit: `task/P2-010-security-sec014-recheck` — docs/evidence on this Security branch; audited integrated tip `2ea2f5f` / merge `b156ef1` / impl `780e89c`
Specification and contract revisions read: `docs/security/findings.md` SEC-014; `docs/security/findings/SEC-014.md`; `docs/security/{parent-delegate-threat-slice,security-test-plan}.md` PD-T4..T6 / AB-PD-05..07 / AB-PD-11; Backend `evidence/handoffs/TASK-P2-010.md`; author artifacts `evidence/test-runs/2026-09-17-p2-010-sec014-mint/`; `services/cloud-api/src/services/claimPresentationService.ts`; claim + validate routes in `register.ts`

## Objective
Re-verify public claim resolve, approve-access, mint/renew (prior opaque invalidated), hash-only storage, and validate≠consume against **real** cloud-api routes. Decide **CLOSE vs KEEP OPEN** without downgrading severity or claiming G1/Enhanced-live/production. Document client leakage + rate-limit residuals honestly.

## Commits reviewed
| Commit | Role |
|--------|------|
| `780e89c7493dd414006bc4efeebc5c8d98d2cd87` | Backend impl — claimPresentationService, public claim routes, migration, P2-010 tests |
| `b156ef1814940cc8a1ea5c335506b1ea63955e73` | Coordinator integrate of P2-010 onto mainline |
| `2ea2f5f016db193efdcdd702420203dbd15d08bc` | Mark P2-010 integrated; assign P2-011 Parent mint flip (branch tip at start of this re-check) |

## Files inspected
- `services/cloud-api/src/services/claimPresentationService.ts` — resolve / approveAccess / mintOrRenew; sha256 claim+presentation; invalidatePriorPresentations
- `services/cloud-api/src/routes/register.ts` — public `/v1/claims/:claimToken*`; staff `POST /v1/qr-presentations/validate` unchanged
- `services/cloud-api/src/services/authorizationProtocolService.ts` — validate read-only (`consumed: false` path)
- `database/{schema.sql,migrations/0005_p2_010_delegation_claim.sql}` — `token_hash` / `nonce_hash` only
- `services/cloud-api/test/claim-presentation-p2-010.test.ts` — 7 Fastify-inject cases
- `apps/delegate-web/src/api/{client,cloudBridge,mockClaimClient}.ts` — client still SYNTHETIC mint (P2-011 parallel)
- `apps/delegate-web/{next.config.mjs,src/lib/noServiceWorker.ts}` — Referrer-Policy / no-store / SW forbid (partial client controls; not wired to live mint)
- `tests/security/parent-delegate-authz.mjs` — AB-PD-05..07 model
- `docs/security/{findings.md,findings/SEC-014.md,parent-delegate-threat-slice.md,security-test-plan.md}`
- Backend handoff + author test-run

## Verification 1 — Required backend behaviors (cloud-api)

| # | Behavior | Evidence | Result |
|---|----------|----------|--------|
| 1 | Public claim resolve (opaque token possession; no staff Bearer) | `GET /v1/claims/:claimToken` → eligible snapshot; `presentation: null`; no Bearer; fingerprint ≠ raw token; fixture claim has no student UUID/DOB/full name | **PASS** |
| 2 | approve-access flow | `POST …/approve-access` → `accessApproved: true`; minimized `childLabel` (`Jordan …` without full surname); presentation still null | **PASS** |
| 3 | mint/renew; renew invalidates prior opaque | `POST …/presentations` → `mockMint: false`; renew → new opaque + higher `keyVersion`; staff validate old → `valid: false`; new → `valid: true` | **PASS** |
| 4 | Hash-only storage | Schema `delegation_claim.token_hash` / `qr_presentation.nonce_hash`; seed stores `sha256(synth-claim-jordan)` only; API test asserts raw opaque not in `nonce_hash` column; independent seed probe `plaintextHit:false, hashHit:true` | **PASS** |
| 5 | validate still ≠ consume (SEC-002 independently closed) | 2× `POST /v1/qr-presentations/validate` after mint: both `valid:true`, `consumed:false`, message “not consumed”; grant `state=active`, `consumption_release_commit_id=null`; validate still 401 without Bearer | **PASS** (SEC-002 remains closed; not reopened) |

## Verification 2 — AB-PD-05..07 / leakage checklist map

| Fixture / control | Model | Live API (this tip) | Client / checklist |
|-------------------|-------|---------------------|--------------------|
| **AB-PD-05** opacity | PASS (model) | Live resolve forbids student UUID/DOB/full name in claim; childLabel gated | Partial (headers exist); live mint **not** used by client |
| **AB-PD-06** rotate / replay | PASS (model) | Live renew invalidates prior opaque (API suite) | Client renew still **mock** (`CloudHybridClient.renewPresentation` → mock) |
| **AB-PD-07** revoked cannot present | PASS (model) | Live mint on revoked → `outcome: revoked`, `presentation: null` | N/A until client flip |
| **AB-PD-11** referer / SW / analytics | — | N/A (API) | Headers + no SW helper present on delegate-web; **not-run** end-to-end against **live** cloud claim/mint (client still mock). Checklist incomplete for SEC-014 close |
| Rate-limit / brute-force (PD-T4) | — | **Absent** on public claim routes | Residual |
| Possession-before-mint (PD-T4) | — | `approve-access` **optional** for mint (childLabel only) | Residual / gap |

## Verification 3 — independent test re-run

```bash
cd /workspace/rideguard-wt-security-sec014
npm install
npm run build -w @rideguard/domain
npm run build -w @rideguard/device-adapters
npm test
npm run typecheck -w @rideguard/cloud-api
node --import tsx --test services/cloud-api/test/claim-presentation-p2-010.test.ts
node --test tests/security/parent-delegate-authz.mjs
```

| Step | Result |
|------|--------|
| domain build | **PASS** |
| device-adapters build | **PASS** |
| npm test domain | **24 pass / 0 fail** |
| npm test device-adapters | **19 pass / 0 fail** |
| npm test cloud-api | **73 pass / 0 fail** (7 P2-010) |
| cloud-api typecheck | **PASS** |
| Focused P2-010 API | **7 pass / 0 fail** |
| AB-PD fixtures (parent-delegate-authz) | **8 pass / 0 fail** (AB-PD-05..07 included) |
| Hash-only seed probe | **PASS** (`plaintextHit:false`) |
| validate≠consume probe | **PASS** (`validateStillNotConsume:true`) |

Artifacts: `evidence/test-runs/2026-09-17-p2-010-security-recheck/*`, `docs/security/evidence/p2-010-sec014-recheck/`

## Decision: **KEEP OPEN** SEC-014

**Rationale:** Integrated P2-010 **does** remediate the Backend claim/presentation mint surface on synthetic fixture (public resolve, approve-access, short-TTL mint/renew with prior opaque invalidated, hash-only persistence, validate≠consume preserved). That is **necessary but not sufficient** to close SEC-014. The finding’s remediation bar also requires leakage checklist / UI controls for delegate-web (PD-T4..T6, AB-PD-11) and rate-limit/possession posture. On tip `2ea2f5f`, Parent still mints via SYNTHETIC mock (P2-011 assigned in parallel, not integrated here); public claim routes have **no** rate-limit; approve-access is **not** required before mint. Severity was **not** downgraded.

**Not claimed:** G1, live-school, production, Enhanced-live, live SMS, SEC-014 closed.

## Exact blockers (severity stays **high**)

1. **Client leakage residual (RG Parent / P2-011):** `delegate-web` `CloudHybridClient` still resolves/mints/renews via `MockClaimClient` (`apiGaps` still say “no Backend public claim API”). Live `/v1/claims/*` mint not consumed by UI. AB-PD-11 (referer / SW / analytics / no secrets in analytics or SW cache) **not evidenced** against live cloud mint. Forwarding/screenshot UX remains mock-bound.
2. **Rate-limit residual (RG Backend):** No rate-limit / lockout / brute-force control on public `GET/POST /v1/claims/:claimToken*`. PD-T4 required enforcement includes “one-time bind or rate-limit”.
3. **Possession-before-mint optional (RG Backend):** Mint does not require `access_approved_at`; approve-access only gates `childLabel`. Spec/PD-T4 calls for possession/identity step **before** mint — gap remains.
4. **Claim token in URL path:** Credential in path segment increases referer/history exposure risk if client headers regress; prefer fragment/POST exchange remains design residual (partially mitigated by existing `Referrer-Policy: no-referrer` on `/d/*` when client is used).

## Residuals called out honestly (do not pretend closed)

| Residual | Owner | Notes |
|----------|-------|-------|
| Client still SYNTHETIC claim/mint/renew | **RG Parent (P2-011)** | Flip off mock; wire live claim routes; keep no analytics / no SW cache / referer policy on token pages |
| Rate-limit on public claim resolve | **RG Backend** | Required before networked pilot evidence language for claim URLs |
| Optional approve-access before mint | **RG Backend** | Tighten if possession-before-mint becomes mandatory |
| AB-PD-11 end-to-end | **RG Parent + RG Security** | Re-run leakage checklist after P2-011 |
| Synthetic Bearer = user id (staff validate) | **SEC-003** | Unchanged |
| Consume protocol | **SEC-002** | Remains **closed** independently; validate≠consume re-confirmed |

## Remaining open highs after this decision
**SEC-003, SEC-004, SEC-005, SEC-012, SEC-013, SEC-014** (6). Severity counts unchanged: critical 0 · **high 6** · medium 3 · low 2 · info 1.

## Next owner
- **RG Parent (P2-011):** Flip `delegate-web` off SYNTHETIC mint onto live `/v1/claims/*`; prove no analytics/SW/referer leakage of claim/presentation secrets.
- **RG Backend:** Add rate-limit / brute-force posture on public claim routes; optionally require approve-access before mint.
- **RG Security:** Re-check SEC-014 after P2-011 + rate-limit evidence; do **not** close from Backend handoff or this partial re-check alone.
- **RG Coordinator:** Keep SEC-014 **open**; do **not** mark G1 / Enhanced-live / delegate-web release evidence from P2-010 alone.

## Readiness stage
**simulated** — Backend claim/mint/renew green on synthetic fixture; SEC-014 **remains open** (client + rate-limit + possession residuals). **Not** live-school / G1 / Enhanced-live.
