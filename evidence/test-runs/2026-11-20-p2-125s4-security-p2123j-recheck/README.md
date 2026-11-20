# P2-125s4 — Security independent recheck of Backend P2-123j (local main 23f16cb2)
Recorded 2026-11-20 03:55:08 CST. Branch task/P2-125s4-security-p2123j-recheck (worktree /workspace/rideguard-wt-security-p2125s4, created from 23f16cb2).
Control: 86c7b76f (detached worktree ...-control; merge first parent c2cc4f8e has identical runtime). Scratch mutant worktree ...-mutant (detached 23f16cb2, restored clean, 0 changes).
Note: BATCH-SUMMARY "target=" shows the branch head (bb4a13c8..c9aa32fb); those commits add only tests/evidence — product code == 23f16cb2.
TCP pg: throwaway embedded PostgreSQL 18.4 on 127.0.0.1:55895 (/tmp/pg-p2125s4-r), never 5432/rideguard_cloud/demo; guard log pg-guard.jsonl; torn down 03:54:20 CST, port closed, source manifest UNCHANGED, 0 rg_ DBs left.
pg-server.log: 0 x 40P01. ERROR lines are expected: forced-failure triggers (24), unique violations from races/0019 probe B, NF-19 22P02 (97), and 300 x 'relation "release_commit" does not exist' from an UNUSED informational query in the s4 NF-22 probe (caught, value discarded — probe hygiene only; no effect on verdicts).
Harness incident: first regression pg legs (03:30-03:37 CST) INVALID-harness (inherited RG_QA_PG_DB_PREFIX tripped root probe-db name guard, fail-loud before tests); 13 orphan throwaway DBs dropped; rerun as *-pgR-pg.log. Earlier control audit run INVALID-harness (catalog path) — rerun.

## Results
| Item | Evidence | Result |
|---|---|---|
| 1 NF-22 revoke vs commit (pg 144 races D+P, delay sweep both sides; NF22b revoke vs reserve 48) | fixed/, control/ p2-125s4-nf22 | fixed: revoke-wins 37/41, commit-wins 35/31, 66/66 commit-wins answered already_committed, 0 lost updates, 0 violations, audit matches winner; PGlite/sql.js PASS. control: 9 lost-update responses (revoke 200 revocationStatus=confirmed while grant ended consumed), 56 commit-wins -> 409 VERSION_CONFLICT, no audit = REPRODUCED-GAP |
| 2 NF-23 concurrent mint (pg 24x12) | p2-125s4-nf23 | fixed live=1 every round, 0 dup key_version; control live up to 12, dup key_version 24/24 = REPRODUCED-GAP; PGlite/sql.js PASS |
| 3 Audit AU-1/AU-2 | p2-125s4-audit, static-checks.txt | same-tx (forced insert/commit failure -> 500, 0 state/audit change, 6 events), exactly-one-row (X1-X6), 0 refusal audits, exact key sets, widened forbidden keys absent, no marker values; canonical ids; reason trimmed/verbatim, 500 ok/501 422. Control REPRODUCED-GAP. Retention/purge ABSENT. C9 (RCC reads free-text reason), C10, C12, C13 OPEN; C11 met-by-refusal |
| 4 Oracles p2-107/p2-104 | oracles/ORACLE-VERDICT.md | NOT weakened; M1/M2/M3/M5 killed; M4 killed on pg only |
| 5 Regression 3 drivers | REGRESSION-SUMMARY.md | NF-14, NF-18 oracle, NF-20 races+delegate+lockstress 180, NF-21, samekey, P2-123e, recheck: all PASS x3; E1-E18 PASS x3 (E2/E14 adapted strictly, control reproduces); OBS-9 E7 finding pre-existing |
| 5 Suites | suites/SUITES-SUMMARY.md | cloud-api 1504/1495/8 fail x2 drivers; the 8 = SESSION_DATE_ACTIVE (p2-042b x6, p2-042g x2), identical on control 86c7b76f; rcc p2044 (same root) + teacher-web live tests pre-existing |
| 6 Migration 0019 | migration/ | unchanged (sha fda1e2f1712d), no new migrations; probe A/B all PASS (pre-check finds dups, apply fails atomically, remediation then apply OK) |
| 7 NF-19/NF-24/OBS-10 | REGRESSION-SUMMARY.md | unchanged (NF-19 85 + 11 5xx, 0 writes; NF-24 same classes; OBS-10 harmless). Improvement: delegations-revoke same-key 5xx 10 -> 0 |
