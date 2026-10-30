# P2-108d: targeted delta QA (P2-095d parent-web + P2-110 backend) on main 66775d3

- Branch `task/P2-108d-delta` in `/workspace/rideguard-wt-qa-p2108q`. Local commits only (no push, no merge to main, no history rewrite; 96d1052 untouched).
- Target: started on main **d8a7a17**, then retargeted at 2:11 PM CT to main **66775d3** (= d8a7a17 + Backend P2-110).
  - `git merge-base --is-ancestor d8a7a17 66775d3` → yes.
  - 66775d3 was merged into the branch as a normal merge commit **f4591ec** (`--no-ff`).
  - The branch's product paths (apps, services, packages, infra) are identical to 66775d3; see `setup/retarget-66775d3.txt`.
- package-lock.json is unchanged between d8a7a17 and 66775d3, so npm ci was not re-run (the d8a7a17 npm ci, 14:07:44–14:07:59 CT, stands).
- Prebuilds on 66775d3 (domain, api-client, device-adapters, ui, cloud-api): all rc=0, 14:11:29–14:11:42 CT. See `setup/builds.txt`.
- DB for every pg item: real TCP Postgres 18.4 from `tests/acceptance/p2-085/throwaway-pg.sh`.
  - 127.0.0.1:55580, user rg_qa_p2108d, root /tmp/rg-qa-p2108d-pg; started 14:12:05 CT.
  - Each item gets a fresh DB migrated by `infra/tcp-postgres/migrate.mjs` (`tests/acceptance/p2-108/make-migrated-db.ts`).
  - Fail-loud: /health persistence=pg is asserted; there is no sql.js/PGlite fallback.
  - `run-p2091.sh` owns its own PG on 55480.
- AUTH_MODE=signed-synthetic, QA ports only (4185, 3186; run-p2091 uses 4185 and 3185). Synthetic data only. No seed `--force`/`--reset`.
- Demo PIDs: 5432=38233, 4000=40516, 5173=40465, 3002=40548, 3003=40558.
  - Unchanged from before (14:07:44 CT) to after (14:22:49 CT); see `demo-pids-before.txt` and `demo-pids-after.txt`.

## Per-item results (passed / failed / skipped / not-run)

| # | Item | Commit | DB | Passed | Failed | Skipped | Not-run | Baseline / delta |
|---|------|--------|----|--------|--------|---------|---------|------------------|
| 1 | parent-web / parent-mobile / delegate-web suites | **66775d3** | n/a | 79 / 20 / 53 | 0 | 0 | 0 | 73/20/53 → +6 parent-web = `apps/parent-web/test/delegationCreateReplay.test.ts` (P2-095d, 6 it()) |
| 1 | same suites (pre-retarget, kept as evidence) | d8a7a17 | n/a | 79 / 20 / 53 | 0 | 0 | 0 | same delta (`item1-suites-d8a7a17/`) |
| 2 | Delegation journey with same-key replay (real HTTP) | **66775d3** | pg 55580 `rg_qa_p2108_d_j_*` | 10 | 0 | 0 | 0 | new QA test |
| 3 | Browser: parent-web 3186 → API 4185 → pg, Chrome :12 | **66775d3** | pg 55580 `rg_qa_p2108_d_ui_*` | 13 | 0 | 0 | 0 | + 1 FINDING (wording, below) |
| 4 | Journeys J3,J4 (`run-p2091.sh 66775d3 "J3,J4"`) | **66775d3** | pg 55480 (runner) | 28 | 0 | 1 (J4.19, unchanged) | 0 | J4D not added: it is not on the delegate path |
| 4+ | Supplementary J2,J2S (delegate path, since P2-110 changed createDelegation) | **66775d3** | pg 55480 (runner) | 30 | 0 | 0 | 0 | — |
| 5 | QA redaction fix + evidence-check patterns; selftest | code d8a7a17 (e766241); selftest rerun on e8d8a53 (66775d3 tree) | n/a | selftest PASSED (unredacted fixture HITS=16 → exit 1; redacted → CLEAN); redact unit 12/12 | 0 | 0 | 0 | this run's evidence scans CLEAN (item 6) |
| 6 | Secret scan BEFORE teardown, PG password pattern active | 66775d3 tree (e8d8a53) | pw file present | CLEAN (0 hits on all 12 patterns incl. throwaway-pg-password) | 0 | 0 | 0 | positive control: a file holding the live PW → HITS=1, rc=1 |
| 7 | Same-key concurrent createDelegation, 24 rounds each (real HTTP) | **66775d3** | pg 55580 `rg_qa_p2108_d_cc_*` | 4 tests, 96/96 rounds | 0 | 0 | 0 | negative control vs pre-P2-110 d8a7a17 API: 4/4 tests FAIL (500 INTERNAL + duplicate delegation/claim rows), proving the oracle catches the defect |
| 8 | P2-107 invitation races (X1–X4, L1, C1–C4) × sqljs/PGlite/pg | **66775d3** | sqljs, PGlite, pg 55580 | 33 | 0 | 0 | 0 | P2-108: 33/33. Also P2-110 21/21, P2-105 9/9, P2-105b 9/9 |
| 9 | Canonical acceptance pg (11 files) / sqljs (12 files) | **66775d3** | pg 55580 prefix `rg_qa_p2108dacc` / sqljs | 121 / 128 | 0 | 0 | 0 | baseline 121 / 128, no delta |
| 10 | P2-014 pg / sqljs / PGlite | **66775d3** | pg 55580 `rg_qa_p2108_d_p2014` | 15 / 15 / 15 | 0 | 0 | 0 | baseline 15/15 |
| + | P2-108 black box (`tests/acceptance/p2-108/`) rerun | **66775d3** | pg 55580 `rg_qa_p2108_bb_*` | 17 | 0 | 0 | 0 | baseline 17 |

