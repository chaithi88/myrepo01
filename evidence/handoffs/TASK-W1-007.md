# Engineering handoff

Task ID and requirement IDs:
TASK-W1-007 / RG-007 follow-on (Edge durable event store + observation forwarder + Fastify host). Note: Coordinator task-id hygiene — this is W1-007 (durable ingest), not W1-005 (Design ParentView).

Author and reviewer:
Author: RG Edge (Grok Bot executor). Reviewer: Coordinator / human review pending.

Repository branch and commit:
Branch: `task/W1-007-edge-durable-ingest` (local worktree `/workspace/rideguard-wt-edge`). No remotes/push. Implementation commit: `5a2577d1210f9b2fa3d36aaa72ff0127060c0657`. Evidence commit: `5e7e0c851e517ebd04c5c0c26f4fc4f063345e64`. Branch tip: `4e8256e53029d1bd300d63513039262f56041c30`.

Specification and contract revisions read:
- services/edge/DURABLE_EVENT_STORE.md (design note already on branch / main lineage)
- AGENTS.md; Backend cloud-api README (Fastify; Nest deferred)
- packages/contracts/commands/observation.schema.json (read only)
- services/cloud-api visitService.ingestObservation + POST /v1/observations (read only)
- services/cloud-api/src/db/ids.ts seed IDs (Oakridge / userOakRcc)
- docs/source-package/templates/HANDOFF.md
- Prior handoff TASK-W1-003.md

What is implemented:
First SIMULATED slice of durable edge ingest:
1. **EventLogPort** shared by `InMemoryEventLog` and `DurableEventLog`.
2. **DurableEventLog** — append-only NDJSON journal under `EDGE_DATA_DIR` (default `services/edge/data/`), sync append + `fsync` best-effort persist-before-ack; in-memory index reload on boot; `diskPressure()` / inhibit critical accepts when journal bytes or pending-forward queue exceed limits; `forward_result` journal records for cloud ack; corrupt trailing lines skipped on reload.
3. **ObservationForwarder** — map NormalizedObservation → ObservationIngestBody (+ sessionId in body); POST cloud-api `/v1/observations` with Idempotency-Key, Bearer, X-School-Id, **X-Session-Id** (W1-006); also **forwardBatch** → `POST /v1/observations/batch`; treat 202 duplicate receipts as success; associationConflict / autoAuthorize:false surfaced; retry/backoff on network errors without clearing pending (no false cloud ack / no adapter double-ack).
4. **Fastify** edge HTTP host (Nest intentionally not introduced — matches cloud-api / Backend README; older “Nest host” wording superseded): `GET /health` (storage/inhibit, simulationMode:true), `POST /v1/local/observations` (pipeline → durable log → optional forward).
5. Tests for durable restart, inhibit, forwarder success/duplicate/failure, HTTP inject, and in-process cloud-api inject.
Signal controller remains simulated as W1-003; domain transition rules not forked; no auto-actuation of expired/stale commands on restart (signal phases not replayed to actuators in this slice).

Files changed:
- services/edge/src/event-log.ts (port + InMemory)
- services/edge/src/durable-event-log.ts (new)
- services/edge/src/observation-forwarder.ts (new)
- services/edge/src/http-server.ts (new)
- services/edge/src/config.ts (new)
- services/edge/src/main.ts (new)
- services/edge/src/observation-pipeline.ts, edge-host.ts, index.ts (wire port)
- services/edge/test/*.test.ts (new)
- services/edge/package.json, README.md
- package.json (start:edge), package-lock.json, .gitignore (edge data/), .env.example (edge vars)
- evidence/test-runs/2026-09-17-w1-007-edge-durable-ingest/*
- evidence/handoffs/TASK-W1-007.md

Interfaces and migrations:
- No database/ migrations; no packages/contracts or packages/domain edits.
- Edge-owned EventLogPort / journal record shapes (not shared OpenAPI).
- SQLite mirror deferred — journal + in-memory index for this slice (per design note preference).
- Cloud observation body unchanged: sessionId, deviceId, deviceSequence, observedAt, laneId, observationType, credentialRef?, plateNormalized?

How to run:
```bash
cd /workspace/rideguard-wt-edge
npm install
npm run build -w @rideguard/domain
npm run build -w @rideguard/device-adapters
npm run build -w @rideguard/edge
npm run test -w @rideguard/device-adapters
npm run test -w @rideguard/edge
# optional: EDGE_SESSION_ID=<uuid> npm start -w @rideguard/edge
```

Exact verification commands:
```bash
npm run test -w @rideguard/device-adapters
npm run test -w @rideguard/edge
```

Observed pass fail blocked or not run results:
- `npm run test -w @rideguard/device-adapters`: PASS — 15/15 (CT 2026-09-17)
- `npm run test -w @rideguard/edge`: PASS — 26/26 (fixtures + durable/forwarder/http/cloud inject)
- Live hardware / bench crash-recovery / field: NOT RUN (SIMULATED)
- RCC streams: NOT IMPLEMENTED
- Nest edge host: NOT INTRODUCED (Fastify used instead)

Screenshots logs and test artifacts:
- evidence/test-runs/2026-09-17-w1-007-edge-durable-ingest/SUMMARY.txt
- evidence/test-runs/2026-09-17-w1-007-edge-durable-ingest/device-adapters-test.txt
- evidence/test-runs/2026-09-17-w1-007-edge-durable-ingest/edge-test.txt
- evidence/test-runs/2026-09-17-w1-007-edge-durable-ingest/edge-unit-test.txt

Negative case and side-effect evidence:
- Journal over max / queue over limit → StorageInhibitError / HTTP 503 CRITICAL_STORAGE_INHIBIT; health shows inhibitCritical
- Duplicate (deviceId, deviceSequence) after restart → still duplicate-safe
- Cloud 202 duplicate:true → forward success; pending cleared
- Network failures → retries then fail; pending remains (no false cloud ack)
- Local duplicate path does not re-forward
- Plate/tag not treated as authorization; signal timeouts never auto-green (unchanged W1-003)

Security privacy and operational implications:
- Synthetic Oakridge seed defaults only; SIMULATED labels throughout.
- Bearer is synthetic app_user_id (local cloud-api auth), not OIDC.
- fsync is best-effort in Node — document limits in README / design note; not power-loss certified.
- Journal may contain credentialRef/plateNormalized synthetic evidence — keep EDGE_DATA_DIR local/gitignored.

Known limitations and unresolved decisions:
- No SQLite/Postgres mirror yet; outbox is journal forward_result + pending set.
- Signal command phases not yet persisted in durable journal (observations + forward_result + inhibit only).
- EDGE_SESSION_ID must be configured for live forward (empty disables forwarder).
- Contract gaps: none blocking this slice; Architect lease if edge-local envelope fields need to enter shared OpenAPI.
- Open design Qs remain: SQLite-vs-Postgres timing (L01), migration ownership for future edge tables.

Rollback and compatibility:
- Revert W1-007 commits on branch; InMemory path and W1-003 fixtures remain.
- Additive Fastify dependency on @rideguard/edge; no cloud-api source edits.

Next owner and concrete next task:
- Next owner: **Coordinator / Backend** — confirm any contract gaps for edge→cloud observation envelope; session bootstrap for edge operators.
- Follow-on Edge: persist signal phases in journal (still no auto-actuate expired), SQLite mirror optional, RCC streams later.
- Do not push (no remote).

Readiness stage:
**simulated** — not bench-tested, not field-tested, not approved for any environment. Not hardware verified. Not commissioned.
