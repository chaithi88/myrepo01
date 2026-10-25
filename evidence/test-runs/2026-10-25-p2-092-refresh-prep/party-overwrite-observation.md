# Observation: QR validate overwrites an existing guardian visit_party row (P2-092)

Basis: **static code read at main 1fe6030**. No live probe was run, because a probe would write to the demo DB.
Live state that would be affected: visit `bbbb2222-2222-4222-8222-222222222211`, student Jordan (…4404), with Avery's guardian row from P2-089. See `probes/r10-visit-guardians-rcc-pickup.json`.

Code: `services/cloud-api/src/services/authorizationProtocolService.ts`, `recordDelegateVisitParty()` (≈ lines 271–305, P2-059c).
On a valid `POST /v1/qr-presentations/validate`, if a `visit_party` row already exists for (visit_id, student_id), it runs
`UPDATE visit_party SET delegation_id = ?, guardian_user_id = NULL, actor_id = ?, recorded_at = ? ... WHERE id = ?`,
replacing the guardian row with the delegate. No conflict error is raised.

Asymmetry: the guardian-arrival route goes the other way. Per `packages/contracts/openapi/openapi.yaml` ≈ line 1172 and
`guardianArrivalService.ts:74`, it returns 409 `VISIT_PARTY_CONFLICT` and keeps the existing row when a delegate row exists.
So delegate-after-guardian silently overwrites, while guardian-after-delegate is rejected.

Status: possible defect, for Backend/Security triage. DevOps made no change.
Demo mitigation (runbook §7b step 3): run the delegate demo on a fresh visit, or after the guardian demo.
