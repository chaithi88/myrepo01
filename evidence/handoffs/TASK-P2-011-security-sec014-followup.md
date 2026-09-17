# Engineering handoff

Task ID and requirement IDs: **TASK-P2-011 Security SEC-014 follow-up** — independent confirmation whether integrated P2-011 live mint flip (plus prior P2-010) closes **SEC-014** / **AB-PD-11** (delegate opaque claim / presentation QR abuse controls)
Author and reviewer: RG Security (independent of implementer RG Parent / RG Backend)
Repository branch and commit: `task/P2-011-security-sec014-followup` — docs/evidence on this Security branch; audited integrated tip `5f427c9` / integrate `5e87ad0` / Parent impl `f98e9ba`
Specification and contract revisions read: `docs/security/findings.md` SEC-014; `docs/security/findings/SEC-014.md`; `docs/security/{parent-delegate-threat-slice,security-test-plan}.md` PD-T4..T6 / AB-PD-05..07 / AB-PD-11; Parent `evidence/handoffs/TASK-P2-011.md`; prior Security `evidence/handoffs/TASK-P2-010-security-recheck.md`; `apps/delegate-web/src/api/{client,cloudClaimClient}.ts`; `next.config.mjs`; `noServiceWorker.ts`

## Objective
Re-verify that default delegate-web client path is **live** `CloudClaimClient` when cloud-api is up; re-run AB-PD-11 leakage checklist against that live mint path; re-run relevant tests; decide **CLOSE vs KEEP OPEN** without downgrading severity or claiming G1. Do **not** close SEC-014 without evidence — rate-limit residual (P2-012) expected to keep finding open unless fully remediable with explicit remaining blockers documented.

## Commits reviewed
| Commit | Role |
|--------|------|
| `f98e9ba` | Parent impl — live P2-010 claim mint/renew client |
| `5e87ad0` | Coordinator integrate P2-011 onto mainline |
| `5f427c9` | Mark P2-011 integrated; assign P2-012 rate-limit (branch tip at start of this follow-up) |

## Files inspected
- `apps/delegate-web/src/api/client.ts` — `createDelegateApi`: auto/cloud → `CloudClaimClient` when health OK; synthetic / auto-down → labeled `MockClaimClient`
- `apps/delegate-web/src/api/cloudClaimClient.ts` — live GET/POST `/v1/claims/*`; mint after eligible resolve; renew; approve-access; fetch `cache: 'no-store'`
- `apps/delegate-web/next.config.mjs` — Referrer-Policy no-referrer; Cache-Control no-store on `/d/*`
- `apps/delegate-web/src/lib/noServiceWorker.ts` + `NoServiceWorker.tsx` — SW forbidden / unregister-only
- `apps/delegate-web/src/app/{layout,d/[token]/layout}.tsx` — referrer meta; generic title (no student name)
- `apps/delegate-web/src/components/DelegatePassView.tsx` — screenshot/forward guidance; live-mint banner
- `apps/delegate-web/src/api/errors.ts` — SEC-015 sanitize of secretish strings
- `services/cloud-api/src/services/claimPresentationService.ts` — mint does **not** require `access_approved_at`
- `services/cloud-api/src/routes/register.ts` — public claim routes; **no** rate-limit middleware on tip
- Tests: `apps/delegate-web/test/cloudClaimClient.test.ts`, `live-smoke-p2-011.ts`, `noServiceWorker.test.ts`; `services/cloud-api/test/claim-presentation-p2-010.test.ts`; `tests/security/parent-delegate-authz.mjs`

## Verification 1 — Default client path is live CloudClaimClient

| Mode | cloud-api | Client | Evidence | Result |
|------|-----------|--------|----------|--------|
| `auto` (default) | health OK (`:4011`) | **CloudClaimClient** | `createDelegateApi-auto.txt` | **PASS** |
| `cloud` | forced | **CloudClaimClient** | same | **PASS** |
| `synthetic` | ignored | MockClaimClient (labeled SYNTHETIC) | same | **PASS** (fallback only) |
| `auto` | health fail | MockClaimClient | same | **PASS** (fallback only) |

Prior blocker “client still SYNTHETIC mint” is **cleared** on tip `5f427c9` when cloud-api is up.

## Verification 2 — AB-PD-11 / PD-T6 leakage checklist vs **live** mint

| Control | Result |
|---------|--------|
| Referrer-Policy: no-referrer | **PASS** (next.config + layouts) |
| Cache-Control: no-store on `/d/*` | **PASS** |
| Fetch `cache: 'no-store'` on claim/mint | **PASS** |
| No SW / no SW cache of active QR | **PASS** (forbidden + unregister + unit) |
| No analytics / ads scripts | **PASS** (code review; none in layout) |
| Screenshot / forward guidance | **PASS** (instructions + footer; server TTL) |
| Secrets not in document title | **PASS** |
| Error UI redaction | **PASS** (sanitize; SEC-015 overlap) |
| CSP header | **PARTIAL** soft residual (absent; no third-party scripts observed) |
| Browser header assert E2E | **not-run** |

Detail: `evidence/test-runs/2026-09-17-p2-011-security-sec014-followup/ab-pd-11-checklist.md`

