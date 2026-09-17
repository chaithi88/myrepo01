# Requirements traceability (M0)

Maps must-preserve product rules to specification sections and planned/existing tests.  
Source package: `docs/source-package/specs/`.

## Hard constraints (preserve exactly)

| ID | Rule | Spec sections | Future / current tests |
|----|------|---------------|------------------------|
| PRD-001 | Standard + Enhanced Security modes ONLY | 01 §Established; 03; 08; 18 mode enum | Session create rejects other modes; OpenAPI `mode` enum; state machines take only `STANDARD` \| `ENHANCED_SECURITY` |
| PRD-002 | Standard: ID/queue/staging/batch/signals; no mandatory driver verification | 01; 03 Standard pickup; 05; INV-05 | `tests/state-machine/studentDismissal.test.ts` Standard path; Enhanced-only verification endpoints return 403 in Standard (planned API tests) |
| PRD-003 | Enhanced: driver authz/verification + delegated one-time QR | 01; 03 Enhanced; 05; 09; INV-04 | Enhanced authorize requires `driverVerified` + `authorizationValid`; T02–T03, T17–T25 |
| PRD-004 | NO pickup-bay assignment | 01; 04 (no bay field); 06; 07 | `assertNoBayField`; schema has no bay columns; OpenAPI CreateBatch has no bay; contract lint planned |
| PRD-005 | RFID/LPR/loop via adapters; edge local workflow; cloud management/analytics | 02; 06; 11 | Device adapter contract tests; observation ingest ≠ visit (planned) |
| PRD-006 | RCC Live/Exception/Admin; Teacher classroom vs pickup permissions; ParentView; displays | 07; 08; 09; 10 | Role matrix in `ROLE_PERMISSIONS.md`; UI e2e M1+ |
| PRD-007 | Delegate SMS → one-time QR; scoped; expire/consume; rotating presentation preferred | 05; 09; INV-02 | Authorization consume-once tests; QR validate ≠ consume (planned) |
| PRD-008 | Carpool: each guardian + school approval; per-student evaluation; revocation | 01; 03 siblings/carpools; 04 | Carpool activation guards (M3); T05–T08 |
| PRD-009 | Car / bus / walker; remaining-student reconciliation | 01; 03 end of session; 07 | Session close requires dispositions (planned); T41–T42 |
| PRD-010 | Offline bounded; no replay of queued release/signal after reconnect; revalidate | 05 online/offline matrix; 06; INV-10 | Signal expired/stale epoch tests; reconnect suite T26–T28 |

## Invariants (specs/13)

| INV | Statement | Coverage now |
|-----|-----------|--------------|
| INV-01 | ≤1 handoff commit per student/session | DB unique partial index; API tests pending |
| INV-02 | ≤1 delegation consumption | `authorization.test.ts` |
| INV-03 | No tenant/school leakage | Isolation tests pending (need API+DB) |
| INV-04 | Enhanced handoff needs verification + authz | `studentDismissal.test.ts` |
| INV-05 | Standard omits mandatory driver verification | `studentDismissal.test.ts` |
| INV-06 | Staging readiness ≠ physical handoff | confirm_handoff blocked from ready |
| INV-07 | Exit auth cannot bypass unresolved dispositions | `batch.test.ts` |
| INV-08 | Duplicate/reordered events safe | Observation unique + planned dedupe tests |
| INV-09 | Old epochs cannot actuate | `signalCommand.test.ts` |
| INV-10 | Reconnect does not run stale commands | `signalCommand.test.ts` expired path |
| INV-11 | Revoke vs release race serialized | Protocol tests M2 (RG-011/014) |
| INV-12 | UI success only after durable authority | Client contract M1 |

## Mode and offline matrix (summary)

| Condition | Standard | Enhanced |
|-----------|----------|----------|
| Online healthy | Full local ops with policy checks | Full + verification + QR/delegation |
| WAN down, LAN ok | Queue/staging capture may continue under local creds; proposed default pauses automatic software release if policy freshness unproven | New Enhanced release commits and delegated pickups **stop** |
| LAN/edge down | Manual procedure; no successful queued handoff | Same |
| Reconnect | Revalidate; no stale replay | Same |

## Out of scope (do not implement as features)

Facial recognition, LLM predictive release, pickup bays, unattended physical traffic management, claimed integrations without vendor access (specs/01).
