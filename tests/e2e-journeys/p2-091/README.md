# TASK-P2-091: end-to-end journey harness (QA-owned)

Drives the **real HTTP cloud-api** (`AUTH_MODE=signed-synthetic`, `CLOUD_DB_DRIVER=pg`) on a **throwaway TCP
PostgreSQL 18.4** (embedded-postgres binaries, `tests/acceptance/p2-085/throwaway-pg.sh`, 127.0.0.1:55480), plus the
real Teacher web (`next dev` on :3185) driven by Playwright + Chrome (headless by default) for J1B and J2B. NEXT_PUBLIC_RIDEGUARD_DEMO_HELPERS is never set. Synthetic data only.

## One command
```
bash tests/e2e-journeys/p2-091/run-p2091.sh <sha> [journeys-csv] [evidence-dir]
# official run: bash tests/e2e-journeys/p2-091/run-p2091.sh <tip-sha> "" evidence/test-runs/<date>-p2-091-official
# equivalent: ... run-p2091.sh <tip-sha> official3 <evidence-dir>  (official / official3 / all / '' all select the full suite; unknown ids fail the run)
```
The script makes a detached scratch worktree of `<sha>` (from `/workspace/rideguard`), copies this harness in, runs
`npm ci` (records + falls back to `npm install` with the lockfile reverted only if npm reports EUSAGE),
`infra/tcp-postgres` `npm ci --ignore-scripts` + `hydrate-symlinks.js` (fails loudly if missing or postgres exits
127), builds `@rideguard/domain`, starts the throwaway PG, records demo PIDs, runs `selftest.ts` then `main.ts`,
writes evidence, and **always** tears down (API/teacher-web in the scratch tree, PG cluster, scratch worktree),
then re-checks demo PIDs. Exit is derived from results.json counts: 0 only when failed=0, not-run=0, total>0, and every skip is in the declared Chandra allowlist; 1 if any failed / not-run / unexpected skip or failed self-tests; 2 setup failure or empty totals; 3 demo PIDs changed.

## Hard rules built in
- Demo ports 5432/4000/3002/3003/5173 and DB `rideguard_cloud` are refused everywhere; QA ports: api 4185, teacher 3185
  (3186/3187/5185 reserved, unused).
- **Fail loud, no fallback:** PG unreachable means SETUP FAILED and every step is not-run (no sql.js/PGlite).
- **Migrations only via the real `infra/tcp-postgres/migrate.mjs`** on a freshly created DB, with strict checks: a non-zero
  exit, any "already exists"/"duplicate" skip, schema.sql not applied, or any `0002+` file missing means SETUP FAILED.
  Log: `logs/migrate.txt`.
- **One fresh DB per journey** (`rg_qa_p2091_<journey>_<ts>`: created, migrated, seeded, dropped). Nothing is shared
  between suites (the live suites all use seeded Jordan). Recorded in `results.json` under `dbIsolation`.
- Statuses: `passed | failed | skipped | not-run` only. A run with any `failed`, any `not-run`, a skip outside the declared Chandra allowlist (J1.15, J4.19, J5.10, J5.11, J8.09), or zero selected steps (unknown / empty journey filter such as a typo) exits non-zero.
- **Evidence logs are `.txt`** (root `.gitignore` has `*.log`). Before committing evidence: `evidence-check.sh scan <dir>` must be CLEAN; `git add <dir>`; `evidence-check.sh git <dir>` must say MATCH.

