# P2-131q Phase 1 baseline — plan, scaffolds, counts

Task opened 2026-12-03 20:04 America/Chicago (CST, UTC-6). Phase 1 only: plan + scaffolds + baseline counts. **Did not** execute the wave against Backend's unmerged tip `211b90bc` (held on a Security ruling).

**Product SHA:** `d3c97391c4d7667830ad3955c95dbc757e0d46b0` (Merge P2-131a4b contracts, 2026-12-03 20:03:05 CST). This is current `/workspace/rideguard` main (verified at worktree creation 20:05:17 CST and at each suite). `d3c97391` is at or after the contracted SHA (it *is* that SHA). `12fe2808` and `a826b8c1` are ancestors.

Worktree `/workspace/rideguard-wt-qa-p2131q`, branch `task/P2-131q-qa`. QA paths only.

## Plan summary

`docs/acceptance/P2-131q-PLAN.md` traces every §10.5 / §11.2 criterion and each Chandra t529u verification bullet to a case id, layer, contract oracle (file:line), expected status/code/audit/no-write, fixtures, and dependency.

Catalog totals: **71** cases — **7** runnable on current main (3 executed inside the scaffold; 4 are external baseline suites), **50** not-run awaiting a merge, **14** BLOCKED-ON-CONTRACT skips.

| Area | runnable | awaiting (not-run) | blocked (skip) | total |
|---|---:|---:|---:|---:|
| harness | 3 | 0 | 0 | 3 |
| regression-existing | 1 | 0 | 0 | 1 |
| chandra-t529u | 3 | 18 | 0 | 21 |
| §10.5 | 0 | 23 | 0 | 23 |
| §11.2 | 0 | 9 | 0 | 9 |
| BLOCKED-ON-CONTRACT | 0 | 0 | 14 | 14 |

No official3 journeys were added (would change the 138/0/5/0 baseline).

### BLOCKED-ON-CONTRACT questions (verbatim)

- **Q4 / PRD-009.1:** Whether the classroom record is the "approved method-specific confirmation" (spec 08:19). Until then PRD-009.1 stays Not met / OPEN (design R4).
- **Q-VC1:** May staff cancel a visit whose students are still `expected` because the pickup was *abandoned* (parent left, never arrived, vehicle gone)? That decides abandonment while a parent might still be on site, which is custody/policy authority nobody has granted. Fail-closed default (as contracted): not allowed. The only cancel reasons are the two server-verifiable ones. Staff must first record each student's disposition (absent, bus, walker, or the existing hold) and then cancel.
- **Q-A1 (= Q-VC2):** Question for Chandra: what is the sanctioned route (retain, a defined hold-resolution workflow, or school_admin force-close with a closed reason)?  [Related:] Sanctioned terminal path for a pickup_resolved visit in a held batch, a batch mixing cancelled and live visits, or a visit with a held student? Default: none; session stays unclosable; details names it; no force-close.
- **Q-LBL1:** Q-LBL1 (OPEN): add a label to dismissal rows? Fail-closed default: no label; RCC keeps its client-side synthetic label (apps/rcc studentLabel) and the id. No schema change.
- **Q-A2 / Q-C4:** Question for Chandra: (a) admin must record a disposition [default]; (b) inactive students auto-excluded at close with audit; (c) an "excused" disposition?  [Also:] Close-blocking rows for students later deactivated, withdrawn, or (historically) unstaffed? Default: no override and no auto-exclude; the row stays and blocks close until a disposition is recorded.
- **Q-A3:** Question for Chandra: confirm this widening of decision 15, or keep the block on reserve/commit/handoff/confirm only?  [Also:] Should driver-verification, QR validate, presentation mint/renew, and guardian-arrival also return 409 STUDENT_UNAVAILABLE? Default (written as contract): yes; nothing written; no override.
- **Q-A15:** OPEN for Chandra: if a narrower reading is wanted (for example excluding expired or invalidated reservations, or QR-validate-only with no reserve), say so; until then the fail-closed default stands.
- **Q-C10:** Q-C10 pending. Whether reverts need any of those [dual control, second actor, notification to teacher or guardian, time window, visible "reverted-from" mark] is being asked of Chandra separately.
- **audit retention:** Audit retention is untouched / undecided in this wave. Do not encode a retention period or purge rule.
- **custody:** Custody policy is untouched / out of scope (P2-131a out-of-scope includes new custody authority). Do not encode a custody rule.
- **offline policy:** Offline policy is untouched / undecided in this wave. Do not encode offline behaviour.
- **old Q1/Q2/Q4:** Old Q1/Q2/Q4 remain listed as untouched in the contract out-of-scope line (Q1/Q2/Q3 were later approved in §9; Q4 / PRD-009.1 stays OPEN as Q131q-BLK-Q4). Do not re-litigate or invent answers beyond the approved §9 table and the still-OPEN Q4.
- **QR bypass:** QR bypass is untouched / undecided in this wave. Do not encode a bypass rule.
- **delegate-without-QR:** Delegate-without-QR is untouched / undecided in this wave. Do not encode a delegate-without-QR rule.

