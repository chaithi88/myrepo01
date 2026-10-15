# TASK-P2-061s — Security re-check of P2-061 (NEW-4/5/6) + P2-061b

- **Reviewed (final, every item): main `af41ae3a788dc06cf48000828865438f1f2c679b`** (board tip after P2-061b merge `7a7ef42`; contains P2-061 merge `14dde57` / tip `545c9d1` and `4512fa1`). **P2-061b is included.**
- An earlier full pass ran on `4512fa1c178fe1894ffc8fcc0dfb37e3620a908e` (P2-061 only; same results except hold non-string staff id → `422 VALIDATION` before P2-061b). Logs kept in `evidence/test-runs/2026-10-15-p2-061s-security-recheck/at-4512fa1/`. All items were re-run on `af41ae3`.
- Branch `task/P2-061s-security-recheck`, worktree `/workspace/rideguard-wt-security-p2061s`. Evidence only; no product code, no findings edited. Not pushed.
- Synthetic/local only. No G1 claim. **RG-016 and SEC-004 are NOT closed.** `docs/security/findings/SEC-004.md` unchanged.
- pg: throwaway Postgres 18.4 on `127.0.0.1:55872`, per-file DB `rg_sec_p2061s_<uuid>`, pre-connect guard logged, torn down. **Port 5432 / `rideguard_cloud` never targeted** (no 5432 listener before or after).

## Results (all on af41ae3)
| # | Item | sql.js | PGlite | TCP pg | Verdict |
|---|---|---|---|---|---|
| 1 | NEW-4 same-version races, 12 rounds each: proposal+owner, approval+owner, approval+approval, proposal+proposal | n/a (no real concurrency) | n/a | 48/48 rounds: exactly one 2xx, other `409 STALE_VERSION`; version +1 exactly; dup audit `state_version` = 0; loser left no proposal/approval/owner/audit/outbox row | **PASS** |
| 1b | Row-count guard at write sites | — | — | — | **PASS**: `exceptionsService.ts:1580` (proposal CAS-first), `:1837` (approval CAS-first), `:2073` (owner); also `:1078` resolve and `:2544` membership |
| 2 | NEW-5 retain `responsibleStaffId` number/object/array/boolean | 422 `RESPONSIBLE_STAFF_INVALID`, nothing written | same | same | **PASS** (`dismissalService.ts:612-619`) |
| 2 | retain `responsibleStaffId: null` | 400 `RESPONSIBLE_STAFF_REQUIRED`, nothing written | same | same | PASS (no 500; null treated as omitted — see obs A) |
| 2 | retain non-string `reason`/`safeDisposition`; hold non-string `reason` | 422 `VALIDATION`, nothing written | same | same | **PASS** (`:550`, `:620-625`) |
| 2 | hold non-string `responsibleStaffId` (P2-061b) | 422 `RESPONSIBLE_STAFF_INVALID`, nothing written | same | same | **PASS** (`:540`) |
| 2 | hold non-string `safeDisposition` | 200 (field not part of hold, ignored) | same | same | PASS (no 500) |
| 3 | NEW-6 proposal+proposal+approval, 12 rounds | — | — | 0×500; one winner each round; losers 409 (`STALE_VERSION`, or `PROPOSAL_SUPERSEDED` for the approval when the new proposal committed first: 2/12 rounds); no dup audit sv | **PASS** |
| 4 | cloud-api `npm test` | 530/530 | 530/530 | not run (suite hard-codes in-process stores) | PASS |
| 4 | `tsc --noEmit` cloud-api | exit 0 | | | PASS |
| 4 | P2-058s D-1 probe re-run | — | — | items 1–4 (D-1 hold/retain, D-1 other transitions, D-2, D-3) ok; item 5 same pre-existing D-4 edge as P2-058s (obs B); item 6 roles/seed ok | **PASS** (D-1) |
| 4 | Migrations / seed / roles | — | — | — | P2-061/061b add no migration. Since 9d518a9 the only one is `0016_p2_059c_visit_party.sql` (P2-059c): CREATE ... IF NOT EXISTS only, additive. `seed.ts`, `auth/roles.ts` unchanged |

Probe output: `probe-p2061s-{sqljs,pglite,pg}.log`, `probe-p2058s-d1-regress-pg.log`, `npm-test-*.log`, `tsc-cloud-api.log`, `pg-guard.jsonl`, `pg-teardown.log`. (The probe's own NEW-6 strict check flags the 2 `PROPOSAL_SUPERSEDED` rounds; that is stricter than the item criterion.)

## Observations (new, low/info)
- A (info): retain with `responsibleStaffId: null` → 400 `RESPONSIBLE_STAFF_REQUIRED`, not 422 `RESPONSIBLE_STAFF_INVALID`. Safe (no write); flag only if the contract wants 422.
- B (low, pre-existing from P2-058s, pg only): hold/retain accept the upper-case or trailing-space form of a valid staff uuid and store the canonical id. Not a bypass; unchanged.
- C (info): NEW-6 approval loser can get 409 `PROPOSAL_SUPERSEDED` instead of `STALE_VERSION`. Both 409, nothing written.

## Still open
- obs d: custody wording typed into free-text reasons is still stored.
- Minor notes: detached async job keeps tx scope after commit; pg-only `VISIT_ALREADY_BATCHED` race can 500; lock does not check disassociation; plain resolve not audited.
- Chandra decisions: rules were handled in P2-059 (not re-reviewed here); anything not encoded there remains open with Chandra.
- **RG-016 NOT closed. SEC-004 NOT closed.**
