# Engineering handoff

Task ID and requirement IDs: **TASK-P2-036** — bind existing RCC Exceptions/Admin to the approved RG-016 grant and resolve flow. **RG-016 is not complete.**
Author and reviewer: RG RCC (implementer); reviewer: RG Coordinator
Repository branch and commit: `task/P2-036-rcc-exception-assign` — base `abeffcc863b1ce483263228606bd024961ff2eeb`. Implementation `f26e2db384d082f0718a98b0df3005ef30ac3a7f`.
Specification and contract revisions read: OpenAPI `GET /v1/me` membership `version`, `POST /v1/memberships`, `POST /v1/exceptions/{id}/resolve`, `GET /v1/audit-events` on tip `abeffcc`; `services/cloud-api/test/exceptions-api-p2-036.test.ts` (read only); `docs/design/screens/rcc-exceptions.md`; `docs/design/screens/rcc-admin.md`.

## What is implemented
- School admin assigns `exception_operator` to the separate synthetic user from the P2-036 API test, `33333333-3333-4333-8333-3333333333a6` (`SYNTH_OPERATOR` / `OAKRIDGE.actorSyntheticExceptionCover`). The target is not the signed actor and is not Oak `userOakRcc` (`33333333-3333-4333-8333-333333333301`).
- `POST /v1/memberships` sends `expectedVersion` from that user's `GET /v1/me` membership `version` at the signed school. If the version is missing, the client does not send and does not invent one.
- Oak `rcc_operator` + `pickup_staff` still does not send `POST /v1/exceptions/{id}/resolve`. `exception_operator` does. Resolve permissions are unchanged.
- Success audits for `assign_role` and `exception_resolve` render on the existing audit strip (who, when, action, outcome, before → after).
- No local role switcher. No pickup-bay UI. No live-signal toggle. No session-close, secondary-review endpoint, or resolution map.
- Other-school 404 and version-conflict 409 stay on the existing error path. A 409 sets the conflict banner and does not replay the write.

### Explicit non-claims
- **RG-016 stays open** until Security reviews. This slice does not close it.
- **No role switcher.** The signed actor is still `VITE_ACTOR_ID` (default Oak RCC).
- **Oak `userOakRcc` is not granted `exception_operator`** by this client. Seed was not edited.
- Did not edit `services/cloud-api` or OpenAPI. Did not push. Did not open a PR. Did not call ports 4000 or 5173.

## Files changed
- `apps/rcc/src/lib/exceptionAssign.ts`, `exceptionAssign.test.tsx`
- `apps/rcc/src/api/client.ts` (`forActor` reader; does not copy the signed token), `oakridge.ts`
- `apps/rcc/src/hooks/useOpsWorkspace.ts`
- `apps/rcc/src/components/AdminWorkspace.tsx`, `ExceptionsWorkspace.tsx`, `AuditStrip.tsx`
- `apps/rcc/src/lib/auditTrail.ts`
- `evidence/test-runs/2026-10-03-p2-036-rcc-exception-assign/`
- `evidence/handoffs/TASK-P2-036-rcc.md`

## How to run / exact verification
```bash
cd /workspace/rideguard-wt-rcc-p2036
git rev-parse HEAD
npm run build -w @rideguard/rcc
npm test -w @rideguard/rcc
```
Do not start the shared demo on port 5173. Do not call port 4000 for this task.

## Observed results (2026-10-03 CT / America/Chicago)
- `npm run build -w @rideguard/rcc`: **PASS**
- `npm test -w @rideguard/rcc`: **PASS** — 13 files / **78** tests
- Evidence: `evidence/test-runs/2026-10-03-p2-036-rcc-exception-assign/`
- Tests cover: Oak `rcc_operator` does not send resolve; `exception_operator` does; school_admin assignment uses `expectedVersion` from the cover user's `/v1/me` membership.version; success audit rows render for assignment and resolve; the grant user id is never `userOakRcc`.

## API gaps (blocked, not invented)
1. `33333333-3333-4333-8333-3333333333a6` is inserted by the P2-036 API test. It is not in the Oak seed. This client does not add the user or a starting `pickup_staff` membership. If `GET /v1/me` for that id fails or has no `version`, assignment is not sent.
2. One signed actor per session. Demonstrating assign and resolve together still needs school_admin for the grant and the cover user for resolve. This UI will not switch them.
3. Admin export, devices, templates, jobs, and policy editors stay out of this slice.

## Product-policy questions
None. Resolve stays `exception_operator` only. Membership write stays `school_admin` only.

## Residuals
1. RG-016 remains open for Security review.
2. No live smoke against cloud-api.
3. Seed still has no exception-operator membership. That is intentional.

## Rollback
- Revert the branch commits on `task/P2-036-rcc-exception-assign`.

## Next owner
- **RG Coordinator** for integrate. Do not treat this bind as RG-016 done.

## Readiness stage
**simulated** — local RCC client and unit tests with mocked fetch. Not field-tested. Not a :5173 or :4000 demo.

## Tip stamp
Implementation `f26e2db384d082f0718a98b0df3005ef30ac3a7f`. This stamp commit records that SHA. RG-016 is not complete. No role switcher. Oak RCC is not granted `exception_operator`.