### Item 7 per-variant tally (66775d3; `item7-concurrency/item7-tally.json`, per-round outcomes in `item7-rounds.jsonl`)

| Variant | Rounds pass | Winner (201 with claimToken) | Tokenless 201 replay | 409 IDEMPOTENCY_KEY_REUSE | 5xx |
|---|---|---|---|---|---|
| same key + same body ×2 | 24/24 | 24 | 24 | 0 | 0 |
| same key + same body ×3 | 24/24 | 24 | 48 | 0 | 0 |
| same key + different body ×2 | 24/24 | 24 | 0 | 24 | 0 |
| same key + different body ×3 | 24/24 | 24 | 0 | 48 | 0 |

- **Per round checks:**
  - Exactly 1 delegation row and 1 `delegation_claim` row (DB count by a unique delegate name).
  - Exactly one token winner.
  - The winner's token works: resolve 200 eligible, approve-access 200, mint presentation 200.
  - Every non-winner is a tokenless 2xx with the same delegationId, or a 409 IDEMPOTENCY_KEY_REUSE.
- **Negative control** (same test, API started from a d8a7a17 scratch worktree, `item7-concurrency/negative-control-d8a7a17/`):

  | Variant | Failed rounds | 500 INTERNAL responses |
  |---|---|---|
  | same body ×2 | 12/24 | 12 |
  | same body ×3 | 15/24 | 23 |
  | different body ×2 | 13/24 | 13 |
  | different body ×3 | 12/24 | 24 |

  It also showed duplicate rows (delegationRows=2, claimRows=2).

### Item 3 browser assertions (66775d3, attempt 4 = official; `item3-browser/results.json`, redacted screenshots)
- **B1, first create:**
  - B1.a: 201 with claimToken.
  - B1.b: `deleg-claim-link` is visible with `/d/<first token>`.
  - B1.c: the banner says "shown only once — copy it now".
- **B2, same-key replay:**
  - B2.a: the replay is a simulated client retry. `page.route` re-sends the 2nd click's POST with the 1st request's Idempotency-Key and body, and both are verified on the wire.
  - B2.b: 201, same delegationId, no claimToken.
  - B2.c: no `deleg-claim-link`.
  - B2.d: no `/claims/` href or text in the panel.
  - B2.e: no `/d/<token>` or first token in the create result.
  - B2.f: no seeded Jordan link in the create result or banner.
  - B2.g: the replayed delegation's list row has no pass path, seeded link or token.
  - B2.h: the "shown only once" message is visible (semantic match).
  - B2.k: the DB has exactly 1 row for the UI delegate.
