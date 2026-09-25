# Engineering handoff

Task ID and requirement IDs: **TASK-P2-008 / RG-014** — Parent Enhanced acceptance harness + T17–T30 mapping; INV-02, INV-04, INV-11, INV-12; AB-PD-01..12 fold-in; PRD-007
Author and reviewer: RG QA (implementer); reviewer: RG Coordinator / RG Security (findings remain owner-owned)
Repository branch and commit: `task/P2-008-qa-parent-acceptance` — see `git rev-parse HEAD` after commit (parent tip `2f54127`)
Specification and contract revisions read: AGENTS.md; docs/source-package/agents/12_QA.md; specs 13 + 01/03/05/09; handoffs TASK-P2-004/005/006/007/010/012/013; W1-010/016 harness patterns; cloud-api routes `/v1/delegations*`, `/v1/qr-presentations/validate`, claim mint; seeds `ids.ts`

## What is implemented
- Independent QA Parent Enhanced catalog T17–T30 under `docs/acceptance/` with honest passed|failed|blocked|not-run statuses.
- Traceability updated for Enhanced invariants + AB-PD mapping.
- Runnable Fastify-inject harness under `tests/acceptance/parent-enhanced/` against real local cloud-api (synthetic seeds): validate → reserve → commit; approve-before-mint; priority negatives (cross-family, revoked, forwarded QR ≠ identity, screenshot/rotate, wrong-school).
- Re-ran P2-007 security model fixture AB-PD-01..08.
- App verification notes documenting API automation vs browser **not-run**.
- Evidence under `evidence/test-runs/2026-09-17-p2-008-qa-parent-acceptance/`.

## Files changed
- `tests/acceptance/parent-enhanced/helpers.ts` (new)
- `tests/acceptance/parent-enhanced/t17-t23-protocol.test.ts` (new)
- `tests/acceptance/parent-enhanced/priority-negatives.test.ts` (new)
- `docs/acceptance/T17-T30-catalog.md` (new)
- `docs/acceptance/traceability.md` (updated)
- `docs/acceptance/app-verification-parent-delegate-p2-008.md` (new)
- `evidence/test-runs/2026-09-17-p2-008-qa-parent-acceptance/*` (new)
- `evidence/handoffs/TASK-P2-008.md` (this file)

## Interfaces and migrations
- None. QA-owned paths only; cloud-api/apps/packages read-only.

## How to run / Exact verification commands
```bash
cd /workspace/rideguard-wt-qa-p2008
npm install
npm run build -w @rideguard/domain && npm run build -w @rideguard/device-adapters
npm run build -w @rideguard/edge && npm run build -w @rideguard/cloud-api
node --import tsx --test tests/acceptance/parent-enhanced/*.test.ts
node --test tests/security/parent-delegate-authz.mjs
```

## Observed pass fail blocked or not run results
- Parent Enhanced harness: **15 pass / 0 fail**
- Security model AB-PD-01..08: **8 pass / 0 fail**
- Catalog **passed**: T17–T23, T30 (partial)
- Catalog **not-run**: T24–T29
- Catalog **failed/blocked**: 0
- Browser E2E / AB-PD-11/12: **not-run**

## Screenshots logs and test artifacts
- `evidence/test-runs/2026-09-17-p2-008-qa-parent-acceptance/SUMMARY.txt`
- `evidence/test-runs/2026-09-17-p2-008-qa-parent-acceptance/parent-enhanced-acceptance.txt`
- `evidence/test-runs/2026-09-17-p2-008-qa-parent-acceptance/parent-delegate-authz-security.txt`
- App notes: `docs/acceptance/app-verification-parent-delegate-p2-008.md` (no fabricated screenshots)

## Negative case and side-effect evidence
- Wrong-school validate → WRONG_SCOPE; grant unconsumed
- Wrong-window mint → outcome wrong-window; no presentation
- Expired / rotated opaque → validate false
- Second reserve after commit → ALREADY_CONSUMED (INV-02)
- Revoke-before-commit → GRANT_REVOKED; commit-before-revoke → already_committed + staffAlertRecommended (INV-11/12)
- Cross-family Parent Today → CROSS_SCHOOL_DENIED
- Validate payload omits driver identity fields (AB-PD-10 API oracle)
- Mint without approve-access → ACCESS_NOT_APPROVED

## Security privacy and operational implications
- Synthetic IDs only; no production data/messages/hardware
- SEC-014 residuals / rate-limit and AB-PD-11/12 remain Security-owned — not closed by this QA slice
- SEC-002 consume protocol exercised via API harness for catalog cases; Security still owns formal finding close

## Known limitations and unresolved decisions
- **G1 not complete. M2 Enhanced not claimed complete.**
- T24–T29 (post-commit edge timeout, WAN/LAN, cloud auth unavailable, staff JWT expiry) **not-run**
- Browser Live journeys **not-run**
- T30 is presentation-expiry oracle only (not full NTP drift matrix)
- SQLite inject harness — not Postgres multi-connection races

## Rollback and compatibility
- QA-only paths; revert commit to remove suites/docs/evidence. No migrations.

## Next owner and concrete next task
- **RG Coordinator**: integrate P2-008; update board when evidence accepted.
- **RG QA follow-on**: browser parent/delegate/Teacher journeys when Playwright harness ready; T24–T29 when edge/WAN fixtures exist.
- **RG Security**: AB-PD-11/12 + SEC-014 residual close when evidence lands.

## Readiness stage
- **simulated** (API harness + security model fixtures executed)
- **Not** bench-tested / field-tested / G1 / M2 Enhanced complete / production-approved

## Explicit statement
**G1 is not complete. M2 Enhanced is not claimed complete.** Stage = simulated at best.

---

## Re-verify 2026-09-25 (P2-015 seed + claim TTL)

See **`evidence/handoffs/TASK-P2-008-reverify-p2015.md`** and
`evidence/test-runs/2026-09-25-p2-008-reverify-p2015/`.
Base tip `bc46f89`; Parent Enhanced **15/15** + AB-PD **8/8** pass after relative-TTL harness align.
Stage remains **simulated**. No G1.
