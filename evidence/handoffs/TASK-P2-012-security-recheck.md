# Engineering handoff

Task ID and requirement IDs: **TASK-P2-012 Security SEC-014 re-check** — independent confirmation whether integrated P2-012 (public claims rate-limit + possession-before-mint) closes **SEC-014** / PD-T4 hard blockers remaining after P2-011 follow-up
Author and reviewer: RG Security (independent of implementer RG Backend)
Repository branch and commit: `task/P2-012-security-sec014-recheck` — docs/evidence on this Security branch; audited integrated tip `ff7335b` / merge `1f5d785` / impl `68a5770`
Specification and contract revisions read: `docs/security/findings.md` SEC-014; `docs/security/findings/SEC-014.md`; `docs/security/{parent-delegate-threat-slice,security-test-plan}.md` PD-T4..T6 / AB-PD-05..07 / AB-PD-11; Backend `evidence/handoffs/TASK-P2-012.md`; prior Security `TASK-P2-010-security-recheck.md` (**KEEP OPEN** historical), `TASK-P2-011-security-sec014-followup.md` (**KEEP OPEN** historical; live mint + AB-PD-11 mostly cleared); `claimsRateLimit.ts`; `claimPresentationService.ts`; `register.ts` public claim routes

## Objective
Re-verify rate-limit (429 `RATE_LIMITED` + `Retry-After`) and possession-before-mint (403 `ACCESS_NOT_APPROVED` without prior approve) on integrated P2-012; spot-check P2-011 live mint + AB-PD-11 still true; decide **CLOSE vs KEEP OPEN** without downgrading severity or claiming G1. Close only if hard blockers cleared with evidence and claim-in-URL residual explicitly accepted (Coordinator allowed).

## Commits reviewed
| Commit | Role |
|--------|------|
| `68a57706c370a354046cdb4f2f320ec76fb26a31` | Backend impl — claimsRateLimit, possession gate, P2-012 tests |
| `1f5d785` | Coordinator integrate P2-012 onto mainline |
| `ff7335bb25b8f72b0b85eee2f013c78798d8091f` | Mark P2-012 integrated; await Security re-check (branch tip) |

## Files inspected
- `services/cloud-api/src/util/claimsRateLimit.ts` — per-claim hash + per-IP in-process limiter
- `services/cloud-api/src/util/errors.ts` — optional `headers` on `ApiError`
- `services/cloud-api/src/routes/register.ts` — `enforceClaimsRateLimit` on GET resolve / approve-access / presentations / renew; Retry-After via error handler
- `services/cloud-api/src/services/claimPresentationService.ts` — mint/renew require `access_approved_at` → 403 `ACCESS_NOT_APPROVED`
- `services/cloud-api/test/{claim-presentation-p2-010,claims-rate-limit-p2-012}.test.ts`
- `apps/delegate-web/src/api/{client,cloudClaimClient}.ts` — live factory still default; resolve still mints before approve (fail-closed under gate)
- `apps/delegate-web/{next.config.mjs,src/lib/noServiceWorker.ts,src/app/**}` — AB-PD-11 headers/SW/title
- `tests/security/parent-delegate-authz.mjs`
- Backend handoff + author test-run SUMMARY

## Verification 1 — Hard blockers (P2-012)

| # | Behavior | Evidence | Result |
|---|----------|----------|--------|
| 1 | Rate-limit on public claims → 429 `RATE_LIMITED` + `Retry-After` | Focused suite burst→429; independent probe `rateLimit.pass=true` (`retryAfter: "1"`); recovery after fake clock | **PASS** |
| 2 | Mint/renew require approve-access → 403 `ACCESS_NOT_APPROVED` without prior approve | Focused possession suite; probe `possessionDenied.pass=true`; approve→mint `mockMint:false` | **PASS** |
| 3 | Routes covered | GET `/v1/claims/:claimToken`, POST approve-access, presentations, presentations/renew all call `enforceClaimsRateLimit` | **PASS** (code) |
| 4 | Keys | `claim:{sha256(token)}` + `ip:{request.ip}`; plaintext claim not used as key beyond hashing | **PASS** (code) |

## Verification 2 — Prior P2-011 live mint + AB-PD-11 still true

| Check | Result |
|-------|--------|
| Default / forced cloud → `CloudClaimClient` | **PASS** (probe + `client.ts` review) |
| Referrer-Policy no-referrer / Cache-Control no-store on `/d/*` | **PASS** (code spot-check) |
| Fetch `cache: 'no-store'` | **PASS** |
| No SW registration | **PASS** |
| No analytics scripts | **PASS** (`rg`) |
| Generic document title | **PASS** |
| CSP header | **PARTIAL** soft residual (unchanged) |

Detail: `evidence/test-runs/2026-09-17-p2-012-security-recheck/ab-pd-11-spotcheck.md`

