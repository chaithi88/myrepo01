# TASK-P2-048i: contract matches the server after P2-056 and P2-050e (docs only)

Base: `3165a8e` (main). Branch `task/P2-059a-contracts`, commit 1 of 2 (P2-059a follows on the same branch). Local only, not pushed, no remotes (D02). Synthetic only. Edited only `packages/contracts`, `docs/architecture/RG016_SESSION_CLOSE_AND_RESOLUTIONS.md` and this handoff. No product or server code. RG-016 and SEC-004 stay open. G1 unchanged.

Every item was verified in `services/cloud-api` before it was documented.

## 1. 413 `PAYLOAD_TOO_LARGE`
- Server: `src/routes/register.ts` `setErrorHandler`: `FST_ERR_CTP_BODY_TOO_LARGE` → 413 `errorBody('PAYLOAD_TOO_LARGE', 'Request body exceeds the 1 MiB limit', requestId)`. Test: `test/security-fixes-p2-056.test.ts` "body over 1 MiB → 413 PAYLOAD_TOO_LARGE".
- Contract: `components/responses/PayloadTooLarge` now freezes `code: PAYLOAD_TOO_LARGE` (description + example); the 500 `INTERNAL` drift note is removed. The server emits exactly this code: **no drift**.

## 2. 400 `VALIDATION` (malformed JSON, `__proto__`, empty body)
- Server: same handler maps `FST_ERR_CTP_INVALID_JSON_BODY` and `FST_ERR_CTP_EMPTY_JSON_BODY` → 400 `VALIDATION` ("Request body is not valid JSON"). Fastify 5.12 raises `FST_ERR_CTP_INVALID_JSON_BODY` for a `__proto__` key. P2-056 test covers `{bad`, truncated object, `[1, 2`, `{"__proto__": …}` and `''` on hold, retain, sessions, proposals, approvals, owner; nothing written.
- Contract: new shared `components/responses/MalformedJsonBody` (ErrorBody, example `VALIDATION`), `$ref`'d as `'400'` on 35 body operations; the three that already had a 400 (`POST /imports`, resolution-proposals, owner) name `VALIDATION` + MalformedJsonBody in their 400 text; retain has its own 400 list. 39 body operations in total.
- Noted: `VALIDATION` is 400 for body parse problems and 422 for field validation on existing routes. Unchanged.

## 3. `X-School-Id`
- Server: every `/v1` route except `/health` and `/claims/*` calls `resolveActor`, which needs `X-School-Id` (400 `SCHOOL_SCOPE_REQUIRED`, 403 `CROSS_SCHOOL_DENIED`).
- Contract: `SchoolIdHeader` added to the 14 operations that omitted it: `POST /sessions`, `/sessions/{id}/start`, `/observations`, `/visits/{id}/resolve`, `/visits/{id}/driver-verifications`, `/batches`, `/batches/{id}/lock`, `/batches/{id}/stage`, `/batches/{id}/authorize-exit`, `/dismissals/{id}/acknowledge-staging`, `/dismissals/{id}/ready`, `/dismissals/{id}/handoff`, `/dismissals/{id}/confirm-physical-handoff`, `/qr-presentations/validate`. Now on all 59 non-`/claims` operations (including retain), none on `/claims/*`. Docs only.