## Layout
| path | role |
|---|---|
| `run-p2091.sh` | single entry point (above) |
| `main.ts` | runs journeys; writes `results.json`, `SUMMARY.md`, `http-bodies.jsonl`, `logs/`, `screens/` |
| `selftest.ts` | F1a/F1b/F2 fail-loud (closed port 55499); M1–M5 migration strictness/idempotency/abort |
| `classification.json` | failed step → harness bug / product finding + owner |
| `lib/pgdb.ts`, `lib/migrate.ts` | DB create, strict migrate.mjs wrapper, seed (pg) |
| `lib/stack.ts`, `lib/teacher-web.ts` | cloud-api on :4185; Teacher web on :3185 |
| `lib/teacher-ui-selectors.ts` | the ONLY module that knows Teacher UI structure |
| `lib/common.ts`, `lib/runner.ts`, `lib/http.ts` | synthetic actors and IDs, HTTP + JSONL body log, step runner |
| `journeys/j1*.ts … j8*.ts` | J1 (API), J1B (browser: guardian panel + split ready-card), J2/J2S, J2B (browser: delegate token typed by operator, field empty then exactly the token, validate/reserve/commit, split ready-card), J3, J4, J4D (lockBatch on disassociated visit), J5/J5R, J6, J7 (stageBatch without / with empty studentIds must be 422 VALIDATION per P2-097g 11e0899), J8 (P2-101: delegation-route IDEMPOTENCY_KEY_REUSE on reserve + commit, cross-reservation commit-key invariant, VISIT_PARTY_CONFLICT with pending and committed guardian reservation) |
| `evidence-check.sh scan\|git <dir>` | secret scan (JWT/Bearer/conn-string password/password=/PG pw/pres_ tokens/claim+opaque token values/*.log) and, after `git add`, no ignored/untracked entries + disk list == `git ls-files` |
| `p2035/` | `run-p2035.sh apps-up\|run <sqljs\|pglite\|pg>\|apps-down`: runs `tests/e2e/specs/p2-035-delegate-journey.spec.ts` on a fresh store per driver (ports 4185/3185/3186/3187/5185) |

## P2-101 (NF-9/10/11) fixture order
A driver verification counts only if it is on the visit, names the committed party and was recorded at/after that party
(TASK-P2-101 NF-10; documented in the contract by P2-097h). Seeded verifications predate any party, so every journey that
hands off records the verification through the product endpoint (API `POST /v1/visits/{v}/driver-verifications`, or the
Teacher verifier panel's "Record driver verification" in J2B / p2-035) **after** the commit: commit -> verify -> handoff.
No DB fixture touches `driver_verification` any more (J1/J1B only READ the seeded row id). Refusals asserted:
J1.05 / J1.05S / J1B.07 / J2B.05 (only the pre-party seeded verification -> 403 DRIVER_VERIFICATION_REQUIRED),
J8 (NF-9, NF-11). J8.09 (wrong-party verification) is skipped: only reachable through the Q3 replace path (OPEN for Chandra).
J2.06R / J2S.06R (P2-126h): `POST /v1/visits/{visitId}/driver-verifications` with a wrong `authorizationRevision`
(not the matched delegate grant's current `authorization_revision`) -> 409 `STALE_AUTHORIZATION`, 0 new
`driver_verification` rows, and the `student_dismissal` row unchanged (refuse-only; no DB fixture mutation).
Oracle: ADR-013 (`docs/architecture/DECISIONS.md:181`) and P2-120f (`ecca0663`, OpenAPI `recordDriverVerification`).
This supersedes the earlier TASK-P2-101 NF-10 / P2-091s expectation that the wrong-revision write returned 201
and a later handoff naming that row returned 403 `DRIVER_VERIFICATION_REQUIRED`. Downstream J2 / J2S handoff
oracles after a correct-revision verification are unchanged.

## Oracles
Specs 01–09, 13 and 14; `packages/contracts/openapi/openapi.yaml`; proposals and decisions; P2-097 contract docs;
P2-093/P2-093b/P2-093c handoffs; P2-099 handoff. Each step cites its oracle in `results.json`. Nothing is copied from the implementation.
Open questions are `skipped` with the reason: Q-C, OPEN-RETAIN-HELD, OPEN-A.

## Ad hoc
```
export RG_QA_PG_ROOT=/tmp/rg-qa-p2091-pg RG_QA_PG_USER=rg_qa_p2091
bash tests/acceptance/p2-085/throwaway-pg.sh start && eval "$(bash tests/acceptance/p2-085/throwaway-pg.sh env)"
node --import tsx tests/e2e-journeys/p2-091/main.ts --sha $(git rev-parse --short HEAD) --out /tmp/p2091/x --journeys J1B
bash tests/acceptance/p2-085/throwaway-pg.sh stop
```
Chrome is **headless by default**. There is no hardcoded `DISPLAY=:12`. Headed mode is opt-in:
`RG_QA_HEADED=1` plus a live `DISPLAY` or `P2091_DISPLAY` (X socket must exist; `xdpyinfo` is checked when installed).
A stale `DISPLAY` in the environment is ignored in the default headless path.

**Exit codes are derived from counts**, not only the runner's raw exit: 0 only when `failed=0`, `not-run=0`, and every
`skipped` ID is in the declared Chandra allowlist (J1.15, J4.19, J5.10, J5.11, J8.09). Any failure, any not-run
(including browser-setup failure that leaves steps not-run), or an unexpected skip exits non-zero (1). Global setup
failure (PG unreachable / API not pg) stays 2. A `SUMMARY passed=… failed=… skipped=… not-run=…` line is always printed.
The QA control hook `P2091_QA_FORCE_NOT_RUN=<stepId>` injects a not-run (and therefore a non-zero exit) without changing oracles.
