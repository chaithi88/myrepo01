# Engineering handoff

Task ID and requirement IDs:
TASK-W1-014 / INV-09 / INV-10 (Edge signal command durable journal + simulated feedback). Depends on W1-007.

Author and reviewer:
Author: RG Edge (Grok Bot executor). Reviewer: Coordinator / QA pending.

Repository branch and commit:
Branch: task/W1-014-edge-signal-journal (local worktree /workspace/rideguard-wt-edge2). No remotes/push. Implementation commit: 163c312208de5b2d46cf9b120c2d0114641a7466. Branch tip: a1aebf465eff8c67fd3739933a09fe4c8330c051.

Specification and contract revisions read:
- docs/source-package/templates/HANDOFF.md
- services/edge/DURABLE_EVENT_STORE.md (W1-007 journal design)
- Prior handoffs TASK-W1-003.md, TASK-W1-007.md
- packages/contracts signal/observation schemas (read only; not edited)
- Product boundaries: Standard/Enhanced only; plate/tag ≠ authorization; acknowledged ≠ observed; no live hardware

What is implemented:
SIMULATED signal-command durable journal and feedback path (live actuation DISABLED):
1. **SimulatedSignalController** — explicit `requested` phase before acknowledge/reject; phase listener hook; `hydrateFromJournal` for restart read/history without actuator replay; `SIGNAL_ACTUATION_ENABLED` / option forced false; FEEDBACK_MISSING → unverified → FEEDBACK_TIMEOUT failed; FEEDBACK_MISMATCH on conflicting observe; COMMAND_EXPIRED (INV-10); STALE_EPOCH (INV-09).
2. **DurableEventLog** — `signal_phase` NDJSON journal records via `appendSignalPhase` (persist-before-return); reload on boot; `SignalJournalPort` + `InMemorySignalJournal`.
3. **SignalDispatcher** — thin edge wrapper: journals phases around controller; hydrate-on-start with `skippedReplay: true` (expired/stale never auto-replayed).
4. **Fastify** routes: `POST /v1/local/signals/dispatch`, `POST /v1/local/signals/feedback`, `GET /v1/local/signals/:commandId`; `GET /health` includes `actuationEnabled: false`.
5. Fixtures: existing missed/stale/happy + new `conflicting-feedback.json`; scenario runner uses fixture event clock for deterministic INV-10.
6. Tests asserting all four failure paths + happy observe + restart no-replay + HTTP journaling.

Files changed:
- packages/device-adapters/src/simulated-signal-controller.ts, index.ts
- services/edge/src/signal-journal.ts, signal-dispatcher.ts (new)
- services/edge/src/durable-event-log.ts, event wiring: config.ts, edge-host.ts, http-server.ts, main.ts, scenario-runner.ts, index.ts, README.md
- services/edge/test/signal-journal.test.ts (new)
- tests/device-fixtures/* (adapters/scenario tests, conflicting-feedback.json, README)
- evidence/test-runs/2026-09-17-w1-014-edge-signal-journal/*
- evidence/handoffs/TASK-W1-014.md

Interfaces and migrations:
- No database/ migrations; no packages/contracts, packages/domain, or services/cloud-api edits.
- Edge-owned `signal_phase` journal record shape (not shared OpenAPI).
- `SIGNAL_ACTUATION_ENABLED` env documented; enablement always false in W1.

How to run:
```bash
cd /workspace/rideguard-wt-edge2
npm install
npm run build -w @rideguard/device-adapters
npm run build -w @rideguard/domain   # optional; needed for cloud-api inject test
npm run build -w @rideguard/edge
npm run test -w @rideguard/device-adapters
npm run test -w @rideguard/edge
```

Exact verification commands:
```bash
npm run test -w @rideguard/device-adapters
npm run test -w @rideguard/edge
```

Observed pass fail blocked or not run results:
- `npm run test -w @rideguard/device-adapters`: PASS — 19/19 (CT 2026-09-17)
- `npm run test -w @rideguard/edge`: PASS — 38/38 (fixtures + durable signal journal + prior W1-007)
- Live hardware / field commissioning: NOT RUN (SIMULATED)
- Live actuation: DISABLED (`actuationEnabled: false`)

Screenshots logs and test artifacts:
- evidence/test-runs/2026-09-17-w1-014-edge-signal-journal/SUMMARY.txt
- evidence/test-runs/2026-09-17-w1-014-edge-signal-journal/device-adapters-test.txt
- evidence/test-runs/2026-09-17-w1-014-edge-signal-journal/edge-test.txt
- evidence/test-runs/2026-09-17-w1-014-edge-signal-journal/build.txt

Negative case and side-effect evidence:
- Missing feedback never silent success (FEEDBACK_MISSING → FEEDBACK_TIMEOUT failed; no observed)
- Conflicting observe → FEEDBACK_MISMATCH failed
- Expired → COMMAND_EXPIRED rejected; stale epoch → STALE_EPOCH rejected
- Restart hydrate does not call dispatchCommand / does not auto-replay actuators
- Health always reports actuationEnabled:false

Security privacy and operational implications:
- No live hardware writes; simulationMode labels retained
- Journal may retain command envelopes locally under EDGE_DATA_DIR — synthetic IDs in tests
- No credentials added; no remotes/push

Known limitations and unresolved decisions:
- Node fsync still best-effort (same W1-007 limits)
- No cloud forward of signal phases in this slice
- No bay assignment; Standard/Enhanced only
- SIGNAL_ACTUATION_ENABLED cannot enable live actuation in W1 by design

Rollback and compatibility:
- Revert task branch commits; journal `signal_phase` lines are additive and skipped by older observation-only readers that ignore unknown kinds... actually older DurableEventLog reload ignores non-observation/forward kinds except inhibit — new code loads signal_phase. Rolling back code leaves orphan signal_phase lines harmlessly skipped by old reload (unknown kinds not in switch — wait, old code only handles specific kinds and ignores others implicitly). Compatible.

Next owner and concrete next task:
Coordinator / QA — verify failure-path evidence; decide when (if ever) to introduce gated actuation beyond SIMULATED.

Readiness stage:
**simulated**
