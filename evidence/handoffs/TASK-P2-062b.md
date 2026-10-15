# TASK-P2-062b — parent-enhanced visit_party harness fix

- **Owner:** RG QA
- **Branch:** `task/P2-062b-parent-enhanced-visit-party` (local only; no push)
- **Worktree:** `/workspace/rideguard-wt-qa-p2062`
- **Base tip tested:** `765a77b1a430420e761bdbbe7bdcc6ec66f03806` (main after P2-062 merge)
- **Evidence:** `evidence/test-runs/2026-10-15-p2-062b/`
- **Scope:** tests/acceptance/parent-enhanced only. No product changes. Demo untouched. RG-016 / SEC-004 stay open. G1 not expanded.

## Outcome

Parent-enhanced **24/24** on sql.js and on throwaway TCP Postgres 18.4 (`127.0.0.1:55463`). Was 19/24 on P2-062.

## Change

- New helper `prepareEnhancedVisitBinding` — disposable visit + `visit_student` + optional `visit_party` (delegation c2 or guardian c1).
- Happy path: validate-first QR writes c2 on a Riley-linked visit (not seed `visitOakEnhanced`).
- T21: guardian party so `ALREADY_CONSUMED` remains reachable after consume.
- T22 / T23 / T25: delegation party so reserve reaches intended codes (`GRANT_REVOKED` / commit path / `STALE_EPOCH`).

## Proof product denial intact

`services/cloud-api/test/owner-reserve-rules-p2-059b.test.ts` still **14/14** including fail-closed `VISIT_MISMATCH` without `visit_party`.

## Next

Ready for Coordinator merge of QA evidence. No further work in this lane unless assigned.
