# P2-127u evidence (RG Teacher), 2026-11-20 CST

See `evidence/handoffs/TASK-P2-127u.md` for the full write-up.

| Files | What |
|---|---|
| `base-*` | Baseline on `b1fca214`: 9/6 and 16/5 |
| `r1-*` | Intermediate run; exposed the `authorizationRevision` server gap |
| `r2-*` | Intermediate run: 15/15 and 22/22 |
| `final-*` | Final run on `cfb4b45d`: 15/15 and 22/22, exit 0 |
| `typecheck.txt`, `lint.txt` | Typecheck and lint |
| `unit.txt` | Unit tests, 302/302 |
| `baseline-unit.txt` | Baseline unit tests, 299/299 |
| `guard-failloud.txt` | Unset, demo-port and unreachable-API cases, all exit 1 |
| `qa-regression*` | QA `run-p2091.sh` on J1B, J2B and J6: 30/0/0/0 |
| `live.sh.txt` | Runner script: throwaway PG on 55494, APIs on 4511/4512 |
