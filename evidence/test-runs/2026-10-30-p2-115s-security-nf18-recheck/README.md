# P2-115s: independent recheck of NF-18 (P2-115b), target local main f5a52e12

**Local synthetic only.** Throwaway pg 18.4 on 127.0.0.1:55883 (/tmp/pg-p2115s*, private binaries copy, one DB per probe, masked guard log). No demo port, no 5432, no rideguard_cloud, and no product code changes. Author: RG Security.

## Trees
| role | path | commit |
|---|---|---|
| target | /workspace/rideguard-wt-security-p2115s-f5a (branch task/P2-115s-security-nf18-recheck-f5a52e12) | f5a52e12 |
| negative control | /workspace/rideguard-wt-security-p2115s-ctl27c (detached) | 27c4e6de |
| superseded (no commits; kept) | /workspace/rideguard-wt-security-p2115s | 45566bac |

Product delta:
- `git diff --stat 45566bac..f5a52e12`: 6 files, +116. These are evidence and docs plus infra/DEMO_REFRESH_RUNBOOK.md. Product is identical to 45566bac.
- `git diff --stat 27c4e6de..f5a52e12`: 28 files, +41397. Non-evidence is 6 files, +660. This equals the product part of 62a14fdf..45566bac:
  - authorizationProtocolService.ts +18
  - dismissalService.ts +8
  - studentDateRelease.ts +63 (new)
  - tests +571
- database/: 0 files, so **no migration**.

## Oracle fix (probe-p2115s-oracle.test.mts)
Backend's diagnosis is correct. The original probe reused one seeded school date and the same students across cases and rounds. Once a student had been released, every later case or round on that date was refused correctly, so it looked like a failure. On the old code it looked like a pass by accident.

The fix isolates every case and every race round. Each gets a **fresh school date** (from 2031-01-06, incremented), its own sessions created through the API, and delegations whose school_date equals that date. Invariants are tallied per student per date over **all** sessions on that date. **No assertion was relaxed:**
- I1–I6 per student per date.
- I7: exactly one 200 per race round, plus a liveness check (not just "at most one").
- Losers must get **strictly 409 ALREADY_CONSUMED**. VISIT_MISMATCH is counted and fails the round.
- A refused second release (`secondRefused`) must leave the dismissal row, reservation, grant and audit_event count unchanged, and create no idempotency_record for its key. Handoff and confirm for it must also be refused.
- Explicit cases were added:
  - same-day second release (G1–G4, X2);
  - STD;
  - edges (date, school, closed, hold, retain, other);
  - OBS-13 SQL spy;
  - pg crossed lock stress.

The oracle is validated by its controls. On 27c4e6de, `baseline` mode reproduces the double release on all three drivers, and `fixed` mode fails loudly (BAD 148 / 151 / 398).

## Per-case results (baseline = 27c4e6de, fixed = f5a52e12; sqljs / PGlite / pg)
| case | 27c4e6de baseline (all 3) | f5a52e12 fixed (all 3) |
|---|---|---|
| J1/J2 single-session guardian/delegate journey | 200/200/200 | 200/200/200, commits=1, handed=1 (no regression) |
| G1 guardian→guardian (2 sessions, same date) | released=2, handed=2 | 2nd commit 409 ALREADY_CONSUMED, nothing written, idem=0; 2nd handoff 403 AUTHORIZATION_INVALID; confirm 409 RELEASE_COMMIT_MISMATCH; released=1 |
| G2 guardian→2nd guardian | double | refused as G1 |
| G3 delegate→guardian | double | refused as G1 |
| G4 guardian→delegate | double | refused as G1; grant untouched (grantCommits=0) |
| STD Standard handoff in S2 | double | S2 handoff 409 ALREADY_CONSUMED; handed=1 |
| X2 S2 created after S1 handover (+ delegate on S3) | double | both 409 ALREADY_CONSUMED |
| E-DATE different date | 2 releases (legit) | 2 releases (legit) |
| E-SCHOOL Pine RCC with an Oak student | 403 CROSS_SCHOOL_DENIED | 403 CROSS_SCHOOL_DENIED |
| CLOSED S1 closed (SQL stand-in; API close gives 409 RECONCILIATION_INCOMPLETE) | double | S2 refused (fail-closed: closed sessions count) |
| HOLD-C commit, then hold | S2 release allowed | S2 refused; S1 ready 409 INVALID_TRANSITION, handoff 403 NOT_READY → **stranded** |
| HOLD-H commit + handoff, then hold | S2 allowed | S2 refused; **stranded** |
| RET-C commit, then retain | S2 allowed | S2 refused; S1 dismissed_other_method (safe disposition) |
| OTHER dismissed_other_method, no commit | S2 allowed | S2 allowed (not counted) |
| GR guardian races | every round 2 or 3 × 200 | every round exactly 1 × 200 + losers 409 ALREADY_CONSUMED, nothing written |
| D delegate races | every round double; pg VISIT_MISMATCH 5/24 and 2/12 (OBS-12) | exactly 1 × 200; **VISIT_MISMATCH 0** |
| STD race | every round double | exactly 1 handed_over |
| S stale S1 routes after S2 release | n/a | all S1 routes refused; S2 legit OK; validateS1 200 valid:false reasonCode ALREADY_CONSUMED |
| M OBS-13 delegation commit, 6 malformed ids | sqljs 404, PGlite/pg **500 INTERNAL**, domain SQL before error | 422 VALIDATION, domainSql=0, idem rows=0 |
| LOCK crossed stress (pg) | n/a | 20 + 150 rounds: 0 × 5xx, 0 × 40P01, 0 hangs, max round 85 / 84 ms |