## 4. `POST /dismissals/{dismissalId}/retain` (as built)
- Server: `register.ts` route + `dismissalService.retainDismissal`.
- Roles: `requireRole(actor, DISMISSAL_HOLD_RETAIN_ROLES)` = `pickup_staff`, `rcc_operator` (`auth/roles.ts`). `exception_operator` and `school_admin` get 403 `ROLE_DENIED`. **exception_operator gets no retain access** (server does not grant it).
- Body: `{expectedVersion, reason, responsibleStaffId, safeDisposition}` (`RetainDismissalRequest`, all required, `additionalProperties: false` like hold).
- Response: `{...toDto, disposition: 'retained', reason, responsibleStaffId, safeDisposition}` → `RetainDismissalResponse` = `DismissalRow` + required detail, `state` `dismissed_other_method`, `disposition` `retained`. Audit `retain_dismissal`; no event.
- Errors (in server order): 403 `ROLE_DENIED` (after 403 `CROSS_SCHOOL_DENIED`); 400 `BAY_FORBIDDEN`; 422 `RESTRICTION_DETAIL_FORBIDDEN` (`restrictionDetail`, `custodyNarrative`, `custodyText`, `custodyDetail`, `narrative`; before any write); 400 `IDEMPOTENCY_KEY_MISSING`; 409 `IDEMPOTENCY_KEY_REUSE` (retain uses `beginIdempotent` directly, not the `IDEMPOTENCY_CONFLICT` wrapper); 400 `REASON_REQUIRED` / `RESPONSIBLE_STAFF_REQUIRED` / `SAFE_DISPOSITION_REQUIRED`; 422 `RESPONSIBLE_STAFF_INVALID` (P2-050d, hold's check); 404 `DISMISSAL_NOT_FOUND` / `SESSION_NOT_FOUND`; 409 `VERSION_CONFLICT` (missing or stale `expectedVersion`, domain guard) / `INVALID_TRANSITION` (from `handed_over`, `absent`, `dismissed_other_method`); 400 `VALIDATION` (malformed body); 413 `PAYLOAD_TOO_LARGE`.
- Inconsistencies recorded, not changed: retain `REASON_REQUIRED` is **400** (exception routes use 422); `IDEMPOTENCY_KEY_REUSE` vs `IDEMPOTENCY_CONFLICT`.
- **C3 stays blocked.** `retain_missing_student` remains `blocked` / `WORKFLOW_MISSING` / `underlyingWorkflow: null`. Resolve, `ExceptionResolutionAction` and the doc now say the dismissal route exists but is not an approved exception-resolution workflow. Validation: every "no retain path" check (P2-041c, P2-041d, P2-050c, P2-048e, P2-048g) replaced with `assertRetainContractedC3Blocked` (path exists, roles pickup_staff/rcc_operator, no exception_operator, C3 row blocked WORKFLOW_MISSING).

## 5. Pre-P2-056 notes removed, server confirmed
- `GET /v1/dismissals`: `requireRole(actor, LIVE_SESSION_READ_ROLES)` ✔.
- 413 and 400 mappings in `register.ts` ✔.
- hold and retain: `assertNoCustodyText(req.body)` before idempotency/any write ✔.
- Removed the "ahead of the server" text from `GET /dismissals`, hold, `PayloadTooLarge`, the info block, and the RG016 doc P2-048g section. **No remaining mismatch** for these items.

## 6. `POST /exceptions` create codes
- Server: `exceptionsService.assertCreateParticipants`: 422 `OWNER_NOT_STAFF` (owner has no active staff membership, or `app_user.deactivated_at` set) and 422 `REVIEWER_NOT_QUALIFIED` (reviewer lacks exception_operator/school_admin or is deactivated). Checked before and inside the write.
- Contract: both listed on create 422.

## Server text drift (reported, not changed)
- cloud-api `exceptionsService.ts` C3 row `missing_student` `blockReason`: "POST /dismissals/{dismissalId}/retain is not in OpenAPI"; RCC `apps/rcc/src/lib/c3Actions.ts` `RETAIN_BLOCK` copy says the same. Stale wording only; the block is still correct. Contract fixture `c3-resolution-map.json` wording updated (`blockReason` is a free string, not frozen).

## Tests
- `npm test -w @rideguard/contracts`: exit 0, **115/115** (was 102; +13 P2-048i checks).
- New fixtures: `retain-dismissal-request.valid.json`, `retain-dismissal.response.json` (accepted); `retain-dismissal-request.custody-narrative.invalid.json`, `retain-dismissal-request.no-safe-disposition.invalid.json`, `retain-dismissal.not-dismissed-other.invalid.json`, `retain-dismissal.no-safe-disposition.invalid.json` (rejected).
- Contract-reading cloud-api tests (`security-fixes-p2-056`, `dismissal-hold-detail-p2-050b`, `disassoc-owner-p2-048b`, `event-payloads-p2-042b`, `eligible-owners-p2-048f`): see final report (run against this commit, read-only).

## Files
- `packages/contracts/openapi/openapi.yaml`
- `packages/contracts/scripts/validate-schemas.mjs`
- `packages/contracts/fixtures/responses/c3-resolution-map.json` (missing_student blockReason wording)
- `packages/contracts/fixtures/responses/retain-dismissal*.json` (6 new)
- `docs/architecture/RG016_SESSION_CLOSE_AND_RESOLUTIONS.md` (C3 table, P2-050c/P2-048g notes, new P2-048i section)
- `evidence/handoffs/TASK-P2-048i.md`
