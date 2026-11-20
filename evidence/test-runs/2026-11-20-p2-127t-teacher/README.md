# P2-127t evidence (RG Teacher), 2026-11-20 CST

See `evidence/handoffs/TASK-P2-127t.md` for context.

| Files | What they cover |
|---|---|
| `baseline-*.txt` | Baseline on `c2cc4f8e`: unit 284/285 (seed-guard reporter, environment only), and live failures that existed before this task |
| `typecheck.txt`, `lint.txt`, `unit.txt` | Tip on `7142e4f3`: unit 299/299 |
| `red-against-old*.txt` | The new tests fail against the old code |
| `live*.txt`, `guardian*.txt` | Live suites on temp API + TCP PG 55493; same failure set as baseline |
| `j2b-base/` (`c2cc4f8e`), `j2b-base7142/` (`7142e4f3`) | J2B.06 FAILED, exit 1 |
| `j2b-fix/` (`79b01e0a`) | J1, J1B, J2, J2B, J5, J5R: 67/0/3/0, exit 0, J2B.06 passed |
| `migrate-*`, `seed-*` (JWTs redacted), `api-*`, `pg-*` | Throwaway DB and API setup logs |
| `ports-before.txt`, `ports-after.txt` | Port checks before and after the runs |
