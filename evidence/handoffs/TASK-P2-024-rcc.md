# Engineering handoff

Task ID and requirement IDs: **TASK-P2-024** — RCC Live shared authorized/handoff outcome with ParentView (Jordan / Oakridge Enhanced integrated path)
Author and reviewer: RG RCC (implementer); reviewer: RG Coordinator
Repository branch and commit: `task/P2-024-rcc-shared-outcome` — implementation `6048dc8478184f55628105fdc32c05b8c91f0c86`; base tip `7a5b3e2b14792c15099427d0f3c5aaaa93eba579`
Specification and contract revisions read: Parent `mapDismissalToBroad` / ChildCard; Teacher P2-023 path notes (validate→reserve→commit ≠ physical); W1-017 snapshot freshness; `docs/design/screens/rcc-live.md`; owned path primarily `apps/rcc`

## What is implemented
- Parent-aligned outcome mapper in `apps/rcc/src/lib/dismissalOutcome.ts` (duplicate of server `mapDismissalToBroad` — apps independent):
  - `ready_for_pickup` / `release_authorized` → broad `in-progress` → **"Pickup in progress"**
  - `handed_over` → broad `completed` → **"Completed"**
  - Exact domain labels: staging-only vs **Authorized release** vs **Physical handoff confirmed**
- **BatchCard** "Student outcomes" shows domain state badge + domain label + Parent broad label (not raw-only).
- **VisitCard** (Enhanced): stops claiming "Delegation: n/a (RG-011 deferred)"; shows Parent-aligned student outcomes from snapshot/SSE dismissals linked by `visitId` (Jordan Enhanced seed has no batch — visit card is the Live surface).
- Oakridge fixture IDs extended with Jordan / Enhanced session / visit / dismissal / verification (mirror `ids.ts`).
- Enhanced advance handoff path passes seeded `verificationJordanEnhanced` when visit is `visitOakEnhanced` (consume still Teacher-owned; handoff mints `releaseCommitId`).
- Unit tests for mapper + outcome views; smoke `npm run smoke:p2-024` proves Jordan seed `ready_for_pickup` → handoff `release_authorized` → confirm-physical `handed_over` with Parent labels.
- P2-019c signed-synthetic mint path unchanged (Bearer header only).

### Explicit non-claims
- **Does NOT start Exceptions/Admin (RG-016)** — remains roadmap.
- **Does NOT close SEC-003.** No G1. Synthetic local only.
- Did **not** edit `services/cloud-api` (mapper duplicated in `apps/rcc/src/lib/`).
- Snapshot still lacks dedicated verification/delegation DTO fields — Enhanced meta copy documents that gap; outcomes come from `dismissal.state` + `releaseCommitId`.
- Delegation **consume** (reserve→commit) remains Teacher/Parent E2E; this smoke exercises authorize-release + physical only on seeded `ready_for_pickup`.
- Seeded-only demos ≠ shared E2E when Parent mints a **new** grant — RCC display still keys off dismissal state on `sessionOakEnhanced` / Jordan.

## Files changed
- `apps/rcc/src/lib/dismissalOutcome.ts` (new), `dismissalOutcome.test.ts` (new)
- `apps/rcc/src/components/BatchCard.tsx`, `VisitCard.tsx`
- `apps/rcc/src/App.tsx`, `hooks/useLiveWorkspace.ts`, `api/oakridge.ts`, `styles/global.css`
- `apps/rcc/scripts/smoke-p2-024-outcome.mjs`, `apps/rcc/package.json` (`smoke:p2-024`)
- `evidence/test-runs/2026-09-25-p2-024-rcc-shared-outcome/`
- `evidence/handoffs/TASK-P2-024-rcc.md`

## How to run / exact verification
```bash
cd /workspace/rideguard-wt-rcc-p2024
git rev-parse HEAD
npm run build -w @rideguard/ui && npm run build -w @rideguard/domain && npm run build -w @rideguard/cloud-api
npm run build -w @rideguard/rcc
npm test -w @rideguard/rcc
rm -f services/cloud-api/data/rideguard-local.sqlite*
PORT=4000 AUTH_MODE=signed-synthetic npm start -w @rideguard/cloud-api
CLOUD_API_URL=http://127.0.0.1:4000 npm run smoke:p2-024 -w @rideguard/rcc
```

## Observed results (2026-09-25 CT / America/Chicago)
- `npm run build -w @rideguard/rcc`: **PASS**
- `npm test -w @rideguard/rcc`: **PASS** — 7 files / **44** tests
- `npm run smoke:p2-024`: **PASS** — seed ready_for_pickup → release_authorized (Pickup in progress) → handed_over (Completed)
- Evidence: `evidence/test-runs/2026-09-25-p2-024-rcc-shared-outcome/`

## Residuals / gaps
1. No Exceptions/Admin UI (RG-016).
2. Snapshot/SSE do not expose verification or delegation status fields — Live documents gap; uses dismissal outcome only.
3. Parent P2-020 / Teacher P2-023 tips may still be landing — RCC aligned to known contracts (exact domain statuses + Parent broad labels).
4. SEC-003 remains open for networked/pilot.

## Rollback
- Revert branch commits on `task/P2-024-rcc-shared-outcome`.

## Next owner
- **RG Coordinator**: integrate when Parent P2-020 / Teacher P2-023 ready; do not mark G1; do not start Exceptions/Admin from this branch.

## Readiness stage
**simulated** — local RCC Live outcome display green against tip signed-synthetic API; **not** networked/pilot / G1.

## Tip stamp
Implementation commit: `6048dc8478184f55628105fdc32c05b8c91f0c86`
