# P2-125s Security recheck — NF-14 / RF-5 / C1 / Q5 / Q3-O2 / sessions / RCC

> ## CORRECTION (dated Thu 2026-11-12, CT) — read first
> Commit `1e85391b` ("Security recheck PASS @ a2227ecb ... NF-14 closed") and everything below this section up to the resumed-run results was **INTERIM**, not final. On Sat 2026-11-07 ~4:59 PM CT Security told Coordinator it was interim and not to close anything. That commit was missing its **race legs on throwaway pg (Q5, takeover vs commit/handoff, concurrent session start, lock stress), the 501fe3e2 control legs on PGlite and pg, the independent re-run of the earlier Security probes (incl. NF-18), and a per-line fresh+replay test for every E-line E1-E18**. The "PASS", "CLOSED" and "Final suite counts" statements below are therefore **SUPERSEDED**. No history was rewritten.
> **Dispositions are final only in the resumed run (section "FINAL — RESUMED RUN on d0d25eb5" immediately below this block, Thu 2026-11-12 CT; the code SHA was retargeted from a2227ecb to d0d25eb5 on Nov 12 ~5:25 PM CT).** Until those sections state a final disposition for an item, treat that item as OPEN/interim. RG-016 and SEC-004 stay OPEN.
> Box reboot Thu 2026-11-12 ~2:50 PM CT killed the earlier run's remaining work; recovered files were committed as `229c7705` ("partial, recovered after reboot", UNVERIFIED draft).



---
# FINAL — RESUMED RUN on `d0d25eb5` (Thu 2026-11-12 CT). This section supersedes the INTERIM text below.

**Final code SHA:** `d0d25eb5` = `a2227ecb` + the P2-123e fix (`assertDriverPersonBound` consumed-grant live-commit check). **Control:** `501fe3e2`. **Baseline for P2-123e:** `a2227ecb`. Branch `task/P2-125s-security-recheck` (local, unpushed, evidence + `tests/security` only; no product change). Local main reference `5e4537d1`. Throwaway pg `127.0.0.1:55891` (private /tmp copy of the binaries, source manifest unchanged, torn down: `pg-teardown-final.log`). Demo / `5432` / `rideguard_cloud` never touched. **RG-016 and SEC-004 stay OPEN.**

## Which evidence is on which SHA
| Evidence | SHA | Where |
|---|---|---|
| All final results (regression, E1–E18, races, NF-14, P2-123e fixed, strand, ruling 1, p2096, same-key, migration probe, suites) | **`d0d25eb5`** | `final-d0d25eb5/` (+ `json/`, `suites/`) |
| Control per-case (E-lines, races, oracle, NF-14, strand, ruling 1) | `501fe3e2` | `resume/*control501fe3e2*` |
| P2-123e/P2-120e baseline (defect reproduces) and the NF-21 pre-existence check | `a2227ecb` | `resume/p2123e-*baseline-a2227ecb*`, `resume/p2120e-*`, `resume/nf21-repro-fixed-a2227ecb-pg.log` |
| Candidate fixes (scratch, diffs only) | d0d25eb5 + patch | `candidate-fixes/` |
Runtime diff `a2227ecb→d0d25eb5` is ONE file (`pickupPersonBinding.ts`) plus contracts prose/validator, tests and docs: see `diff-review-d0d25eb5.md`. Legs completed on `a2227ecb` stand only as baseline/control; every final item was re-run on `d0d25eb5`.

