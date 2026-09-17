# Traceability — W1-010 / RG-010 Standard-slice oracles

Synthetic only. Simulated stage. Does not claim G1 complete or production readiness.  
Statuses match `evidence/test-runs/2026-09-17-w1-010-qa-standard/SUMMARY.txt`.

| Invariant / PRD | Test IDs | Suite paths | Evidence status |
|-----------------|----------|-------------|-----------------|
| INV-01 At most one handoff commit per student/session | T01 | `tests/acceptance/t01-standard-single-child.test.ts` | passed |
| INV-03 No tenant/school leakage | priority wrong-school cases | `tests/acceptance/priority-failures.test.ts` | passed |
| INV-05 Standard omits mandatory driver verification | T01 | `tests/acceptance/t01-standard-single-child.test.ts` | passed |
| INV-06 Staging readiness ≠ physical handoff | T01 | same | passed |
| INV-08 Duplicate/reordered events do not duplicate visits or regress | T12 | priority-failures | passed |
| INV-09 Old edge epochs cannot actuate | reconnect suite | `tests/simulation/reconnect-no-replay.test.ts`; `stale-command.json` | passed |
| INV-10 Reconnect does not execute queued stale handoffs/signal commands | reconnect suite | same | passed |
| INV-12 UI/API cannot report success before durable outcome | T01 | releaseCommitId before physical handoff success | passed |
| PRD-002 Standard mode behavior | T01 | STANDARD session path | passed |
| PRD-004 No pickup-bay assignment | priority-failures | BAY_FORBIDDEN | passed |

## Seed / auth oracles used

- Auth: `Authorization: Bearer <app_user_id>` + `X-School-Id`; mutations `Idempotency-Key`
- Seeds: `services/cloud-api/src/db/ids.ts` (Oakridge/Pinecrest)
- Observations: `POST /v1/observations`; `sessionId` body or `X-Session-Id`

## Hold API (W1-012)

Hold/GET batches not present on this tip. Priority held case uses domain `RELEASE_HOLD` oracle so W1-012 does not block this dispatch. Adopt HTTP hold/list later if/when merged.
