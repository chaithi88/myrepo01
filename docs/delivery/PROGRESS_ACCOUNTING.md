# Progress accounting (corrected)

Do **not** estimate overall product completion by counting unequal backlog rows.

## Layers (report separately)

| Layer | Meaning | Current (2026-09-17 CT, tip see git) |
|-------|---------|--------------------------------------|
| Requirements specified | PRD/INV/specs captured | M0–M1 Standard largely specified; Enhanced/M2+ specified in package |
| Code implemented (local) | Runnable synthetic software | Domain, cloud-api (sql.js), edge sim+forwarder, RCC Live, teacher-web Standard |
| Integration tested (SIMULATED) | Recorded suites against real local API/simulators | W1-010 priority acceptance 8 + sim 4; cloud-api 24; edge 27; rcc 14; etc. |
| Release gates passed | Named G0–G5 evidence | **G0 partial**; **G1 not claimed** |

## G1 claim rule

Claim G1 only when documented acceptance criteria in specs/13 + catalog T01–T16 (and agreed scope) are satisfied with evidence, or an explicit approved scope change is recorded.

## Active wave (post user 2026-09-17 instruction)

| Task | Owner | Focus |
|------|-------|-------|
| W1-016 | RG QA | Expanded G1 evidence: hold HTTP, partial pickup, app journeys, reconnect |
| W1-014 | RG Edge | Signal journal + simulated feedback (no live actuation) |
| W1-017 | RG Backend | Live freshness (SSE/WS/or improved poll) |
| W1-018 | RG Teacher | Hold/retain UI; retained ≠ collected |
| W1-019 | RG DevOps | Disposable Postgres in agent workspace if possible; CI/sim env |
| W1-020 | RG Security | Threat model + dependency vulnerability review |

Already done this milestone wave: W1-001…015 (except expanded QA), brand/logo, W1-012 APIs, W1-015 RCC polish.
