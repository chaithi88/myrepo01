# Engineering handoff

Task ID: **TASK-P2-078** (+ **P2-078b** follow-on), Teacher checkpoint UI for Option A guardian arrival
Author and reviewer: RG Teacher (implementer). Reviewer: RG Coordinator.
Branch: `task/P2-078-teacher-guardian-arrival`.
- Original base (P2-078): `a6110a4` (P2-076 contracts).
- Rebased onto: `74b73d823c67d85317eb05188f29f917e15e6b50` (main tip with P2-077 + P2-077b).
- P2-078b impl: `33cffb59f1c7b95807ad154750ea094fa26606ba`. Tip = evidence commit after this file.
Worktree: `/workspace/rideguard-wt-teacher-p2078`

## Backend dependency (resolved on main)
- **P2-077** `POST /v1/visits/{visitId}/guardian-arrival` — on main.
- **P2-077b** `GET /v1/visits/{visitId}/students/{studentId}/guardians` (`listVisitStudentGuardians`) — on main.
- Migration **0017** (`visit_party.actor_role` / `source`) — additive; **not** applied to the demo DB. Isolated integration DBs get it via sql.js additive columns on open.

## What changed (apps/teacher-web only)

### P2-078b (this follow-on)
- **Removed** the synthetic seed guardian catalog completely.
- `listVisitStudentGuardians` client + types (`EligibleGuardian`, `VisitStudentGuardiansResponse`).
- `GuardianArrivalPanel` loads guardians from the GET; confirms only when `confirmable:true`.
- Restricted → `displayHint` / **See office** (no detail).
- UI driven by `partyRecorded` + `arrivalConfirmed` (refresh list after POST).
- **404 / 5xx / network** on the list → honest **Guardian list unavailable** — never falls back to synthetic data.
- POST guardian-arrival unchanged (body `{studentId,guardianUserId}`; no authority granted).

### Constraints (unchanged)
- Arrival does not enable handoff or clear holds (response flags + client guards).
- No GPS / geofence / hardware / QR bypass / Parent writes.
- Enhanced checkpoint only; Standard does not show the action.
- Roles: `pickup_staff` | `enhanced_verifier`.

## Verification
Evidence (078b): `evidence/test-runs/2026-10-15-p2-078b-teacher-guardian-arrival/`
Prior (078, pre-Backend): `evidence/test-runs/2026-10-15-p2-078-teacher-guardian-arrival/`

| Check | Result |
|-------|--------|
| typecheck | PASS |
| unit | **99/99** |
| next build | PASS |
| integration | **9/9** on temp `:4179` (list + fresh Avery confirm + ROLE_DENIED; migrations on isolated DB) |

## Gaps
1. Demo DB may lack migration 0017 — UI shows **guardian list unavailable** on 404/5xx rather than inventing data.
2. No staff list outside visit/student scope (by design of P2-076b).
3. Q1–Q4 from P2-076 still open. **RG-016** and **SEC-004** stay open.

## Non-claims
- No merge, no push. No G1. Synthetic only.
- Ports **3002** and **4000** not called. Temp **4179** only; process killed and DB deleted.
- `services/cloud-api` not edited.

## Tip stamp