## Final dispositions (evidence-backed PASS only; nothing closes without Coordinator's process)
| Item | Final disposition @ `d0d25eb5` | Evidence |
|---|---|---|
| **NF-14** | **PASS** (closable). Wrong person fresh+replay 422 `DRIVER_PERSON_MISMATCH`; same key + other person 409; replay after takeover refused, party stays guardian; races 24x2/12x3 + wrong-vs-right + takeover-vs-verify: 0 violations, 3 drivers. Control reproduces the forged 201. Related NF-21 does **not** relabel or bypass binding. | `nf14-replay-race-fixed-*`, `p2-125s-recheck-*`, `nf21-repro-*` |
| **RF-5 E1–E18** | **PASS**, explicit FRESH **and** REPLAY steps on every line, 3 drivers. Not PASS (CODE-READ, listed): E4 edge/device path, E9 two alternate-route reads. Findings riding on E5/E7/E17: NF-19, OBS-9 (pglite/pg). | `E1-E18-table.md` |
| **C1** | **PASS** (E9; Standard per-child eligibility, no mandatory ID/QR, sibling batch). | E9 |
| **Q5** | **PASS**: approve-before-accept 409 INVITATION_NOT_ACCEPTED, atomic; races q5x2/q5x2b/q5x3/q5x3d incl. jitter (pg outcomes vary: 14 INVITATION_NOT_ACCEPTED / 10 VERSION_CONFLICT). | `races-fixed-*` |
| **Q3/O2** | **PASS**: tkx2 24/24 takeover 200 + commit 409 RESERVATION_EXPIRED; tkx3 1 winner/round (loser 409 VISIT_PARTY_CONFLICT); tkh handoff 403 DRIVER_VERIFICATION_REQUIRED; ttl2/ttl3 never two released parties; no grant revival. | `races-fixed-*` |
| **Sessions / return-to-class** | **PASS on invariants**: sess2/sess3 1 winner (losers 409 SESSION_DATE_ACTIVE); rtc2/rtc3 exactly one of return/confirm wins; 160-round stress 0 hangs / 0 violations on 3 drivers. **NF-20 OPEN on pg** (500 deadlock victims, rolls back cleanly). | `races-fixed-*` |
| **RCC INVALID_STATE** | **PASS**: refusal mapping, no id in copy, Hold/Retain not hidden; RCC suite 338/338 on `d0d25eb5`, typecheck 0. | `suites/` |
| **P2-120e / P2-123e** | **FIXED at `d0d25eb5`, PASS on 3 drivers; NOT closed without the process.** Baseline `a2227ecb`: return-to-class then verify on a consumed grant returns **201** (reproduced, 3 drivers). Fixed: **403 with nothing written** (verification, visit_party, idempotency, audit: DB diff). Forced return-to-class-FIRST races 24x2 and 12x3: 0 accepted, all 403, no 5xx/40P01, losers write nothing; unforced mixed races pass; old verification key replay after return-to-class returns 403, never a cached success (3 drivers). | `p2123e-*-fixed-d0d25eb5-*`, `resume/p2123e-races-baseline-a2227ecb-*` |
| **NEW-STRAND-HOLD** | **Does Retain fully recover a committed-then-held student? NO.** Retain → `dismissed_other_method`; fresh release 409 STUDENT_UNAVAILABLE; consumed grant and release-commit record stay as they were; studentDateRelease blocks a fresh release in another session (ALREADY_CONSUMED) and is not what blocks the same session. Policy residual for Chandra (item 15), OPEN. | `NEW-STRAND-HOLD.md` |
| **P2-120d ruling 1** | **AGREE.** A refused request that loads a past-window delegation writes ONLY `delegation.state active→expired` and `version+1` (reserve, QR validate, claim presentation, even `GET /v1/delegations/:id`); commit, verification refusals write nothing. Flags: (1) **no `audit_event` row is written** for the expiry in any path, so "and its audit" is not true as built; (2) QR validate refusal (a 200 `valid:false`) additionally stores one `idempotency_record` (any 2xx is stored; by design); (3) two read-shaped routes (GET delegation, unauthenticated claim mint) perform the write. Nothing else is written; identical second refusal writes nothing more. 3 drivers; control N/A for takeover cases (route absent). | `ruling1-fixed-*`, `resume/ruling1-baseline-*` |
| **Q-RTC1 (ruling 2)** | **Fail-closed only** (still unapproved): after return-to-class the consumed delegate cannot re-reserve (409 VISIT_MISMATCH) or verify (403 AUTHORIZATION_INVALID), no write. | `strand-fixed-*` |
| **P2-124b (`2ffe0a2a`) / p2096 area 1** | **Test-only: YES** (4 `apps/rcc/realapi/*.test.ts`, +64/−4). **Genuine guardian-bound: YES** — pre-repair placeholder was refused by the server; accepted only with the party's guardian id; refused (403, nothing written) for placeholder, other guardian, delegation-shaped id, empty (3 drivers, 5/5). | `diff-review-d0d25eb5.md`, `p2096-area1-*` |
| **Migration 0019** | **Additive, atomic, reversible; apply FAILS LOUDLY (23505) on any school+date with 2+ active/reopened sessions, nothing auto-repaired.** Not code-only: the demo needs it applied. Read-only pre-apply query in `migration/0019-analysis.md` (expect 0 rows). Probed on throwaway pg only; Security did not read the demo DB. | `migration/` |
| **NF-18** | **Still PASS**: P2-115s oracle VERBATIM 24/24 on 3 drivers + 150-round lock stress on pg; at control `501fe3e2` the oracle's "baseline expects a double release" verdict does not reproduce (released=1 handed=1 on G1–G4, 3 drivers): the NF-18 guard is already present at control; the historical gap was at `27c4e6de`, so control is N/A for the gap, not a failure. | `regr-p2115s-nf18-oracle-VERBATIM-*` |
| **NF-10/11/16/17, P2-112s/113s** | **PASS** x3 drivers after documented probe adaptations (stale fixtures vs one-session-per-date, NF-14 binding, C1, Q3/O2, uuid-case contract). Adaptations apply equally at `a2227ecb`; not P2-123e regressions. | `REGR-BATCH-SUMMARY-d0d25eb5.txt` |
| **Q-RF5-A/B, PF-2** | **Fail-closed verified only** (all unapproved working rules; E10 and NF-14/E16 replay steps). Not decided. | E10/E16 |
| **NF-20** | **OPEN, Medium (proposed)**: pg deadlock return-to-class vs commit replay (both commit routes). Persists after P2-123e. | `FINDINGS-NF19-NF20-NF21.md` |
| **NF-21** | **OPEN, Low (proposed)**: pg same-key concurrent retry → 500 + duplicate verification row; no relabel, no NF-14 bypass (measured). | same |
| **NF-19** | **OPEN, Low (proposed)**: malformed UUID in POST path → 500 on PGlite/pg; OBS-9 uppercase-id parity (Info). | same |
| **P2-123e process** | Not closed by Security. | — |
| **RG-016, SEC-004** | **OPEN.** | — |

