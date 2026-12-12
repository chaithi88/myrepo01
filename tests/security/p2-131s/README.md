# tests/security/p2-131s — scaffolds only (NOT RUN)

Prepared Thu 2026-12-03 CT by RG Security for `docs/security/P2-131s-recheck-plan.md` (prep-2 recorded reported Q1–Q3; this matrix/a5 revision binds the revert route `POST /v1/dismissals/{dismissalId}/revert`, Q-A13–15 / INV-REVERT-1 oracles, and P2-131a5 held-batch rules). Nothing here has been executed; no product code is touched. The recheck runs only after Backend P2-131b/c is merged (targets `211b90bc` and `7c1920f9`, ruled by another worker) and the apps land.

| File | Status |
|---|---|
| `preapply-0020.provisional.sql` | READ-ONLY pre-apply set for migration 0020. **Provisional** until `0020_*.sql` exists; identical to plan section 8. Never run against 5432/demo by Security. |
| `tools/pg-throwaway.sh`, `tools/run-leg.sh` | Copies of the P2-125s7 throwaway-pg and leg runner re-pointed to P2-131s (default port 55931; worktree `rideguard-wt-security-p2131s`; evidence dir `evidence/test-runs/2026-12-04-p2-131s-security-recheck`). **Adjust date/worktree names when the run starts.** Never port 5432/55432/demo; fail loud (exit 97), no driver fallback. Untested copies. |
| `p2-131s-probes.skeleton.mts` | Probe index with expected results; throws `NOT IMPLEMENTED` if executed. Real probes will be `p2-131s-<area>.test.mts` on `tests/security/r2-lib.mts`. |

Probe areas: S1 isolation/role (incl. S1-ADMIN-*), S2 vehicle evidence, C-* races, S4 holds (incl. S4-BATCH-HOLD / S12-HELD-A5), S5 audit, S6 reason codes, S7 write-set/source-walk, S8 migration 0020, S9 roster rows, S12 cancel/discard (C-X*, C-VC1..3, batch_held / hold_resolution_required), S13 Q2 revert (C-R*, MQ*, INV-REVERT-1).
