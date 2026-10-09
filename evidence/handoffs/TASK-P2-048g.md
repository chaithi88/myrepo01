# TASK-P2-048g: contract fixes (CROSS_SCHOOL_DENIED, GET /dismissals roles, 413, hold RESTRICTION_DETAIL_FORBIDDEN)

Base: `0fbfd3a` (main). Branch `task/P2-048g-contract-fixes`. Local only, not pushed, no remotes (D02). Synthetic only. Docs/contracts only: no product code, cloud-api, apps or database touched. RG-016 and SEC-004 stay open. G1 unchanged. O1 (`visitId` optional) and O3 (same-owner reassign) not touched (with Chandra).

## 1. CROSS_SCHOOL_DENIED (QA O2)
- Source: `services/cloud-api/src/auth/actor.ts` `resolveActor`. Fires 403 `CROSS_SCHOOL_DENIED` when the caller has no `membership` row at `X-School-Id` or it has `deactivated_at` set. Every handler calls `resolveActor` before `requireRole`, so it precedes `ROLE_DENIED`. Applies to every `/v1` route except `/health` and public `/claims/*`. Membership at X-School-Id + other-school exception id ⇒ route's 404 `NOT_FOUND`.
- Probed (scratch script, not committed): Oak admin with Pine header on `POST /exceptions/{id}/owner`, `GET .../eligible-owners`, `GET /exceptions` ⇒ 403 `CROSS_SCHOOL_DENIED`; Oak classroom_staff on eligible-owners ⇒ 403 `ROLE_DENIED`.
- Contract: global rule on shared `components/parameters/SchoolIdHeader` and `components/responses/Forbidden`; named explicitly on the 403 of owner, eligible-owners, `GET/POST /exceptions`, `GET /exceptions/{id}`, resolve, resolution-proposals, secondary-review, secondary-approvals, `GET /dismissals`, hold, snapshot, SSE events.

## 2. GET /dismissals roles (Security NEW-3)
- `LIVE_SESSION_READ_ROLES` (`services/cloud-api/src/auth/roles.ts`): `school_admin`, `rcc_operator`, `classroom_staff`, `pickup_staff`, `enhanced_verifier`, `exception_operator`.
- `GET /dismissals`, snapshot and SSE events all name this set; guardian and device_adapter ⇒ 403 `ROLE_DENIED`. "any resolved actor" removed.
- **Ahead of the server until Backend P2-056:** at 0fbfd3a the route has no `requireRole`; probe: Oak guardian ⇒ 200 with rows (snapshot ⇒ 403 ROLE_DENIED).

## 3. 413
- Limit: Fastify default `bodyLimit` 1048576 bytes; `services/cloud-api/src/app.ts` sets no override; no custom code anywhere in cloud-api.
- Approach: shared `components/responses/PayloadTooLarge` (413, `ErrorBody`), `$ref`'d on all 38 operations with a `requestBody` (incl. `/claims/*` presentations); none on body-less operations. No `code` frozen (Fastify internal is `FST_ERR_CTP_BODY_TOO_LARGE`); clients key on 413.
- **Server drift:** probe with a 1048586-byte JSON body on `POST /v1/sessions` ⇒ **500 `{"code":"INTERNAL","message":"Unexpected server error","requestId":...}`**, even unauthenticated. Cause: `setErrorHandler` in `routes/register.ts` maps every non-`ApiError` to 500. Same for malformed JSON (`{bad` ⇒ 500 INTERNAL; expected 400) — out of scope, reported only.
- Decision for Coordinator: freeze a code (suggest `PAYLOAD_TOO_LARGE`) when Backend implements; contract left code-agnostic to avoid inventing one.

## 4. RESTRICTION_DETAIL_FORBIDDEN on hold
- Trigger keys (existing server set: `sessionService` `CUSTODY_TEXT_KEYS`, `exceptionsService` `rejectUnknownKeys`): `restrictionDetail`, `custodyNarrative`, `custodyText`, `custodyDetail`, `narrative`. Key-based; `reason` text not scanned.
- Contract: hold 422 now lists `RESTRICTION_DETAIL_FORBIDDEN`, plus E1 note in the hold description. `HoldDismissalRequest` unchanged (`additionalProperties: false`, no custody keys).
- Retain stays out of OpenAPI. Doc + handoff note that the server's retain endpoint must reject the same keys with the same code.
- **Server drift:** at 0fbfd3a neither hold nor retain checks these keys (Security P2-055s 4a: 200, values dropped). Ahead of the server until P2-056.

## Other drift noted (not changed)
- Several operations in OpenAPI (e.g. `POST /sessions`, `/observations`, `/visits/{id}/resolve`, `/batches*`, staging/handoff routes) do not list the `SchoolIdHeader` parameter although the server requires it; the shared header note covers them, parameter lists not edited.

## Tests
`npm test -w @rideguard/contracts`: exit 0, **102/102** (was 95; +7).
- Fixtures: `hold-dismissal-request.valid.json` (accepted), `hold-dismissal-request.restriction-detail.invalid.json` (rejected by `HoldDismissalRequest`).
- Checks: CROSS_SCHOOL_DENIED + ROLE_DENIED on owner/eligible-owners and CROSS_SCHOOL_DENIED on 11 more routes + shared notes; `/dismissals`/snapshot/SSE name LIVE_SESSION_READ_ROLES (cross-checked against roles.ts), deny guardian/device_adapter with ROLE_DENIED, no "any resolved actor", P2-056 note; PayloadTooLarge exists (1 MiB, ErrorBody, drift) and is on exactly the 38 body operations; hold 422 RESTRICTION_DETAIL_FORBIDDEN with the five keys; no retain path; owner/eligible-owners unchanged.

## Files
- `packages/contracts/openapi/openapi.yaml`
- `packages/contracts/scripts/validate-schemas.mjs`
- `packages/contracts/fixtures/responses/hold-dismissal-request.{valid,restriction-detail.invalid}.json`
- `docs/architecture/RG016_SESSION_CLOSE_AND_RESOLUTIONS.md` (P2-048g section)
- `evidence/handoffs/TASK-P2-048g.md`
