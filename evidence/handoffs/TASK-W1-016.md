# Engineering handoff

Task ID and requirement IDs: **TASK-W1-016 / RG-010 follow-on** (G1 evidence expansion; INV-01, INV-03, INV-07, INV-09, INV-10, INV-12; PRD-002/004/006; catalog T08 + hold/retain/snapshot; reconnect expansions)
Author and reviewer: RG QA (implementer); reviewer: RG Coordinator
Repository branch and commit: `task/W1-016-qa-expanded-g1` — implementation `0b81ab43a65bbf6d49831203593d352db2854001`; tip after stamp
Specification and contract revisions read: AGENTS.md; docs/source-package/agents/12_QA.md; specs 13 + 01/03/05; handoffs TASK-W1-010 / TASK-W1-012 / TASK-W1-015; cloud-api `rcc-gaps-w1-012.test.ts` patterns; Oakridge `ids.ts`

## What is implemented
- Independent QA expanded G1 suites under owned paths only (`tests/`, `docs/acceptance/`, `evidence/test-runs/`, `evidence/handoffs/`).
- HTTP hold/retain/list/snapshot + denials against real W1-012 routes via Fastify inject harness.
- T08-adjacent partial pickup: Alice handed_over + Bob retained/held; both visible in snapshot/list.
- App verification notes for RCC + TeacherView with honest automation scope.
- Expanded reconnect simulation: mid-queue epoch bump, disconnect/reconnect, expired+stale mix — no actuation.
- Prior W1-010 acceptance suites re-run green.
- Wall-clock fixture drift fixed in QA-owned device-fixtures (expiresAt for non-expiry scenarios).

## Files changed
- `tests/acceptance/helpers.ts` (extraHeaders; queueVisitAndLockBatch)
- `tests/acceptance/hold-retain-snapshot.test.ts` (new)
- `tests/acceptance/t08-partial-pickup.test.ts` (new)
- `tests/simulation/reconnect-no-replay.test.ts` (expanded)
- `tests/device-fixtures/stale-command.json`, `two-lane-arrival-exit.json`, `missed-exit-feedback.json` (time-stable expiresAt)
- `docs/acceptance/T01-T16-catalog.md`
- `docs/acceptance/traceability.md`
- `docs/acceptance/app-verification-rcc-teacher-w1-016.md` (new)
- `evidence/test-runs/2026-09-17-w1-016-qa-expanded/*`
- `evidence/handoffs/TASK-W1-016.md`

## Interfaces and migrations
- None owned by QA. Suites import cloud-api/domain/device-adapters/edge **read-only**.

## How to run
```bash
cd /workspace/rideguard-wt-qa2
npm install
npm run build -w @rideguard/domain && npm run build -w @rideguard/device-adapters
npm run build -w @rideguard/edge && npm run build -w @rideguard/cloud-api
node --import tsx --test tests/acceptance/*.test.ts
node --import tsx --test tests/simulation/*.test.ts
```

## Exact verification commands
```bash
node --import tsx --test tests/acceptance/*.test.ts
node --import tsx --test tests/simulation/*.test.ts
node --import tsx --test tests/device-fixtures/*.test.ts
node --import tsx --test tests/state-machine/*.test.ts
# supporting only:
npm test -w @rideguard/rcc
npm test -w @rideguard/teacher-web
```

## Observed pass fail blocked or not run results
- Acceptance: **15 pass / 0 fail** (exit 0)
- Simulation: **7 pass / 0 fail** (exit 0)
- Device-fixtures cross-check: **15 pass / 0 fail**
- Domain state-machine cross-check: **20 pass / 0 fail**
- RCC unit supporting: **14 pass / 0 fail**
- Teacher-web unit supporting: **6 pass / 0 fail**
- Blocked: **0**
- Browser E2E / Playwright: **not-run**
- Catalog not-run: T02–T07, T09–T11, T13–T16

## Screenshots logs and test artifacts
- `evidence/test-runs/2026-09-17-w1-016-qa-expanded/SUMMARY.txt`
- `evidence/test-runs/2026-09-17-w1-016-qa-expanded/acceptance-test-output.txt`
- `evidence/test-runs/2026-09-17-w1-016-qa-expanded/simulation-test-output.txt`
- `evidence/test-runs/2026-09-17-w1-016-qa-expanded/device-fixtures-crosscheck.txt`
- `evidence/test-runs/2026-09-17-w1-016-qa-expanded/domain-state-machine-crosscheck.txt`
- `evidence/test-runs/2026-09-17-w1-016-qa-expanded/rcc-unit-supporting.txt`
- `evidence/test-runs/2026-09-17-w1-016-qa-expanded/teacher-unit-supporting.txt`
- App notes: `docs/acceptance/app-verification-rcc-teacher-w1-016.md` (no fabricated screenshots)

## Negative case and side-effect evidence
- Cross-school list/snapshot/batch-hold → 404 SESSION_NOT_FOUND / BATCH_NOT_FOUND
- Retain with Pine responsibleStaffId → 403 CROSS_SCHOOL_DENIED
- Stale hold expectedVersion → 409 VERSION_CONFLICT; idempotent hold replay identical
- Retain → dismissed_other_method (never handed_over / collected)
- Mid-queue epoch bump / disconnect-reconnect → STALE_EPOCH / COMMAND_EXPIRED; phase rejected; observedState null
- Prior INV-08/03/VERSION_CONFLICT/BAY_FORBIDDEN/RELEASE_HOLD still green

## Security privacy and operational implications
- Synthetic Oakridge/Pinecrest IDs only; SIMULATED labels; no production data/messages/hardware
- Signal actuation via SimulatedSignalController / fixtures only

## Known limitations and unresolved decisions
- **G1 not complete** — Enhanced modes, remaining catalog rows, browser Live E2E, Postgres concurrency, physical hardware open
- SSE still deferred (poll snapshot)
- App verification documents UI steps; browser automation not executed
- Supporting RCC/Teacher unit tests are non-authoritative for G1 gate

## Rollback and compatibility
- QA-only paths; delete suites/docs/evidence to roll back. No migrations. Fixture expiresAt changes are QA-owned time-stability fixes only.

## Next owner and concrete next task
- **RG Coordinator**: integrate W1-016; update board when evidence accepted.
- **RG QA follow-on**: Enhanced T02/T03; T09–T11/T15; browser Live journeys when harness ready.
- **RG Teacher (W1-018)**: Mark held polish — QA can add Teacher-specific API notes after merge.

## Readiness stage
**simulated** (local synthetic cloud-api + device-adapters + edge fixtures). Not bench-tested, field-tested, or approved for any named environment. **G1 not claimed complete.**