## Race counts (24×2 and 12×3, sequential, `d0d25eb5`)
| Probe | sql.js | PGlite | pg |
|---|---|---|---|
| r2 races (Q5, takeover, ttl, sessions, rtc, stress) | 16/16 | 16/16 | 16/17 (1 = NF-20 finding) |
| lock stress | 160 rounds, 0 hangs, 0 violations | same | same; 15/160 rounds with 5xx (NF-20) |
| NF-20 dlk2 (neutral commit vs rtc, 24×2) | PASS | PASS | **11/24 rounds 5xx** |
| NF-20 dlk3 (12×3) | PASS | PASS | **7/12** |
| NF-20 delegate commit vs rtc 24×2 / 12×3 | 0 / 0 | 0 / 0 | **6/24 / 7/12** |
| P2-123e rtc-first 24×2 / 12×3 (+mixed, replay) | 5/5 | 5/5 | 5/5, 0 accepted, 0 5xx |
| NF-14 replay/race | 5/5 | 5/5 | 5/6 (6th = NF-21 same-key finding) |
| same-key matrix (24 rounds, 8 routes) | 8/8 | 8/8 | 6 clean; driver-verifications 10/24 and QR validate 7/24 rounds 5xx (NF-21) |
| P2-115s oracle (incl. races) | 24/24 | 24/24 | 24/24 (+lockstress150 24/24) |
| NEW-STRAND-HOLD / ruling 1 / p2096 / nf21 impact | 8/8, 8/8, 5/5, 1/1 | same | same (nf21 repro: finding) |
Control `501fe3e2` (races): Q5/takeover/sessions gaps reproduce, return-to-class cases N/A (route absent), stress 0 5xx. With the NF-20/NF-21 candidate patches in a scratch worktree: pg races 16/16 with 0 5xx, nf21 24/24 `201/201`.

