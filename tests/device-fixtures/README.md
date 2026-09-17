# device-fixtures

**SIMULATED** fixtures and tests for RideGuard Edge W1-003 / W1-014 (RG-007).

- `two-lane-arrival-exit.json` — L1/L2 arrival at conceptual P1/P2 plus exit feedback
- `duplicate-reads.json` — rapid RFID/LPR re-reads
- `identification-conflict.json` — RFID vs LPR disagreement (human flag)
- `missed-exit-feedback.json` — acknowledged without physical feedback → unverified/failed
- `stale-command.json` — stale epoch + expired command rejection
- `conflicting-feedback.json` — observedState != expectedState → FEEDBACK_MISMATCH / failed

All fixtures set `"simulationMode": true` and `"label": "SIMULATED"`. Synthetic data only.
