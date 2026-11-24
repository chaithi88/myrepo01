# P2-125s5: closure of Security conditions C7 and C14 (P2-120f ruling)

- Owner: RG Security. Date: 2026-11-20 CT. Target: local main `6de37649` (Backend P2-123k-a) + migration 0019 (unchanged). Control: `23f16cb2`.
- Scope: local and synthetic only. Throwaway PostgreSQL 18 on 127.0.0.1:55896, a unique `rg_sec_p2125*` DB per probe, guard log `pg-guard.jsonl`; 5432, `rideguard_cloud` and the demo were not touched.
- Evidence root: `evidence/test-runs/2026-11-20-p2-125s5-security-p2123k-a-recheck/` (called `E/` below).

## C7: P2-125s2 T6/T7/T8 flip from FINDING to PASS on pg, PGlite and sql.js, with zero pg 500s. **MET**

| Driver | 6de37649 | 23f16cb2 (control) |
|---|---|---|
| pg | 10/10 PASS. T6: forged 99 → 409 STALE_AUTHORIZATION; 0 and -5 → 422; honest 1 → 201, then handoff 200. T7: guardian stores 0. T8: 11/11 → 422, **0 × 500** | T6 forged value accepted (201). T8 **500 × 5** (1.5, 2^31, 2^53, "Infinity", "1e400"). "", true, [7] and "7" coerced and stored. REPRODUCED |
| PGlite | 10/10 PASS | REPRODUCED (coercion, forged value stored) |
| sql.js | 10/10 PASS | REPRODUCED |

The wider matrix in `tests/security/p2-125s5/p2-125s5-ar.test.mts` A3 has 23 raw-JSON cases (including -0, raw `1e400`, `-1e400`, a 400-digit literal, 1e-7, 2147483647.5, `true`, `[]`, `{}`, `null` and 100k-character strings). All give 422 with the constant message and no echo of the input, and they leave no idempotency record and no row or audit write. Raw `Infinity` is not JSON, so the parser answers 4xx. Logs: `E/fixed/p2-125s5-ar-fix6de37649-v2-*.log` and `E/fixed/p2-125s2-authz-revision-fix6de37649-*.log`. Control: `E/control/`.

## C14: recheck P2-123j now on main (NF22, NF23, AU rows) on 3 drivers plus throwaway pg. **MET**

The s4 probes were rerun unchanged on `6de37649` (`E/fixed/*-regr6de37649-*.log`):

| Item | pg | PGlite | sql.js |
|---|---|---|---|
| NF22 commit-vs-revoke races, no commit on a revoked grant, response matches state | **144 races**, 0 violations; both winners on both routes (D 37/35, P 36/36) | 32, 0 | 32, 0 |
| NF22 race writes no false revoke row (audit rows match the winner) | 0 mismatches | 0 | 0 |
| NF22b revoke-vs-reserve | 48, 0 | 16, 0 | 16, 0 |
| NF23 single live presentation, unique key_version, no live stale opaque | 24 × 12 concurrent: 1 live in every round | 6 × 12: 1 | 6 × 12: 1 |
| AU B4/A5: 10 concurrent readers (lazy expiry) give exactly one row; replay writes none (X) | PASS | PASS | PASS |
| Forced audit failure rolls back state, audit and every table (F) | PASS | PASS | PASS |
| C8: refusals and `already_committed` write no audit row (R) | PASS | PASS | PASS |
| Forbidden-key absence: exact catalog key sets, no name, contact, token, hash or note values (P) | 90 rows, 0 | 55, 0 | 43, 0 |
| C9 revoke reason readable by rcc_operator | FINDING (policy OPEN, Chandra) | same | same |

The C10 keys are present in both the p2-120f and p2-120g catalogs and are enforced by `validate-schemas.mjs` (`E/static/static-checks-s5.txt`).

## Not closed by this document
- **C9**: the revoke-reason exposure policy is still OPEN for Chandra (Q-AUD-READ).
- **C11**: PARTIAL. The party-route `release.reserve` audit still records the client-cased path studentId on pg and PGlite (`authorizationProtocolService.ts:1255-1260`). See the P2-125s5 handoff.
- **C12**: design only (AU-3 doc); not implemented.