Race counts:
- pg: GR 24×2 + 12×3, D 24×2 + 12×3, STD 24×2.
- sqljs and PGlite: GR 6×2 + 4×3, D 6×2 + 4×3, STD 6×2.
- Fixed: 0 bad rounds in total. Baseline: 100% of GR and STD rounds doubled.

Logs:
- probe-p2115s-oracle-{f5a52e12-fixed,27c4e6de-baseline,27c4e6de-fixed-mustfail}-{sqljs,pglite,pg}.log
- probe-p2115s-oracle-f5a52e12-lockstress150-pg.log

### LOCK stress-150 outcome distribution
Each round runs 4 crossed chains and 2 holds. Per round, exactly 1 commit per student. Distribution:
- 73 rounds: both students handed over.
- 1 round: hold and handoff collided, giving 409 VERSION_CONFLICT (a CAS loss; correct, not a 5xx).
- 76 rounds: the hold landed between a winner's commit and its handoff, so that student is committed but held. That is 88 student-strands. This is an availability residual by race, not a safety failure.

### OBS-13 spy detail (probe-p2115s-mspy.test.mts)
Statements issued before the 422:
1. app_user (auth)
2. membership (auth)
3. the generic **idempotency_record replay lookup** (read-only, keyed by actor+route+key)

There are 0 domain-table reads and 0 idempotency writes. Strictly, "422 before ANY DB read" is not met: auth and idempotency replay reads run first, as for every route. "Before any domain read and with no record written" is met.

Control 27c4e6de: 404 (sqljs) / 500 (PGlite), with release_reservation reads before the error.

The v1 log of the spy is kept (`*.v1-*`). It asserted zero idempotency reads and failed on this point.

## Regression (f5a52e12)
- 15 regression probes from P2-112s on sqljs, PGlite and pg: all pass. Covered: p2112s, uuidcase, nf9, p2091s, nf10, nf11, p2101s, inv, tokens, nf16, wrongchild, p2108s-tokens, p2110s-deleg, nf17, p2112s-case reject422 (38/38).
- NF-14 still reproduces (nf10 V7 accepted 8/8).
- **NF-11 adaptation:** regr-probe-p2101s-nf11 K6/K7 committed two Jordan delegations in separate sessions on the same date. P2-115b now legitimately refuses this, as seen in the unadapted pg log. Setup was changed to a fresh date per case (13-line diff in `regr-probe-p2101s-nf11.P2-115s-adaptation.diff`) with the assertions unchanged. It passes on the target and on control 27c4e6de.
- Suites:
  - tsc: 0 errors.
  - cloud-api npm test, sql.js: 1256 tests, 1255 pass, 0 fail, 1 skipped.
  - cloud-api npm test, PGlite: 1256 tests, 1255 pass, 0 fail, 1 skipped.
  - teacher-web: 285/285.
  - parent-web: 79/79.
  - contracts: 228/228.
- suites-product-identity.log shows a product diff of 0 files vs f5a52e12.

## Infra incident
pg leg 1 hit `PANIC: No space left on device` at 16:50:20 CDT. This was a transient host ENOSPC in the lockstress after-hook and is not product related (excerpt: pg-leg1-crash-ENOSPC-excerpt.log).
- Leg 1 was torn down, and a fresh leg-2 cluster was started.
- All pg runs affected by the crash were redone on leg 2. The runs made while pg was down are kept and labelled `*.leg1-INVALID-pg-down.log`.

## Teardown
Both legs were torn down (pg-teardown-leg1.log, pg-teardown-leg2.log). Leg 2 had 21 DBs created and 0 left over. There is no listener on 55883, /tmp/pg-p2115s* is removed, and the source manifests before and after are identical. Worktrees are kept.
