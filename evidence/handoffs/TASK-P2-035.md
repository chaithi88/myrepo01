# Handoff — TASK-P2-035 (RG QA)

| Field | Value |
|-------|-------|
| Status | **browser journey executed** on named tip |
| Branch | `task/P2-035-qa-delegate-journey` |
| Tip executed | `262e5d465c484267212e1f694cfe3bc00f7a3b79` (equals named tip) |
| Spec | `tests/e2e/specs/p2-035-delegate-journey.spec.ts` |
| Evidence | `evidence/test-runs/2026-10-03-p2-035/` |
| Stage | simulated (sqljs + signed-synthetic) |
| G1 | **not expanded**; prior `6cc288f` simulated claim unchanged |

## Counts

- Final spec run: **3 passed / 0 failed / 0 blocked / 0 not-run**
  - journey (parent create → delegate no-app QR → teacher verify → staff consume distinct from physical → duplicate `ALREADY_CONSUMED` → physical handoff → Parent + RCC both Handed over / completed)
  - revoked delegation rejection (`GRANT_REVOKED`, no QR)
  - expired delegation rejection (`GRANT_EXPIRED`, no QR). Window shortened to +15s on the Parent create POST because the Parent UI hardcodes +4h and the API rejects a past `windowEnd`.
- Harness **passed** 1/1. Parent/RCC/Teacher/Jordan/AB-PD-11 browser specs not re-run; this journey already handed over the single Jordan dismissal those specs share.

## Reconciliation

P2-028b Jordan pass is Parent → Teacher validate/consume/physical → Parent+RCC on the seeded opaque token (`zz-jordan-shared-outcome.spec.ts`). It is not this delegate journey. That journey was **not-run** in P2-028b. Not-run is not a pass. Catalog/report lines corrected on this branch are listed in the SUMMARY.

## Ask of Coordinator

Local evidence commit only. Do not treat this as a G1 elevation. Shared demo ports were not touched.
