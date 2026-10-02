# Engineering handoff

Task ID and requirement IDs: **TASK-P2-031c** — bind RCC Exceptions/Admin to the P2-031b routes. **RG-016 is not complete.**
Author and reviewer: RG RCC (implementer); reviewer: RG Coordinator
Repository branch and commit: `task/P2-031c-rcc-bind-api` — base `1c0ab35edd0a2a9f6ed6ccd1204a9bdf3e1fe99a`. Implementation `2ca50fb07cdea49361528f0d5ae41053cc861de7`.
Specification and contract revisions read: OpenAPI `/exceptions`, `/exceptions/{exceptionId}`, `/exceptions/{exceptionId}/resolve`, `/audit-events`, `/memberships` on tip `1c0ab35`; `services/cloud-api` route table and `exceptionsService` (read only, not edited); `docs/design/screens/rcc-exceptions.md`; `docs/design/screens/rcc-admin.md`.

## What is implemented
- RCC client calls the real paths with signed-synthetic Bearer and `X-School-Id` (P2-019). Tokens are not placed in the query string.
  - `GET /v1/exceptions?sessionId=`
  - `GET /v1/exceptions/{id}`
  - `POST /v1/exceptions` (client method only; the screen does not add a create form)
  - `POST /v1/exceptions/{id}/resolve`
  - `GET /v1/audit-events?sessionId=`
  - `POST /v1/memberships`
- Removed the stub that treated those routes as missing. HTTP 200 with zero rows is a real empty list. HTTP 404 is **not found** (unknown or other-school id) and is not shown as an empty queue or a successful export.
- Resolve still fail-closed: `rcc_operator` and `pickup_staff` do not send; only `exception_operator` sends. Stale and offline still do not send. A case stays open unless the server body has `status: resolved` and a success audit.
- Membership mutate is sent only for `school_admin`. Seeded Oak RCC remains `rcc_operator` + `pickup_staff`, so Resolve stays disabled for that actor. A membership 404 does not change roles.
- `expectedVersion` is forwarded only when `/v1/me` actually includes a membership version. It is not invented.
- P2-024 outcome labels are unchanged. Held and retained snapshot rows are still not Ready for pickup / Release authorized / Handed over.
- No pickup-bay UI. No live-signal toggle.

### Explicit non-claims
- **RG-016 is not complete.** No session-close wizard, no audit export job, no full Admin editors.
- **No :4000 smoke.** Verification is `tsc`/vite build and unit tests with a mocked `fetch`. The cloud-api process was not started.
- Does not close SEC-003. Did not edit `services/cloud-api` or OpenAPI. Did not seed `exception_operator`.

## Files changed
- `apps/rcc/src/api/client.ts`, `client.test.ts`, `types.ts`
- `apps/rcc/src/hooks/useOpsWorkspace.ts`
- `apps/rcc/src/components/ExceptionsWorkspace.tsx`, `AdminWorkspace.tsx`
- `apps/rcc/src/lib/exceptionBind.ts`, `exceptionBind.test.ts`, `auditTrail.ts`, `auditTrail.test.ts`
- `evidence/test-runs/2026-10-02-p2-031c-rcc-bind-api/`
- `evidence/handoffs/TASK-P2-031c-rcc.md`

## How to run / exact verification
```bash
cd /workspace/rideguard-wt-rcc-p2031c
git rev-parse HEAD
npm run build -w @rideguard/rcc
npm test -w @rideguard/rcc
```
Do not call port 4000 for this task.

## Observed results (2026-10-02 CT / America/Chicago)
- `npm run build -w @rideguard/rcc`: **PASS**
- `npm test -w @rideguard/rcc`: **PASS** — 12 files / **71** tests
- Evidence: `evidence/test-runs/2026-10-02-p2-031c-rcc-bind-api/`

## API gaps (blocked, not invented)
1. `/v1/me` does not return membership `version`. An existing-membership `POST /v1/memberships` therefore cannot send `expectedVersion` and the server returns 409 `VERSION_REQUIRED`. Roles stay unchanged. Do not invent version 1.
2. Default Oak actor is still `rcc_operator` + `pickup_staff`, so a successful resolve cannot be demonstrated without a different signed actor.
3. Admin export, devices, templates, jobs, and policy editors are still out of this slice. Export copy says nothing is downloaded.
4. Create-exception is bound on the client and not offered as a new screen control.

## Product-policy questions
None. Roles follow the assignment: read/create/audit for `exception_operator` | `rcc_operator` | `school_admin`; resolve is `exception_operator` only; membership write is `school_admin` only.

## Residuals
1. RG-016 remains open.
2. Membership compare-and-swap needs a version on the read model before a school admin can update an existing staff row.
3. No live smoke against cloud-api.

## Rollback
- Revert the branch commits on `task/P2-031c-rcc-bind-api`.

## Next owner
- **RG Coordinator** for integrate. Do not treat this bind as RG-016 done.

## Readiness stage
**simulated** — local RCC client and unit tests. Not field-tested. Not a :4000 demo.

## Tip stamp
Implementation `2ca50fb07cdea49361528f0d5ae41053cc861de7`. This stamp commit records that SHA. RG-016 is not complete. No :4000 smoke.
