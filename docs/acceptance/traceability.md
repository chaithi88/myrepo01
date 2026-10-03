# Traceability — W1-010 / W1-016 / P2-008 Parent Enhanced

Synthetic only. Simulated stage. **Does not claim G1 complete**, production readiness, or **M2 Enhanced complete**.  
Statuses match:

- W1-016: `evidence/test-runs/2026-09-17-w1-016-qa-expanded/SUMMARY.txt`
- P2-008: `evidence/test-runs/2026-09-17-p2-008-qa-parent-acceptance/SUMMARY.txt`
- P2-008 re-verify (P2-015): `evidence/test-runs/2026-09-25-p2-008-reverify-p2015/SUMMARY.txt`
- P2-028: `evidence/test-runs/2026-10-02-p2-028/SUMMARY.md`

## Standard slice (prior)

| Invariant / PRD | Test IDs | Suite paths | Evidence status |
|-----------------|----------|-------------|-----------------|
| INV-01 At most one handoff commit per student/session; independent students | T01, T08 | `t01-standard-single-child.test.ts`, `t08-partial-pickup.test.ts` | passed |
| INV-03 No tenant/school leakage | priority + hold denials | `priority-failures.test.ts`, `hold-retain-snapshot.test.ts` | passed |
| INV-05 Standard omits mandatory driver verification | T01 | `t01-standard-single-child.test.ts` | passed |
| INV-06 Staging readiness ≠ physical handoff | T01 | same | passed |
| INV-07 Exit cannot bypass unresolved dispositions (visibility) | T08 | `t08-partial-pickup.test.ts` | passed (visibility oracle) |
| INV-08 Duplicate/reordered events do not duplicate visits or regress | T12 | priority-failures | passed |
| INV-09 Old edge epochs cannot actuate | reconnect suite | `tests/simulation/reconnect-no-replay.test.ts` | passed |
| INV-10 Reconnect does not execute queued stale handoffs/signal commands | reconnect | same | passed |
| INV-12 UI/API cannot report success before durable outcome | T01; ack≠observed | acceptance + simulation | passed (API/sim); UI browser **not-run** |
| PRD-002 Standard mode behavior | T01 | STANDARD session path | passed |
| PRD-004 No pickup-bay assignment | priority-failures | BAY_FORBIDDEN | passed |
| PRD-006 / W1-012 hold-retain-list-snapshot | hold suite | `hold-retain-snapshot.test.ts` | passed |

## Parent Enhanced slice (P2-008 / RG-014)

| Invariant / PRD / AB | Test IDs | Suite paths | Evidence status |
|----------------------|----------|-------------|-----------------|
| INV-02 Delegation consume once | T21, AB-PD-09 | `parent-enhanced/t17-t23-protocol.test.ts`, `priority-negatives.test.ts` | passed |
| INV-03 Cross-school / wrong-school QR | T17, AB-PD-03 | same | passed |
| INV-04 Enhanced verification; validate ≠ consume | T19/T20 happy validate; AB-PD-10 | same | passed (API); Teacher browser exercised P2-021/P2-028 |
| INV-11 Revoke races | T22, T23 | `t17-t23-protocol.test.ts` | passed |
| INV-12 No success before durable outcome | T23 staffAlert; commit returns releaseCommitId | same | passed (API); UI **not-run** |
| PRD-007 Parent/delegate Enhanced QR | T18–T20, mint gate | parent-enhanced + claim path | passed (API simulated) |
| AB-PD-01..08 model | security fixture | `tests/security/parent-delegate-authz.mjs` | passed (8/8 re-run) |
| AB-PD-01/02/06/07/10 API | priority negatives | `parent-enhanced/priority-negatives.test.ts` | passed |
| AB-PD-11 Referer/SW/analytics | AB-PD-11 suite + Playwright | `tests/security/ab-pd-11-*.test.ts`, `tests/e2e/specs/ab-pd-11-*.spec.ts` | **passed** (P2-028; Turbopack-dev Cache-Control soft residual) |
| AB-PD-12 CSRF | AB-PD-12 suite | `tests/security/ab-pd-12-csrf-delegation.test.ts` | **passed** (P2-028; local cookie-less Bearer; not OIDC) |
| T24–T29 resilience / WAN / staff JWT | T24–T29 suite | `tests/acceptance/parent-enhanced/t24-t29-resilience.test.ts` | **passed** (P2-028 simulated) |
| T30 clock / presentation expiry | T19/T30 | expired presentation validate | passed (partial) |

## Seed / auth oracles used

- Auth: `Authorization: Bearer <app_user_id>` + `X-School-Id`; mutations `Idempotency-Key`
- Seeds: `services/cloud-api/src/db/ids.ts` (Oakridge/Pinecrest; Enhanced session, Jordan delegation, claim `synth-claim-jordan`)
- Protocol: `POST /v1/qr-presentations/validate` (≠ consume); `reserve-release` → `commit-consumption`
- Claim: `GET/POST /v1/claims/:token` + `approve-access` before mint (P2-012/013)
- Parent: `GET /v1/parent/today`, `GET /v1/relationships`

## App verification

- Standard RCC/Teacher: `docs/acceptance/app-verification-rcc-teacher-w1-016.md`
- Parent/delegate Enhanced: `docs/acceptance/app-verification-parent-delegate-p2-008.md`  
  Browser automation **not-run**; API harness preferred.

## G1 / M2 status

**G1 not complete.** **M2 Enhanced not claimed complete.**  
Remaining: Postgres concurrency, physical hardware, OIDC/networked auth, SEC-004; Turbopack-dev Cache-Control soft residual vs next.config `no-store` (AB-PD-11). T24–T29 + AB-PD-11/12 executed P2-028 simulated.

## Browser journeys — Jordan is not the delegate journey

P2-028b (product tip `16aa782b8e2949aa9180de60b0e5d891823dbbe0`, evidence `evidence/test-runs/2026-10-02-p2-028b-wave-16aa782/`, later on main) recorded `tests/e2e/specs/zz-jordan-shared-outcome.spec.ts` as **passed**. That run is Parent create delegation → Teacher validate/consume/physical using the seeded Jordan opaque token already in the teacher field → Parent + RCC the same Jordan outcome. It does not open delegate-web, does not claim or present a no-app QR, and does not assert revoked, expired, or duplicate-consumption rejection. The same evidence recorded Parent → Delegate → Teacher → RCC as **not-run** because no spec existed. Not-run is not a pass. P2-035 adds `tests/e2e/specs/p2-035-delegate-journey.spec.ts` for that journey. This note does not change the P2-028b Jordan result and does not expand the simulated G1 claim on `6cc288f`.
