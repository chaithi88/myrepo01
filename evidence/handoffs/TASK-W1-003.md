# Engineering handoff

Task ID and requirement IDs:
TASK-W1-003 / RG-007 (Edge simulated RFID/LPR/loop adapters + two-lane scenario fixtures)

Author and reviewer:
Author: RG Edge (Grok Bot executor). Reviewer: Coordinator / human review pending.

Repository branch and commit:
Branch: `task/W1-003-edge-simulators` (local worktree `/workspace/rideguard-wt-edge`). No GitHub remote (D02). Commit: `83a66b75163ad8a4589e7066ff27d5c2503c92ae`

Specification and contract revisions read:
- AGENTS.md (repo)
- RideGuard_AI_Agent_Build_Package/agents/04_Edge.md
- specs/06_Edge_Devices_and_Signals.md
- packages/contracts/commands/observation.schema.json
- packages/contracts/commands/signal-command.schema.json
- packages/domain/src/types.ts SignalCommandState; states/signalCommand.ts (INV-09/INV-10) — read only
- templates/HANDOFF.md

What is implemented:
SIMULATED `@rideguard/device-adapters` package with DeviceAdapter interface, NormalizedObservation (aligned to observation.schema.json + receivedAt/quality/evidencePointer/simulationMode), SimulatedRfidAdapter, SimulatedLprAdapter, SimulatedLoopAdapter, SimulatedSignalController (epoch fencing; requested/acknowledged/observed/unverified/failed/rejected phases), dedupeObservations helper, detectAssociationConflicts (RFID vs LPR → human flag, autoAuthorize:false). Minimal `@rideguard/edge` host: device registry, in-memory persist-before-ack event log, observation pipeline, health summary, scenario runner. Fixtures + node:test/tsx tests for two-lane arrival/exit, duplicates, conflict, missed feedback, stale/expired commands. Root workspace scripts wire `npm test` to run domain + device-adapters tests. Synthetic data only; every simulator labeled SIMULATED. Soft dep on M0 contracts/types only — no Nest workflow host, no RCC streams, no cloud-api persistence.

Files changed:
- packages/device-adapters/** (new package: src/*, package.json, tsconfig.json, README.md)
- services/edge/** (package.json, tsconfig.json, README.md, src/*)
- tests/device-fixtures/** (5 JSON fixtures, adapters.test.ts, scenario.test.ts, README.md)
- package.json, package-lock.json (workspace scripts + deps)
- evidence/test-runs/2026-09-17-w1-003-edge-simulators/*
- evidence/handoffs/TASK-W1-003.md

Interfaces and migrations:
- No database migrations.
- Adapter SDK surface: connect/disconnect/health/capabilities/subscribeObservations; CommandCapableAdapter adds dispatchCommand/readFeedback.
- NormalizedObservation fields match IngestObservation contract (+ receivedAt, simulationMode, optional loopOccupied/rawPayload).
- Signal phases explicitly distinguish acknowledged vs observed; missing feedback → unverified/failed.
- No edits to packages/contracts, packages/domain, database/, or services/cloud-api.

How to run:
```bash
cd /workspace/rideguard-wt-edge
npm install
npm run build -w @rideguard/device-adapters && npm run build -w @rideguard/edge
npm run test -w @rideguard/device-adapters
# or full workspace test (domain + device-adapters):
npm test
npm run scenario:edge   # optional fixture playback
```

Exact verification commands:
```bash
npm run test -w @rideguard/device-adapters
npm run test -w @rideguard/domain
```

Observed pass fail blocked or not run results:
- `npm run test -w @rideguard/device-adapters`: PASS — 15 tests, 5 suites, 0 fail (CT Thu Sep 17 00:42 CDT 2026)
- `npm run test -w @rideguard/domain`: PASS — 17 tests, 0 fail (sanity; unchanged)
- Live hardware / bench / field: NOT RUN (by design — simulated only)
- Nest workflow host / RCC streams / cloud-api persistence: NOT IMPLEMENTED (blocked on Backend W1-001 soft dep)

Screenshots logs and test artifacts:
- evidence/test-runs/2026-09-17-w1-003-edge-simulators/SUMMARY.txt
- evidence/test-runs/2026-09-17-w1-003-edge-simulators/npm-test-output.txt

Negative case and side-effect evidence:
- Duplicate rapid RFID/LPR re-reads → duplicates counted, not double-accepted (duplicate-reads fixture + unit test)
- RFID vs LPR mismatch → AssociationConflict with requiresHumanResolution:true, autoAuthorize:false
- Missed exit feedback → phase unverified (FEEDBACK_MISSING) then failed (FEEDBACK_TIMEOUT); not silent success; timeouts never auto-green
- Stale controllerEpoch → STALE_EPOCH rejected (INV-09)
- Expired command → COMMAND_EXPIRED rejected (INV-10)
- Acknowledged ≠ observed until explicit observeFeedback

Security privacy and operational implications:
- Synthetic credentials/plates only; labeled SIMULATED throughout.
- Plate/tag/RFID explicitly not treated as driver authorization.
- No live actuation path; suppressFeedback / epoch checks prevent unsafe inferred green.
- Process-local in-memory log only — not durable across process crash (known gap until edge durable store).

Known limitations and unresolved decisions:
- No full Nest edge workflow host; no RCC real-time streams (waits Backend W1-001 / later Edge tasks).
- No durable on-disk event store / outbox; in-memory only.
- No recorded-message contract suite against real vendor captures.
- No hardware compatibility matrix / commissioning checklist beyond sim labels.
- Association pairing uses synthetic `PAIR:<plate>` convention pending Backend association model.
- Root package.json scripts edited to include device-adapters tests (coordination surface; no remote push).

Rollback and compatibility:
- Revert commit on `task/W1-003-edge-simulators` restores M0 scaffolds.
- No schema/API migrations; additive packages only.
- Domain tests remain independent and green.

Next owner and concrete next task:
- Next owner: Backend (W1-001) to expose cloud-api persistence/guards so Edge can wire observation ingest + signal command durable workflow.
- Follow-on Edge: durable local event store, health HTTP endpoint, reconnect/disk-pressure handling, then RCC event stream handoff once Backend contracts land.
- Coordinator: integrate when Backend lease allows; do not push (no remote).

Readiness stage:
**simulated** — not bench-tested, not field-tested, not approved for any environment. Not hardware verified. Not commissioned.
