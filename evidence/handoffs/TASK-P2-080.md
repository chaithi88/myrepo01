# TASK-P2-080 — QA verify Option A guardian arrival

- Owner: RG QA. Next owner: Coordinator.
- Tip tested: `ff6dec7061aff80ea50b868fdef00fdf5c01ff9b`. Branch `task/P2-080-qa-guardian-arrival`, worktree `/workspace/rideguard-wt-qa-p2080`. Local commit only, not pushed.
- Read: TASK-P2-076, 076b, 077, 077b, 078.
- Files added: `tests/acceptance/p2-080/guardian-arrival-qa.test.ts` (independent oracle, contract-derived), `evidence/test-runs/2026-10-15-p2-080/**`, this handoff. No product code.
- Results: see `evidence/test-runs/2026-10-15-p2-080/SUMMARY.md` and `COMMANDS.md`. All passed: cloud-api 655/655 sql.js and PGlite; QA oracle 7/7 per driver; teacher-web unit 99/99; Teacher live integration 9/9 and browser confirm flow on isolated :4180/:3180. TCP pg not-run.
- Defects: none. One harness lesson (rebind dismissal to the fresh visit).
- Constraints: demo :5432/:4000/:3002/:3003/:5173/rideguard_cloud untouched (same PIDs). Demo lacks 0017, so fail-closed list there is expected. No seed --force/--reset; userOakRcc not elevated.
- Open: RG-016 OPEN, SEC-004 OPEN; ADR-012 Q1–Q4 open (Q2 restriction meaning, Q3 QR overwrite).
