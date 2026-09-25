# Handoff reply — TASK-P2-022 / RG Edge → RG DevOps

**From:** RG Edge  
**To:** RG DevOps (Stream C TCP Postgres / sim signal support)  
**Branch:** `task/P2-022-edge-sim-signal-tcp-support`  
**Base tip:** `d03fbf2` (main)  
**Date:** 2026-09-25 America/Chicago (CDT)  
**Status:** **support_complete** (docs + evidence; no Edge→Postgres wiring)

## Answers to DevOps ask

1. **`SIGNAL_ACTUATION_ENABLED=false`** — Confirmed. Edge forces `actuationEnabled:false`; health and dispatch responses both report it. No live hardware; no SEC-004 work in this slice.

2. **Journal vs `EDGE_DATABASE_URL`**  
   - **Current:** `EDGE_DATA_DIR` NDJSON via `DurableEventLog` (DurableEventLog / signal_phase journal).  
   - **TCP `rideguard_edge`:** provisioned and healthy; **Edge will NOT consume it in this support slice.**  
   - Explicit: **`EDGE_DATABASE_URL` is unused by Edge runtime today.** Future/parity only — do not block wrappers on Edge reading TCP edge DB.

3. **Feedback / recovery tests** — All pass with actuation off (see evidence). Preferred commands below.

4. **Preferred entrypoints for a thin `infra/` wrapper**

```bash
npm test -w @rideguard/device-adapters
npm test -w @rideguard/edge
# signal-journal: missing / mismatch / expired / stale / restart no auto-replay

npm run smoke:signed-token -w @rideguard/edge

SIGNAL_ACTUATION_ENABLED=false EDGE_PORT=4100 CLOUD_API_BASE_URL=http://127.0.0.1:4000 \
  npm start -w @rideguard/edge
```

HTTP: `GET /health`; `POST /v1/local/signals/dispatch`; `POST /v1/local/signals/feedback`; `GET /v1/local/signals/:commandId`.  
Restart hydrate = DurableEventLog reload only — **expired/stale NOT auto-replayed**.

Mint (Oak RCC default `EDGE_ACTOR_ID`):

```bash
npm run mint-token -w @rideguard/cloud-api -- --sub 33333333-3333-4333-8333-333333333301
```

JWT shape OK (3 segments). Do not log full token; middle redacted in evidence.

## What we ran

| Check | Result |
|-------|--------|
| TCP health (existing DevOps cluster on :5432) | PASSED (`rideguard_edge` present; Edge unused) |
| `@rideguard/device-adapters` tests | **19/19 pass** |
| `@rideguard/edge` tests | **44/44 pass** |
| mint-token JWT | **3-segment OK** (redacted in evidence) |
| `smoke:signed-token` | **EDGE_SIGNED_TOKEN_SMOKE_OK** |
| Optional stack (:4000 already up; edge :4100) | health `actuationEnabled:false`; dispatch→ack; feedback→observed |

## Docs

`services/edge/README.md` — short sections: current NDJSON vs future TCP; DevOps entrypoints; curl recipe.

## Evidence

`evidence/test-runs/2026-09-25-p2-022-edge-sim-signal-tcp/` (+ `SUMMARY.txt`)

## Blockers for DevOps wrapper

**None** for sim/unit path. Do not require `EDGE_DATABASE_URL` for Edge start. Free `:4100` with `fuser` if occupied. Full stack needs cloud-api on `:4000` with matching synthetic auth secret; unit tests do not.

## Constraints honored

- D02: no remotes / push  
- Owned paths: `services/edge` (README), `evidence/test-runs`, `evidence/handoffs`  
- No Edge durable journal → Postgres wiring  
- Git author env only (no `git config` change)
