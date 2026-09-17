# Traceability — W1-010 / W1-016 / RG-010 G1 evidence expansion

Synthetic only. Simulated stage. **Does not claim G1 complete** or production readiness.  
Statuses match `evidence/test-runs/2026-09-17-w1-016-qa-expanded/SUMMARY.txt` (and prior W1-010 evidence).

| Invariant / PRD | Test IDs | Suite paths | Evidence status |
|-----------------|----------|-------------|-----------------|
| INV-01 At most one handoff commit per student/session; independent students | T01, T08 | `t01-standard-single-child.test.ts`, `t08-partial-pickup.test.ts` | passed |
| INV-03 No tenant/school leakage | priority + hold denials | `priority-failures.test.ts`, `hold-retain-snapshot.test.ts` | passed |
| INV-05 Standard omits mandatory driver verification | T01 | `t01-standard-single-child.test.ts` | passed |
| INV-06 Staging readiness ≠ physical handoff | T01 | same | passed |
| INV-07 Exit cannot bypass unresolved dispositions (visibility) | T08 | `t08-partial-pickup.test.ts` (snapshot shows retained/held) | passed (visibility oracle; full exit-gate HTTP still partial) |
| INV-08 Duplicate/reordered events do not duplicate visits or regress | T12 | priority-failures | passed |
| INV-09 Old edge epochs cannot actuate | reconnect suite | `tests/simulation/reconnect-no-replay.test.ts` | passed |
| INV-10 Reconnect does not execute queued stale handoffs/signal commands | reconnect + mid-queue / disconnect | same | passed |
| INV-12 UI/API cannot report success before durable outcome | T01; ack≠observed in reconnect | acceptance + simulation | passed (API/sim); UI browser **not-run** |
| PRD-002 Standard mode behavior | T01 | STANDARD session path | passed |
| PRD-004 No pickup-bay assignment | priority-failures | BAY_FORBIDDEN | passed |
| PRD-006 / W1-012 hold-retain-list-snapshot | hold suite | `hold-retain-snapshot.test.ts` | passed |

## Seed / auth oracles used

- Auth: `Authorization: Bearer <app_user_id>` + `X-School-Id`; mutations `Idempotency-Key`
- Seeds: `services/cloud-api/src/db/ids.ts` (Oakridge/Pinecrest)
- Observations: `POST /v1/observations`; `sessionId` body or `X-Session-Id`
- Hold/retain/list/snapshot: W1-012 routes on main (HTTP oracles in QA harness)

## App verification

See `docs/acceptance/app-verification-rcc-teacher-w1-016.md`. Browser automation **not-run**; API harness preferred. Supporting RCC/Teacher unit tests are optional and non-authoritative for G1.

## G1 status

**G1 not complete.** Remaining: Enhanced T02/T03, T04–T07/T09–T11/T13–T16, browser Live journeys, Postgres concurrency, physical hardware.
