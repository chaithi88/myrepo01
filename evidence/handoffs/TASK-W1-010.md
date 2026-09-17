# Engineering handoff

Task ID and requirement IDs: **TASK-W1-010 / RG-010** (INV-01, INV-03, INV-05, INV-06, INV-08, INV-09, INV-10, INV-12; PRD-002, PRD-004; catalog T01 + T09–T16 structure)
Author and reviewer: RG QA (implementer); reviewer: RG Coordinator
Repository branch and commit: `task/W1-010-qa-standard-slice` — tip before this handoff commit: `24d3c11550b85934b3536a48494513dfc55d39b4` (implementation/evidence commit stamped on commit)
Specification and contract revisions read: AGENTS.md; docs/source-package/agents/12_QA.md; specs/13_Test_Strategy_and_Acceptance.md; specs 01/03/05 as needed; HANDOFF template; prior handoffs TASK-W1-001/006/007/008/009; cloud-api test oracles; device-fixtures + domain state-machine patterns

## What is implemented
- Independent QA Standard-slice suites under owned paths only (`tests/`, `docs/acceptance/`, `evidence/test-runs/`).
- Runnable node:test suites:
  - `tests/acceptance/t01-standard-single-child.test.ts` — T01 happy path against cloud-api harness (synthetic Oakridge).
  - `tests/acceptance/priority-failures.test.ts` — duplicate observation (INV-08), cross-school (INV-03), VERSION_CONFLICT, RELEASE_HOLD + BAY_FORBIDDEN.
  - `tests/simulation/reconnect-no-replay.test.ts` — INV-09/10 reconnect/stale/expired signal oracles via SimulatedSignalController + edge `stale-command.json` fixture.
- Catalog + traceability: `docs/acceptance/T01-T16-catalog.md`, `docs/acceptance/traceability.md` (honest statuses).
- Evidence with real command outputs under `evidence/test-runs/2026-09-17-w1-010-qa-standard/`.

## Files changed
- `tests/acceptance/helpers.ts`
- `tests/acceptance/t01-standard-single-child.test.ts`
- `tests/acceptance/priority-failures.test.ts`
- `tests/simulation/reconnect-no-replay.test.ts`
- `docs/acceptance/T01-T16-catalog.md`
- `docs/acceptance/traceability.md`
- `evidence/test-runs/2026-09-17-w1-010-qa-standard/*`
- `evidence/handoffs/TASK-W1-010.md`

## Interfaces and migrations
- None owned by QA. Suites import cloud-api/domain/device-adapters/edge **read-only**.

## How to run
```bash
cd /workspace/rideguard-wt-qa
npm run build -w @rideguard/domain && npm run build -w @rideguard/device-adapters
# optional but used for edge fixture path:
npm run build -w @rideguard/edge && npm run build -w @rideguard/cloud-api
node --import tsx --test tests/acceptance/*.test.ts
node --import tsx --test tests/simulation/*.test.ts
```

## Exact verification commands
```bash
node --import tsx --test tests/acceptance/*.test.ts
node --import tsx --test tests/simulation/*.test.ts
# cross-checks:
node --import tsx --test tests/device-fixtures/adapters.test.ts tests/device-fixtures/scenario.test.ts
node --import tsx --test tests/state-machine/*.test.ts
```

## Observed pass fail blocked or not run results
- Acceptance: **8 pass / 0 fail** (exit 0) — recorded 2026-09-17 08:50:06 CDT America/Chicago
- Simulation: **4 pass / 0 fail** (exit 0)
- Device-fixtures cross-check: **15 pass / 0 fail**
- Domain state-machine cross-check: **17 pass / 0 fail**
- Blocked: **0**
- Catalog not-run: T02–T11, T13–T16

## Screenshots logs and test artifacts
- `evidence/test-runs/2026-09-17-w1-010-qa-standard/SUMMARY.txt`
- `evidence/test-runs/2026-09-17-w1-010-qa-standard/acceptance-test-output.txt`
- `evidence/test-runs/2026-09-17-w1-010-qa-standard/simulation-test-output.txt`
- `evidence/test-runs/2026-09-17-w1-010-qa-standard/device-fixtures-crosscheck.txt`
- `evidence/test-runs/2026-09-17-w1-010-qa-standard/domain-state-machine-crosscheck.txt`

## Negative case and side-effect evidence
- Duplicate deviceId+deviceSequence → `duplicate:true`, same receipt/visit, visit count=1
- Cross-school membership / Pine student on Oak visit → 403 `CROSS_SCHOOL_DENIED`
- Pine actor + Oak session observation → 404 `SESSION_NOT_FOUND`
- Stale `expectedVersion` → 409 `VERSION_CONFLICT`; session remains active@v2
- Domain `RELEASE_HOLD` blocks authorize_release / confirm_handoff
- `bayId` → 400 `BAY_FORBIDDEN`
- Stale epoch / expired signal after reconnect → `STALE_EPOCH` / `COMMAND_EXPIRED`, phase rejected

## Security privacy and operational implications
- Synthetic IDs only; SIMULATED labels; no production data/messages/hardware
- Signal actuation tested via simulated controller/fixtures only

## Known limitations and unresolved decisions
- W1-012 hold/GET batches HTTP not on tip — domain hold oracle used instead
- G1 end-to-end both-modes + full T01–T16 not complete
- Postgres live concurrency / physical hardware: not run
- First evidence attempt failed due to missing `dist/` builds; rebuilt then re-ran (honest)

## Rollback and compatibility
- QA-only paths; delete suites/docs/evidence to roll back. No migrations.

## Next owner and concrete next task
- **RG Coordinator**: integrate W1-010; promote status on board when evidence accepted.
- **RG QA follow-on**: T09–T16 remaining scenarios; adopt W1-012 hold HTTP when present; Enhanced T02/T03.

## Readiness stage
**simulated** (local synthetic cloud-api + device-adapters + edge fixtures). Not bench-tested, field-tested, or approved for any named environment. G1 not claimed complete.
