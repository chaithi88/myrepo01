# P2-101s probe porting (from P2-091s, evidence/test-runs/2026-10-25-p2-091s-security-assessment)

Full diffs: `porting.diff` (files with behaviour changes) and `porting-pathonly.diff` (path/prefix-only files).

## Path/prefix-only (no expectation change)
All probe-p2079s..p2088s4 and probe-pre0018-sqljs: `/workspace/rideguard-wt-security-p2091s` -> `/workspace/rideguard-wt-security-p2101s`, `rg_sec_p2091s` -> `rg_sec_p2101s`.
probe-db.mts: same, plus `RG_QA_TASK='P2-101s'` and guard label. (A comment still mentions 55880: cosmetic; the port comes from pg-env.sh = 55881.)
probe-p2099-recheck: PROBE_ROOT default pointed at a removed c1ff2c8 worktree; now this worktree's services/cloud-api.

## Expectation changes (each justified by the approved P2-101 fix; marked `P2-101s port` in source)
| Probe / test | Was (P2-091s) | Now | Why legitimate |
|---|---|---|---|
| p2091s `flow()`, A2, A3 | driver verification recorded BEFORE party | recorded AFTER arrival/QR (or commit) | NF-10 approved: a verification older than the committed party no longer counts (dismissalService.ts:537). Without the move, A1/A2/A3 fail on 403 DRIVER_VERIFICATION_REQUIRED instead of exercising the hold/revoke refusals they target. |
| p2091s A4b, A4c | OBS (handoff accepted) | assert 403 DRIVER_VERIFICATION_REQUIRED | NF-10 fix (party + time binding). |
| p2091s A4a | OBS | still OBS (handoff 200), note now names NF-14 | person not compared (open contract item, f5e33e1); NOT tightened, kept as evidence for NF-14. |
| p2091s R8 | OBS (foreign ids returned) | assert 409 IDEMPOTENCY_KEY_REUSE, no foreign ids, caller not committed | NF-11 fix. |
| p2091s-nf9 S1 | OBS overwrite | still overwrite; now asserts same row id, source qr_validate, actor_role enhanced_verifier, audit `visit_party.qr_validate_replace` | Q3 DEFERRED (i) + NF-9c. |
| p2091s-nf9 S3 | QR 200 overwrite, guardian commit != 200 | QR 409 VISIT_PARTY_CONFLICT, row + reservation unchanged, guardian commit 200, mixed=0 | NF-9b (pending guardian reservation binds the row). |
| p2091s-nf9 S4 | QR overwrite after guardian commit | QR 409, row/reservation unchanged, handoff uses guardian commit, delegation active | NF-9b. |
| p2091s-nf9 R1/R2 | 0 5xx | + mixedRounds == 0 | NF-9b under concurrency. |

## Fixes to NEW probes during this run (probe bugs, not product)
- probe-p2101s-nf10 V7b: audit lookup compared text entity_id to uuid (PGlite "operator does not exist: text = uuid"); added CAST. Failing log kept: `probe-p2101s-nf10-pglite-run1-probebug.log`.
- probe-p2101s attributionOk: judged "current recording" as last audit by (recorded_at, id). On pg, concurrent replaces share one millisecond and the random-uuid tiebreak mis-orders them (A4 1/12 and 1/36 rounds). Before/after chain was intact in both cases. Judge now uses the chain end. Failing logs kept: `probe-p2101s-pg-run1-tsTie.log`, `probe-p2101s-pg-run2-tsTie-diag.log` (diag shows the 3 audits with identical ms). Recorded as observation OBS-1 in the handoff.
- probe-p2101s-nf11: concurrent setups need separate Enhanced sessions (helper `dismissal()` keeps one unreleased Jordan row per session); added `dSetupS()` (same school date).