- **B2.j (info only):** the list has 2 rows. Only the seeded "Pat Delegate (synthetic)" row shows the seeded Jordan pass path; that is by design in `cloudClient.listDelegations`, which attaches it only to `SEED_IDS.delegationJordanActive`. It is not the create result and not the replayed row.
- Screenshots: `B1-first-create-link-shown-REDACTED.png` and `B2-replay-no-claim-link-REDACTED.png`. Token text is rewritten in the DOM only for the capture, then restored.

## Findings (not failures)
- **F1, wording (owner: Coordinator / Parent to confirm copy; no product change made).** The brief's literal "link shown only once" does not appear (B2.i).
  - The UI shows "Claim link not shown again — issued only on the first create response." and the banner "…The link is issued only once, on the first create response (a retried request does not return it). It cannot be shown again…".
  - The first create says "It is shown only once — copy it now."
  - The semantic requirement passes.
  - Repro: `DISPLAY=:12 node --import tsx tests/acceptance/p2-108d/parent-replay-browser.mts` with parent-web on 3186 and the throwaway PG env.
- **F2, info.** On 66775d3 a same-key replay of createDelegation returns **201** (not 200). That is consistent with the P2-108 contract oracle "replay = 201, same delegation, no claimToken"; noted only for completeness.

## Harness defects found and fixed during this run (owner QA; product not involved; earlier attempts kept)
- **Item 7 attempt 1** (`item7-concurrency/attempt1-rate-limited/`):
  - 18 of 24 ×3 rounds failed only because the winner-token claim check got 429 RATE_LIMITED, the P2-012 per-IP limit of 90 per minute. Idempotency outcomes were correct in every round.
  - Fix: honour 429 by waiting 61 s and retrying. The product limit was not raised; 1 wait happened.
- **Item 3 attempts 1–3** (`item3-browser/attempt{1,2,3}/NOTE.txt`):
  - Attempt 1: a selector picked the wrong role=status element.
  - Attempt 2: the info count raced the list reload.
  - Attempt 3: the screenshot DOM redaction was not restored, so React kept the stale `<redacted>` text in an unchanged row. Fixed by restore-after-capture.
  - None of the attempts showed a claim link on replay.
- **Redaction pass over-reach:** the 14:22:04 redact pass also rewrote the pattern text inside `item5-redaction/evidence-check-selftest.txt`. That is pattern listings, not secrets, so it was reverted with git checkout. Note in `item5-redaction/redact-pass-66775d3.txt`.

## Item 5 / 6 detail
- **Redaction (QA paths only, commit e766241):**
  - `tests/e2e-journeys/p2-091/lib/redact.ts` handles `/v1/claims/<token>`, `/d/<token>`, the acceptToken/claimToken/opaqueToken/demoClaimToken values, raw claim_/inv_/pres_ tokens and Bearer.
  - `lib/http.ts` logs redacted paths and bodies. `lib/stack.ts` redacts the API log on stop.
  - `run-p2091.sh` and `p2035/run-p2035.sh` redact the evidence dir before teardown. There is also the CLI `redact-evidence.ts`.
- **`evidence-check.sh` adds 4 patterns:** claims-url-token, delegate-pass-url-token, accept-or-claim-token-value and raw-claim-or-invite-token.
- **Selftest:** fixtures fail with exit 1, HITS=16; redacted fixtures pass. It was re-run at 14:22:40 CT on e8d8a53 and passed again.
- **Item 6:** at 14:22:29 CT, with `/tmp/rg-qa-p2108d-pg/pw` present (33 bytes, mode 600), I ran `RG_QA_PG_ROOT=/tmp/rg-qa-p2108d-pg evidence-check.sh scan evidence/test-runs/2026-10-30-p2-108d`.
  - Result: CLEAN, with the throwaway-pg-password pattern active.
  - Positive control at 14:22:39 CT: a mktemp git repo outside the worktree, holding the live password, gave HITS=1 and rc=1, and was then deleted.
  - PG was stopped after that, at 14:22:48 CT. See `item6-scan-before-teardown/`.

