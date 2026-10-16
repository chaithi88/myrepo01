# TASK-P2-081s — Security re-check of F-1 fix (P2-081)

- **Reviewed main:** `b4fc7d123bae66709b2fa4d88566458c7e41523b` (contains Backend `359459e` via merge `7893323`). Branch `task/P2-081s-security-recheck`, evidence only, not pushed.
- Synthetic/local only. No G1. No product code, findings or SEC-004.md changed. **RG-016 and SEC-004 are NOT closed.** Demo 5432/`rideguard_cloud` untouched (no pg used).

## Results
| # | Item | sql.js | PGlite | Result |
|---|---|---|---|---|
| 1a | Restricted after arrival → reserve 409 VISIT_MISMATCH, no write | ✔ | ✔ | PASS |
| 1b | Restricted between reserve and commit → commit 409, no write | ✔ | ✔ | PASS |
| 1c | Expired → reserve/commit 409, no write | ✔ | ✔ | PASS |
| 1d | Unlinked → reserve/commit 409, no write | ✔ | ✔ | PASS |
| 1e | Error body identical in shape/code/message to unknown-guardian case; no restriction detail | ✔ | ✔ | PASS |
| 1f | Eligible control 200/200; restriction lifted → 200 (no sticky state); two rels one restricted → 409 | ✔ | ✔ | PASS |
| 2 | Other family-match paths | — | — | **c2 residual (see N-1)**; GET list and POST arrival use same helper (PASS) |
| 3a | P2-079s probe re-run (C1–C7; C1b now 409 instead of 200) | 19/19 | 19/19 | PASS |
| 3b | cloud-api npm test | 671/671 | 671/671 | PASS |
| 3c | Teacher web test + tsc; cloud-api tsc | 99/99, 0, 0 | | PASS |
| 3d | Migrations | none changed | | PASS (additive N/A) |
| 4 | F-2 (QR overwrite keeps actor_role/source) | unchanged | unchanged | OPEN, parked on Q3 |

## New / residual findings (code)
- **N-1 (medium, custody — residual of F-1 class):** family match (c2) for a delegate `visit_party` row still checks the delegation **creator** with `guardianActiveForStudent` (interval only, ignores `restriction_ref`; `services/cloud-api/src/services/authorizationProtocolService.ts:141-155`, used at `:200`). Probe: creator restricted after QR validate → reserve 200 and commit 200 on both drivers. Backend's handoff flagged this as out of scope. Suggested fix: use `guardianEligibility(...) === 'eligible'` at :200 too (product/Chandra may need to confirm whether a restricted creator's delegations should be voided — fold into Q2).
- **N-2 (low/info):** `guardianActiveForStudent` uses `db.get` (one arbitrary row) when a guardian has multiple relationship rows; only affects c2 after the c1 change.
- **Info:** whitespace-only `restriction_ref` is treated as unrestricted (`guardianService.ts` isRestrictedRef) — matches the Q2 predicate; noted.

## Open list
**Code defects:** N-1 (medium), N-2 (low), F-2 (low, parked Q3); prior latent notes unchanged (detached async txScope, pg-only VISIT_ALREADY_BATCHED 500, lock lacks disassociation check, plain resolve not audited, obs d free-text custody wording, D-4/item5 uuid canonicalisation strictness).
**Chandra decisions:** Q1–Q4 (Option A) open; earlier: owner-eligible roles, Enhanced reservation visitId requirement, owner change on resolved/closed, hold/retain reason length cap, former-owner approving later proposal.
**Not closed:** RG-016, SEC-004.