## Verification 3 — independent test re-run

```bash
cd /workspace/rideguard-wt-security-sec014-final
npm install
npm run build -w @rideguard/domain
npm run build -w @rideguard/device-adapters
npm run build -w @rideguard/ui
npm test
npm run typecheck -w @rideguard/cloud-api
npm run typecheck -w @rideguard/delegate-web
npm test -w @rideguard/delegate-web
node --import tsx --test \
  services/cloud-api/test/claim-presentation-p2-010.test.ts \
  services/cloud-api/test/claims-rate-limit-p2-012.test.ts
node --test tests/security/parent-delegate-authz.mjs
# independent probe → probe-sec014-behaviors.json overall PASS
```

| Step | Result |
|------|--------|
| domain build | **PASS** |
| device-adapters build | **PASS** |
| ui build | **PASS** |
| npm test domain | **24 pass / 0 fail** |
| npm test device-adapters | **19 pass / 0 fail** |
| npm test cloud-api | **77 pass / 0 fail** |
| cloud-api typecheck | **PASS** |
| delegate-web typecheck | **PASS** |
| delegate-web unit | **22 pass / 0 fail** |
| Focused P2-010 + P2-012 | **11 pass / 0 fail** |
| AB-PD fixtures | **8 pass / 0 fail** |
| Independent probe | **PASS** |

Artifacts: `evidence/test-runs/2026-09-17-p2-012-security-recheck/`, `docs/security/evidence/p2-012-sec014-recheck/`

## Decision: **CLOSE** SEC-014

**Rationale:** Prior P2-011 follow-up hard blockers were (1) rate-limit / brute-force on public claim routes and (2) possession-before-mint (`approve-access` required before mint/renew). Integrated P2-012 remediates both on synthetic fixture with independent Security evidence (Fastify-inject suites + probe): **429** `RATE_LIMITED` + **Retry-After**; **403** `ACCESS_NOT_APPROVED` without prior approve; approve→live mint (`mockMint:false`). P2-011 live client + AB-PD-11 leakage controls remain true on tip `ff7335b` (spot-check). Claim-in-URL residual is **explicitly accepted** (Coordinator allowed; partially mitigated by no-referrer). Severity was **not** downgraded while open; finding closed on remediation evidence. **No G1 / Enhanced-live / production / live SMS claim.**

**Not claimed:** G1, live-school, production, Enhanced-live, live SMS, multi-replica shared rate-limit, CSP complete, Parent client approve-before-mint UX reorder.

## Residuals accepted vs open (post-close)

| Residual | Status | Owner / notes |
|----------|--------|---------------|
| Claim token in URL path | **Accepted residual** | Prefer fragment/POST exchange long-term; mitigated by Referrer-Policy no-referrer when `/d/*` used |
| In-process limiter (not Redis/DB shared) | **Accepted residual** for synthetic/local pilot | Multi-replica shared limit = future hardening |
| CSP header absent | **Soft residual** | RG Parent — recommend before networked pilot language |
| `CloudClaimClient.resolveClaim` mints before approve | **Parent residual (fail-closed)** | Backend returns 403 until Parent reorders approve→mint; does **not** reopen SEC-014 abuse-control gap |
| Browser header assert E2E | **not-run** | Soft |
| Synthetic Bearer = user id (staff validate) | **SEC-003** open | Unchanged |
| Consume protocol | **SEC-002** remains **closed** | validate≠consume preserved in P2-010 suite |

## Cleared since P2-011 Security follow-up

| Prior blocker | Status after P2-012 Security re-check |
|---------------|--------------------------------------|
| Rate-limit on public claim routes | **Cleared** — 429 `RATE_LIMITED` + Retry-After evidenced |
| Possession-before-mint optional | **Cleared** — mint/renew require `access_approved_at` → 403 |
| Client SYNTHETIC mint / AB-PD-11 vs live | Remains **cleared** (spot-check still true) |
| Claim-in-URL | **Accepted residual** (explicit) |

## Remaining open highs after this decision
**SEC-003, SEC-004, SEC-005, SEC-012, SEC-013** (5). Severity counts: critical 0 · **high 5** · medium 3 · low 2 · info 1. (SEC-014 closed; was 6 highs.)

## Next owner
- **RG Parent:** Reorder live client to `approve-access` before `POST …/presentations` (resolve must not mint first); optional CSP.
- **RG Coordinator:** Integrate Security close docs; do **not** mark G1 / Enhanced-live from SEC-014 close alone.
- **RG Backend:** Optional future shared (Redis/DB) rate-limit if multi-replica deploy.

## Readiness stage
**simulated** — SEC-014 closed on synthetic fixture evidence (rate-limit + possession + prior live-mint/AB-PD-11). **Not** live-school / G1 / Enhanced-live.
