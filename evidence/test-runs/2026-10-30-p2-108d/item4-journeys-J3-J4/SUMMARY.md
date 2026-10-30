# TASK-P2-091 e2e journey run

- Commit under test: `66775d3804332016236a825d12a803d1216e9502` (worktree HEAD `66775d3804332016236a825d12a803d1216e9502`)
- DB driver: pg (cloud-api /health persistence=pg)
- PostgreSQL: PostgreSQL 18.4 on x86_64-pc-linux-gnu on 127.0.0.1:55480
- cloud-api: http://127.0.0.1:4185 (AUTH_MODE=signed-synthetic, real HTTP)
- Teacher web: not started
- Started: 10/30/2026, 14:12:45 CDT; ended: 10/30/2026, 14:12:48 CDT
- Command: `bash tests/e2e-journeys/p2-091/run-p2091.sh 66775d3 J3,J4`
- Setup: ok
- DB isolation: one fresh DB per journey (all unique): rg_qa_p2091_j3_mvvcnho1, rg_qa_p2091_j4_mvvcnii1

## Totals

| passed | failed | skipped | not-run | total |
|---|---|---|---|---|
| 28 | 0 | 1 | 0 | 29 |

## passed (28)

| step | title | note |
|---|---|---|
| J3.01 | BEFORE reads: guardian plan detail + Parent Today pickup method + staff queue | OpenAPI getPickupPlan; specs/09 |
| J3.02 | Create bus change request -> 201 pending_school_review; response plan unchanged | OpenAPI createPickupPlanChangeRequest (bus -> pending_school_review, live plan not mutated) |
| J3.03 | During pending: plan detail still equals BEFORE; request listed for guardian and staff | OpenAPI listPickupPlanChangeRequests / listSchoolPickupPlanChangeRequests |
| J3.04 | Boundaries: rcc_operator cancel 403 ROLE_DENIED; other (restricted) guardian 403 NOT_REQUEST_OWNER/RELATIONSHIP_REQUIRED/PERMISSION_DENIED or 409 PICKUP_RESTRICTED; Pine admin-school 404 | OpenAPI cancel "Who" + 403/404 descriptions |
| J3.05 | Stale expectedVersion -> 409 STALE_VERSION, nothing written | OpenAPI cancel concurrency (CAS on version) |
| J3.06 | Guardian cancels own pending request -> 200 cancelled; plan in response = BEFORE; reason kept, cancelReason stored, decidedBy = guardian | OpenAPI cancel transitions + audit fields |
| J3.07 | Idempotency: same key + same body -> 200 replay; same key + different body -> 409 IDEMPOTENCY_CONFLICT | OpenAPI cancel ("Same Idempotency-Key + same body replays 200"; reuse with different body IDEMPOTENCY_CONFLICT) |
| J3.08 | Terminal: cancel again -> 409 ALREADY_DECIDED; admin decide(approve) after cancel -> 409 ALREADY_DECIDED, plan not applied | OpenAPI cancel/decide (first writer wins) |
| J3.09 | AFTER reads: plan detail identical to BEFORE (planId, method, version, window); Parent Today method unchanged; staff history shows cancelled | OpenAPI cancel ("Live pickup_plan.method is unchanged ... never applied"); specs/09 |
| J3.10 | Change-request DTO createdAt/decidedAt are ISO date-time | OpenAPI PickupPlanChangeRequest (createdAt/decidedAt format date-time, UTC) |
| J4.01 | school_admin creates + starts a Standard session (next CT day) -> 201 draft, then started | OpenAPI createSession/startSession |
| J4.02 | RCC opens an exception on that session (no owner) -> 201 open, secondaryReviewerRequired | OpenAPI createException; P2-059a |
| J4.03 | eligible-owners lists only school_admin/exception_operator holders (not pickup-only, not userOakRcc) | P2-059a eligible owners |
| J4.04 | Owner -> pickup_staff user -> 422 OWNER_NOT_ELIGIBLE; userOakRcc -> 422 OWNER_NOT_ELIGIBLE; case unchanged | P2-059a (OWNER_NOT_ELIGIBLE; userOakRcc not eligible) |
| J4.05 | Owner route by rcc_operator -> 403 ROLE_DENIED (owner change is admin/exception_operator only) | P2-059a owner route roles |
| J4.06 | school_admin grants exception_operator to the verifier via POST /v1/memberships (throwaway DB) -> 200; eligible-owners now lists them | OpenAPI createMembership (VERSION_REQUIRED pattern); P2-059a |
| J4.07 | Admin assigns owner = exception_operator -> 200 (grants nothing); same owner again -> 409 OWNER_UNCHANGED | P2-059a (grantsRoles/grantsReleaseAuthority false; OWNER_UNCHANGED) |
| J4.08 | Secondary review: proposal (owner/exception_operator) 201 authorizesResolution false; self-approval 403 SELF_APPROVAL_FORBIDDEN; classroom_staff 403 ROLE_DENIED | OpenAPI resolution-proposals / secondary-approvals (B1) |
| J4.09 | Independent approval by school_admin -> 201 valid; secondary-review approvedForCurrentRevision true, authorizesResolution false | OpenAPI secondary-approvals/secondary-review |
| J4.10 | Ownership change invalidates the approval (row kept, valid false) | P2-059a "Any ownership change invalidates ... approvals ... stay in history as invalidated" |
| J4.11 | Close refusals: rcc_operator 403 ROLE_DENIED; no expectedVersion 409 VERSION_REQUIRED; no ack 409 ACKNOWLEDGEMENT_INCOMPLETE; session unchanged | OpenAPI closeSession (role, version, acknowledgements) |
| J4.12 | Close with acknowledgement -> 200 closed; immutable report; case stays open; holds not cleared | OpenAPI closeSession (acknowledgement effects; result) |
| J4.13 | After close: owner change 409 SESSION_CLOSED; second close 409 ALREADY_CLOSED | P2-059a SESSION_CLOSED; OpenAPI closeSession ALREADY_CLOSED |
| J4.14 | Reopen: rcc 403 ROLE_DENIED; admin 200 reopened with consts (no replay/restore/handoff change; report unchanged) | OpenAPI reopenSession consts |
| J4.15 | Reopen again -> 409 NOT_CLOSED; second close -> 200 with a NEW closureReportId | OpenAPI reopen NOT_CLOSED; close of reopened session inserts another report |
| J4.16 | Enhanced session with a ready student cannot close -> 409 DISPOSITION_INCOMPLETE\|RECONCILIATION_INCOMPLETE; unchanged | OpenAPI closeSession preconditions |
| J4.17 | Cross-school: Pine RCC with X-School-Id Oak -> 403 CROSS_SCHOOL_DENIED; with Pine header on Oak session snapshot -> 404; Oak visit reserve -> 404 NOT_FOUND | specs/12 tenant isolation; AMB-3/P2-088c cross-school reserve 404 |
| J4.18 | Role boundaries: guardian snapshot 403; classroom_staff reserve 403 ROLE_DENIED; guardian handoff 403; pickup_staff audit-events 403 | specs/18 role matrix; OpenAPI ROLE_DENIED |

## failed (0)

_none_

## skipped (1)

| step | title | note |
|---|---|---|
| J4.19 | Pickup-only actor retains a HELD student | OPEN-RETAIN-HELD (awaiting Chandra) |

## not-run (0)

_none_

## Per journey

- J3: db `rg_qa_p2091_j3_mvvcnho1`, API log `logs/api-J3.txt`, 10/30/2026, 14:12:45 CDT → 10/30/2026, 14:12:46 CDT
- J4: db `rg_qa_p2091_j4_mvvcnii1`, API log `logs/api-J4.txt`, 10/30/2026, 14:12:46 CDT → 10/30/2026, 14:12:48 CDT

## Evidence

- `results.json` (machine-readable, all steps)
- `http-bodies.jsonl` (every request/response; tokens redacted)
- `logs/api-*.txt` (cloud-api stdout/stderr per journey)
- `logs/migrate.txt` (real infra/tcp-postgres/migrate.mjs output per journey DB; strict, nothing swallowed)
- `logs/teacher-web.txt`, `logs/browser-J1B.txt`, `screens/J1B-*.png`, `logs/browser-J2B.txt`, `screens/J2B-*.png` (Teacher UI journeys)
