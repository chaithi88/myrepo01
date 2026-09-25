# Engineering handoff — TASK-P2-008 re-verify (P2-015 seed)

Task ID and requirement IDs: **TASK-P2-008 / RG-014** re-verify after **TASK-P2-015** Enhanced seed + claim TTL fix
Author and reviewer: RG QA (re-verify); reviewer: RG Coordinator
Repository branch and commit: `task/P2-008-qa-reverify-p2015` — see `git rev-parse HEAD` after commit; base tip `bc46f8940891ed494fb18e8ebf5099a681ea8f44` (main)
Specification and contract revisions read: `evidence/handoffs/TASK-P2-008.md`; `evidence/handoffs/TASK-P2-015.md` (relative window/claim TTL + Jordan ready_for_pickup seed)

## Why re-verify
P2-015 changed Oakridge seed so Jordan pickup `window_start`/`window_end` and claim `expires_at` are relative (`now-1h`…`now+7d`) and added Enhanced ready dismissal / authz / verification. Prior P2-008 harness used fixed `2026-09-17` window restores that would rot. Re-ran Parent Enhanced acceptance + AB-PD security model on current main tip.

## What changed (QA-owned)
- `tests/acceptance/parent-enhanced/helpers.ts` — `relativePickupWindow`, `restoreJordanSeedWindow`; insert defaults use relative TTLs
- `tests/acceptance/parent-enhanced/t17-t23-protocol.test.ts` — T18 restore + T20 use relative restore helper
- `tests/acceptance/parent-enhanced/priority-negatives.test.ts` — rotate + ACCESS_NOT_APPROVED use relative restore helper
- Evidence: `evidence/test-runs/2026-09-25-p2-008-reverify-p2015/`
- This handoff file

No services/apps/packages implementation edits.

## How to run
```bash
cd /workspace/rideguard-wt-qa-p2008-reverify
npm install
npm run build -w @rideguard/domain && npm run build -w @rideguard/device-adapters
npm run build -w @rideguard/edge && npm run build -w @rideguard/cloud-api
node --import tsx --test tests/acceptance/parent-enhanced/*.test.ts
node --test tests/security/parent-delegate-authz.mjs
```

## Observed results (2026-09-25 10:51 CDT)
| Suite | Exit | Pass | Fail |
|-------|------|------|------|
| Parent Enhanced `tests/acceptance/parent-enhanced/*.test.ts` | 0 | 15 | 0 |
| Security `tests/security/parent-delegate-authz.mjs` (AB-PD-01..08) | 0 | 8 | 0 |
| **Total** | **0** | **23** | **0** |

Catalog statuses unchanged from original P2-008: T17–T23 + T30 (partial) exercised via API; **T24–T29 not-run**; browser E2E / AB-PD-11/12 **not-run**.

## Artifacts
- `evidence/test-runs/2026-09-25-p2-008-reverify-p2015/SUMMARY.txt`
- `evidence/test-runs/2026-09-25-p2-008-reverify-p2015/parent-enhanced-acceptance.txt`
- `evidence/test-runs/2026-09-25-p2-008-reverify-p2015/parent-delegate-authz-security.txt`

## Known gaps / limitations
- Same as TASK-P2-008: simulated inject harness only; no Postgres multi-connection races; T24–T29 / browser not-run
- Long-lived sqlite without re-seed can still age claim TTL after 7d (P2-015 note) — harness uses fresh in-memory/seed per openHarness
- **No G1. M2 Enhanced not claimed complete.**

## Readiness stage
**simulated** — API harness + security model fixtures on tip with P2-015 seed.

## Explicit statement
**G1 is not complete. M2 Enhanced is not claimed complete.** Stage = simulated at best.

## Next owner
- **RG Coordinator**: accept re-verify evidence; integrate harness TTL align commit when ready.
- Original P2-008 follow-ons (browser journeys, T24–T29) unchanged.