Fail-closed defaults that the contract already ships (Q-A1/Q-A2/Q-A3/Q-A15/Q-C10/Q-VC1) are tested under the matching 10.5/11.2 cases when Backend lands; this list does not invent a different answer.

## Scaffolds

`tests/acceptance/p2-131q/`: `cases.ts`, `harness.ts` (CLOUD_DB_DRIVER=pg required; no sql.js/PGlite fallback), `fixtures.ts` (schoolDatesFromSeed), `no-write.ts`, `run.ts`, `README.md`, `tsconfig.json`. Isolated `tsc -p tests/acceptance/p2-131q/tsconfig.json` reports **0 errors in p2-131q/** files; remaining typings belong to pre-existing `helpers.ts` / `sql.js` when typechecked outside the cloud-api project (same as T01).

Scaffold run (TCP pg `:55480`, 20:14:10–20:14:10 CST): **3/0/14/54** (total 71), **exit 0**. Passed: Q131q-H-01 (non-pg refused), Q131q-H-02 (PostgreSQL 18.4 TCP guard), Q131q-REG-01 (existing session start on seed-derived 2026-12-04). 14 skipped = BLOCKED-ON-CONTRACT. 54 not-run = 50 awaiting merge + 4 external baseline suites. SUMMARY in `scaffold/console.txt`.

## Baseline counts (SHA `d3c97391`, driver pg, ceiling **0019**)

All times America/Chicago (CST, UTC-6).

| Suite | SHA | driver | ceiling | window CST | counts p/f/s/nr | exit |
|---|---|---|---|---|---|---|
| closed-port 55981 (t01 + scaffold) | d3c97391 | pg (unreachable) | n/a | 20:11:53–20:11:54 | t01 ECONNREFUSED exit 1; scaffold SETUP FAILED exit 1 (H-01 passed; H-02/REG-01 not-run as setup failed) | **1** |
| official3 `run-p2091.sh` official3, DISPLAY unset, headless | d3c97391 | TCP pg 18.4 `:55480` | 0019 | 20:12:06–20:12:48 | **138/0/5/0** (143) | **0** |
| canonical 11 files `--test-concurrency=1` | d3c97391 | TCP pg 18.4 `:55980` | 0019 (migrate.mjs) | 20:13:47–20:13:58 | **121/0/0/0** | **0** |
| p2-131q scaffold | d3c97391 | TCP pg 18.4 `:55480` | 0019 | 20:14:10 | **3/0/14/54** (71) | **0** |

official3 `teacherWeb.browser`: chrome 156.0.8078.47, `display: null`, `headless: true`. Count-derived exit. Declared skips J1.15, J4.19, J5.10, J5.11, J8.09. No BROWSER SETUP FAILED. No isolation run on `12fe2808` was required (official3 and canonical held).

## Runtime diff vs `a826b8c1` / `12fe2808`

- `database/migrations`: **no change** vs `a826b8c1` (no `0020_*` file). Ceiling remains `0019_p2_123d_session_release_recovery.sql` (confirmed by official3 apply lists and canonical `migrate.mjs` on `:55980`).
- `services/cloud-api/`, `apps/`, `infra/`, `database/`: **no file changes** vs `12fe2808`.
- `12fe2808..d3c97391` is contracts/docs/security-plan only (OpenAPI, events, fixtures, ADR/handoff, access-matrix notes, P2-131s prep). Runtime product is unchanged from the P2-126k harness merge.

## Hygiene

Demo PIDs read-only before (20:05:17 CST) and after (see demo-after.txt) and unchanged: 5432/58104, 4000/59218, 3002/59271, 3003/59270, 5173/59170, 4100/59217, 3004/59272. Throwaway 55480/55980/55981/4185/3185 free after teardown. No seed --force/--reset. p2048b and p2-045 historical jsonl churn copied into this evidence tree then `git checkout --` of the historical paths. Secret scan recorded separately. Never pushed.