## Suites on `d0d25eb5` (`final-d0d25eb5/suites/`)
| Suite | Result |
|---|---|
| tsc cloud-api | 0 errors |
| cloud-api tests (sql.js + PGlite, one run) | **1486 tests: 1483 pass, 2 fail, 1 skip.** Split by driver tag (approximate from the spec log): sql.js-tagged 641 pass / 1 fail / 1 skip; PGlite-tagged 632 pass / 1 fail; driver-neutral ~210 pass. **Both failures = `disposition-unknown-state-r4-p2-094` date-fragile test** (hard-coded 2026-11-12 = today's seed date): control 6/6, d0d25eb5 date-shifted 6/6. Not a product regression. |
| RCC | typecheck 0; **338/338** (37 files) |
| teacher-web | typecheck 0; **285/285** (TAP reporter; with the default spec reporter 1 test of the suite that greps `# pass 0` in child output fails, a reporter-format artifact, and the same suite fails to run until `@rideguard/ui` and `@rideguard/api-client` are built) |
| parent-web | typecheck 0; **79/79** (after building ui + api-client packages) |
| contracts | **253/0** |

## Other new observations
- After return-to-class the dismissal is `expected`; fresh reserve and commit succeed from `expected`, and handoff is refused `NOT_READY` until staged; `acknowledge-staging`/`ready` from `expected` are refused (re-staging goes through `/v1/batches/:id/stage`).
- E4 edge path and E9 two alternate routes are CODE-READ (not PASS).
- Test hygiene: date-fragile test (above).

## Demo restart: GO / NO-GO (Security recommendation; Coordinator decides)
- **Local synthetic demo restart on `d0d25eb5`: CONDITIONAL GO**, not code-only: migration 0019 must be applied first. Conditions: (1) an operator runs the read-only pre-apply query in `migration/0019-analysis.md` on the demo DB and gets **0 rows** (Security did not touch the demo DB); if any row appears, NO-GO until the duplicates are reviewed and closed by a person; (2) apply 0019 with the API stopped (non-concurrent index build); (3) accept NF-19/NF-20/NF-21 as known pg-only, non-authorization issues and NEW-STRAND-HOLD as an open policy residual (Retain is the only exit from `held`).
- **NO-GO** for any production-readiness claim: RG-016 and SEC-004 are OPEN and nothing here is a production test.

Commands/timestamps (CT) are in the per-leg logs (`# RUN ... CST` headers, `BATCH-SUMMARY.txt`, `suites/SUITES-LOG.txt`) and `pg-teardown-final.log` (teardown 2026-11-12 18:22 CT).

---
# (Below: the original and INTERIM text, kept for history. SUPERSEDED by the section above.)

- **Owner:** RG Security
- **Target:** local main `a2227ecb` (not pushed)
- **Control:** `501fe3e2` (inventory main; ancestor of P2-123*)
- **Branch / worktree:** `task/P2-125s-security-recheck` @ `/workspace/rideguard-wt-security-p2125s`
- **Local synthetic only.** No demo port/DB (`5432` / `rideguard_cloud`) touched. Throwaway pg `127.0.0.1:55890`. No production claims. **RG-016 and SEC-004 stay OPEN.**

## Commands / CT timestamps (America/Chicago)

| When (CT) | What |
|-----------|------|
| 2026-11-07 16:49:34 | worktrees added @ a2227ecb + control 501fe3e2 |
| 2026-11-07 16:50:02 | `npm ci` target |
| 2026-11-07 16:50:25 | Backend focused 123a/b/c sql.js+PGlite → 138/138 |
| 2026-11-07 16:51:06 | Backend focused 123d/116b/115b sql.js+PGlite → 124/124 |
| 2026-11-07 16:52:xx | Security probe sql.js BAD=0; PGlite BAD=0 |
| 2026-11-07 16:52:51 | throwaway pg init on :55890 (private /tmp copy; source manifest OK) |
| 2026-11-07 16:52:54 | Security probe pg BAD=0 |
| 2026-11-07 16:53:14 | Control baseline @ 501fe3e2: NF-14/E1/C1/Q5/multi-session/return gaps reproduced |
| 2026-11-07 16:53:36 | Backend 123a/b/c pg → 144 pass / 0 fail |
| 2026-11-07 16:54:05 | Backend 123d/116b/115b pg → 130 pass / 0 fail |
| 2026-11-07 16:54:05 | tsc cloud-api 0; contracts 253/0 |
| 2026-11-07 16:53:55 | RCC p2124 unit 22/22; INVALID_STATE refusal mapping verified |
| 2026-11-07 16:54:49 | Full cloud-api sql.js+PGlite → 1471 pass / 0 fail / 1 skip |

## Independent Security probe

`tests/security/p2-125s-recheck.test.mts` — fail-loud BAD[]; FIXED vs baseline.

| Driver | FIXED @ a2227ecb | baseline @ 501fe3e2 |
|--------|------------------|---------------------|
| sql.js | 12/12 BAD=0 | gaps reproduced (NF14 201 forged, E1 GET 200 restricted, C1 Standard while restricted, Q5 approve 200, multi-session start 200, return-to-class 404) |
| PGlite | 12/12 BAD=0 | (sql.js control sufficient for API gaps) |
| TCP pg :55890 | 12/12 BAD=0 | — |

## Backend focused corroboration (Security-reviewed)

| Suite | sql.js+PGlite | pg |
|-------|---------------|-----|
| P2-123b NF-14 | in 138/138 | in 144/144 |
| P2-123c RF-5/C1 E-lines | in 138/138 | in 144/144 |
| P2-123a Q5 | in 138/138 | in 144/144 |
| P2-123d sessions/return | in 124/124 | in 130/130 |
| P2-116b Q3/O2 | in 124/124 | in 130/130 |
| P2-115b NF-18 | in 124/124 | in 130/130 |

## Migration

**0019_p2_123d_session_release_recovery.sql** — additive only (`CREATE UNIQUE INDEX IF NOT EXISTS` + two nullable columns). **Not code-only.** Demo preflight (P2-129-pre) reported 0 duplicates; Security did not touch demo DB. Coordinator owns apply.

## Residual / new finding

**NEW-STRAND-HOLD (Medium, availability):** `returnToClass` requires `state === 'release_authorized'`. Commit-then-hold leaves `held`; return-to-class → `409 INVALID_TRANSITION`. Domain allows `held → return_to_classroom`, API does not. **Retain from held works (200).** Continues P2-115s stranded-student policy item under Chandra item 15. Not a safety bypass.

## Still OPEN

- RG-016, SEC-004
- Q-RF5-A/B pending Chandra (verified fail-closed working rule only)
- PF-2 guardian-on-foot write path absent (fail-closed; no API)

## Final suite counts (CT) — SUPERSEDED, INTERIM (2026-11-07)

| Suite | Result |
|-------|--------|
| Security probe sql.js / PGlite / pg | 12/12 BAD=0 each |
| Backend focused 123a/b/c (sql+pglite / pg) | 138 / 144 pass, 0 fail |
| Backend focused 123d/116b/115b | 124 / 130 pass, 0 fail |
| Full cloud-api (sql.js+PGlite) | 1471 pass / 0 fail / 1 skip |
| tsc cloud-api | 0 errors |
| contracts | 253/0 |
| teacher-web | 285/285 |
| parent-web | 79/79 (after api-client build) |
| RCC unit (excl. realapi) | 261/261 |
| RCC realapi | not run against demo (no-touch); failures when pointed at stale/missing live API are environmental |

Throwaway pg :55890 torn down; source manifest unchanged; demo untouched.