Live path smoke: `CLOUD_API_URL=http://127.0.0.1:4011` → resolve+mint `mockMint=false`, approve keeps presentation, renew rotates, validate `valid=true` `consumed=false` → **LIVE_SMOKE_OK**.

## Verification 3 — independent test re-run

```bash
cd /workspace/rideguard-wt-security-sec014b
npm install
npm run build -w @rideguard/domain
npm run build -w @rideguard/device-adapters
npm run build -w @rideguard/ui
npm test
npm run typecheck -w @rideguard/cloud-api
npm run typecheck -w @rideguard/delegate-web
npm test -w @rideguard/delegate-web
node --import tsx --test services/cloud-api/test/claim-presentation-p2-010.test.ts
node --test tests/security/parent-delegate-authz.mjs
CLOUD_API_URL=http://127.0.0.1:4011 node --import tsx apps/delegate-web/test/live-smoke-p2-011.ts
```

| Step | Result |
|------|--------|
| domain build | **PASS** |
| device-adapters build | **PASS** |
| ui build | **PASS** |
| npm test domain | **24 pass / 0 fail** |
| npm test device-adapters | **19 pass / 0 fail** |
| npm test cloud-api | **73 pass / 0 fail** |
| cloud-api typecheck | **PASS** |
| delegate-web typecheck | **PASS** |
| delegate-web unit | **22 pass / 0 fail** |
| Focused P2-010 API | **7 pass / 0 fail** |
| AB-PD fixtures | **8 pass / 0 fail** |
| live-smoke (:4011) | **LIVE_SMOKE_OK** |
| Rate-limit probe 20× GET claim | **20×200** (no rate-limit) |

Artifacts: `evidence/test-runs/2026-09-17-p2-011-security-sec014-followup/`, `docs/security/evidence/p2-011-sec014-followup/`

Note: local `:4000` process returned 404 on `/v1/claims/*` (unrelated/older); smoke used `:4011`.

## Decision: **KEEP OPEN** SEC-014

**Rationale:** P2-011 **does** remediate the prior client SYNTHETIC-mint blocker and evidences AB-PD-11 leakage controls against the **live** mint path (code + unit + live client smoke). That is meaningful progress but **not sufficient** to close SEC-014. PD-T4 still requires rate-limit / brute-force posture on public claim URLs; tip `5f427c9` has **no** rate-limit (P2-012 assigned, not on this tip — Backend RL worktree may be in progress). Possession-before-mint remains optional; claim token remains in URL path. Severity was **not** downgraded. **No G1 / Enhanced-live / production claim.**

**Not claimed:** G1, live-school, production, Enhanced-live, live SMS, SEC-014 closed.

## Exact blockers (severity stays **high**)

1. **Rate-limit residual (RG Backend / P2-012):** No rate-limit / lockout / brute-force control on public `GET/POST /v1/claims/:claimToken*`. 20 rapid GETs all 200. **Keeps SEC-014 open.**
2. **Possession-before-mint optional (RG Backend):** `mintOrRenewPresentation` does not require `access_approved_at`; approve-access only gates `childLabel`.
3. **Claim token in URL path:** Credential in path segment — residual referer/history exposure if headers regress (partially mitigated by existing no-referrer).
4. **Soft:** CSP header absent on delegate-web (no third-party scripts observed; recommend CSP before networked pilot language).

## Residuals called out honestly

| Residual | Owner | Notes |
|----------|-------|-------|
| Rate-limit on public claim resolve | **RG Backend (P2-012)** | Required before networked pilot evidence language for claim URLs |
| Optional approve-access before mint | **RG Backend** | Tighten if possession-before-mint becomes mandatory |
| URL-path claim token | **RG Parent / Architect** | Prefer fragment/POST exchange long-term |
| CSP | **RG Parent** | Soft AB-PD-11 residual |
| Synthetic Bearer = user id (staff validate) | **SEC-003** | Unchanged |
| Consume protocol | **SEC-002** | Remains **closed**; validate≠consume re-confirmed in live smoke |

## Cleared since P2-010 Security re-check

| Prior blocker | Status after P2-011 follow-up |
|---------------|-------------------------------|
| Client still SYNTHETIC claim/mint/renew | **Cleared** when cloud-api up (default auto→CloudClaimClient) |
| AB-PD-11 not evidenced vs live mint | **Mostly cleared** (code+unit+smoke; CSP soft; browser header E2E not-run) |

## Remaining open highs after this decision
**SEC-003, SEC-004, SEC-005, SEC-012, SEC-013, SEC-014** (6). Severity counts unchanged: critical 0 · **high 6** · medium 3 · low 2 · info 1.

## Next owner
- **RG Backend (P2-012):** Add rate-limit / brute-force posture on public claim routes; optionally require approve-access before mint.
- **RG Security:** Re-check SEC-014 after P2-012 lands on tip; close only if close criteria met with evidence (do not close from Parent/Backend handoff alone).
- **RG Coordinator:** Keep SEC-014 **open**; do **not** mark G1 / Enhanced-live / delegate-web release evidence from P2-011 alone.
- **RG Parent:** Optional CSP; keep SW/analytics/referer invariants as live mint remains default.

## Readiness stage
**simulated** — live client mint green against synthetic cloud-api seed; SEC-014 **remains open** (rate-limit + possession + URL residuals). **Not** live-school / G1 / Enhanced-live.