## Commands (all from the QA tree; times CT; see each item's `times.txt`)
- **Item 1:** `npm test -w @rideguard/{parent-web,parent-mobile,delegate-web}`, 14:12:01–14:12:04.
- **Item 2:** `P2108D_OUT=<evid>/item2-journey node --import tsx --test --test-reporter=spec tests/acceptance/p2-108d/delegation-replay-journey.test.ts`, 14:17:34–14:17:36.
- **Item 3:** `DISPLAY=:12 P2108D_OUT=<evid>/item3-browser node --import tsx tests/acceptance/p2-108d/parent-replay-browser.mts`, 14:21:51–14:21:55.
  - parent-web was started with `cd apps/parent-web && NEXT_PUBLIC_CLOUD_API_URL=http://127.0.0.1:4185 NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:4185 NEXT_PUBLIC_API_MODE=auto npx next dev -H localhost -p 3186`.
- **Item 4:** `bash tests/e2e-journeys/p2-091/run-p2091.sh 66775d3 "J3,J4" <evid>/item4-journeys-J3-J4`, 14:12:21–14:12:49. J2,J2S ran 14:12:49–14:13:18.
- **Item 7:** `P2108D_OUT=<evid>/item7-concurrency node --import tsx --test --test-reporter=spec tests/acceptance/p2-108d/delegation-create-concurrency.test.ts`, 14:15:38–14:16:43.
  - Negative control: `P2108D_API_ROOT=/tmp/rg-qa-p2108d-pre-d8a7a17 …`, 14:17:55–14:19:00. The scratch worktree was removed afterwards.
- **Items 8, 9, 10:** `bash tests/acceptance/p2-108d/run-inproc.sh`, 14:13:14–14:13:50:
  - cloud-api `RG_TEST_TCP_PG=1` 3-driver tests.
  - P2-014 with `CLOUD_DB_DRIVER` pg/sqljs/pglite.
  - Acceptance `CLOUD_DB_DRIVER=pg RG_QA_PG_DB_PREFIX=rg_qa_p2108dacc` on 11 files, and `P2080_DRIVERS=sqljs` on 12 files.
- **P2-108 black box:** `P2108_OUT=<evid>/p2108-blackbox-rerun node --import tsx --test --test-reporter=spec tests/acceptance/p2-108/invitation-delegation-blackbox.test.ts`, 14:17:42–14:17:44.

## Teardown
- Throwaway PG 55580 was stopped and its root removed at 14:22:48 CT. It held only `rg_qa_p2108_d_p2014` at that point; every other DB had already been dropped by its test.
- run-p2091's PG 55480 and scratch trees were removed by its trap.
- parent-web 3186 was stopped.
- No listeners remain on 55580, 55480, 4185, 3185, 3186, 3187 or 5185.
- Churn reverted: `apps/parent-web/next-env.d.ts` and the 2026-10-09-p2-045 and p2-054 evidence files.
- The untracked AGENTS.md and CLAUDE.md were left alone.

## Final checks (66775d3 tree, after teardown)
- **`evidence-check.sh git`:** files on disk = `git ls-files`, with nothing ignored or untracked. See `evidence-check-git.txt`.
  - The first attempt at 14:23:58 CT reported MISMATCH only because its own output file was still untracked.
- **`evidence-check.sh scan`** on this dir: CLEAN (`secret-scan-final.txt`). The PG password pattern was active in the item 6 pre-teardown scan.
- **`evidence/handoffs/TASK-P2-108d.md`:** scanned in isolation, CLEAN.
  - Info: scanning the whole `evidence/handoffs/` dir reports 23 pattern hits. All of them are in older handoffs owned by other tasks (for example TASK-P2-001, P2-005, P2-010 and P2-015: historical synthetic Bearer, claim and URL examples).
  - They predate the new patterns. They were not touched; that is for Security/Coordinator to disposition, as in P2-093s.
