# TASK-P2-123k-b — Backend AU-3, C10 runtime, NF-24, NF-19

Local only. No push, no merge. Worktree `/workspace/rideguard-wt-backend-P2-123k`, branch `task/P2-123k-ar-au-nf24`.
Tip `09d16982dd88d7d1b4992e760d9265ffa973b41a` (04:11:41 CST).
Rebased onto current main `a23c0004230e1c260b323739acf01a53548ae018` (Merge P2-125s4 Security) at 04:05:50 CST; recorded. The rebase was clean (8 commits replayed). One follow-up commit after the rebase (`09d16982`) switched CAS routes to OrReplay.

America/Chicago (UTC-6). Synthetic data only. Lockfile unchanged. npm ci 03:47:06 CST on recorded start base `6de3764927c70b23417e147965e8c0ceade03429` (Coordinator had merged P2-123h-partial and P2-123k-a). Security’s P2-125s4 already ran on a23c0004; this tip is based on that SHA.

## C10 — runtime forbiddenPayloadKeys (done first)

Security P2-125s4 found C10 still open in runtime: 123k-a only noted Architect catalogs. `insertSuccessAuditEvent` in `services/cloud-api/src/util/auditEvent.ts` had no denylist.

Failing tests first (`c10-forbidden-payload-p2-123k.test.ts`): every catalog key, UPPER and snake_case/camelCase variants, nested objects and arrays, must be rejected and write no row; a legal payload still stores. Official 3-driver before 03:58:47–03:58:49 CST 6/3/3 EXIT 1. After 03:59:06–03:59:08 CST 6/6/0 EXIT 0.

Runtime list uses the exact 26 Architect spellings from both catalogs, matched after normalizing away non-alphanumerics and case, walked recursively through objects and arrays. A hit throws `ForbiddenAuditPayloadError` with the key name only (secret value is not echoed). The INSERT does not run, so the calling transaction rolls back. Contracts were not edited.

AU-3 official 3-driver with the widened guard 03:59:16–03:59:20 CST 33/33/0 EXIT 0. P2-125s4 audit probe P payload: “exact catalog key sets, no forbidden key (catalog 26 + widened 13)” PASS on sql.js, PGlite, and pg.

Raw SQL audit emitters that snapshot a full table row (for example takeover’s `visit_party` including `guardian_user_id`) were not retrofitted; applying the guard there would reject existing legal snapshots. Only `insertSuccessAuditEvent` (AU-1/2/3) uses the runtime list.

## AU-3 — eight success events

Per TASK-P2-120g.md items 4–14. Same transaction, only when `changes === 1`, server canonical ids, no refusal audits, no retention/purge, payloads pass the widened forbiddenPayloadKeys list.

Events: `dismissal.release_authorized`, `dismissal.physical_handoff_confirmed`, `session.started`, `guardian_invitation.created`, `.accepted` (audits on first acceptance even if state stays `pending_school_approval`), `.approved` (`relationshipId` + `relationshipCreated`, including existing-relationship `false`), `.denied` (constant `invitation_denied`, never body.reason), `.updated` (import existing-open UPDATE, no note/permissions). Import create/edit uses the real importing actor.

Official 3-driver before (product stashed) 03:53:32–03:53:36 CST 33/0/33 EXIT 1. After 03:53:43–03:53:47 CST 33/33/0 EXIT 0. pg races: double start 12/4, double confirm and confirm-vs-hold 8/3, accept-vs-deny and approve-vs-deny 12/4, exactly one event on the winner. Audit-failure injection on start rolls the mutation back. Replays and refusals write no new AU-3 row. Existing `create_session` stays one row on start.

Item 6 optional `after_state` from 120f was not added. C9 remains OPTIONAL, held for Chandra (s4-audit still FINDING: rcc_operator can read the free-text revoke reason).

## NF-24 — bare completeIdempotent

Official 3-driver before 03:56:11–03:56:14 CST 9/6/3 EXIT 1: pg same-key overlap on session create, pickup change-request create, and exception create returned 500 and/or left two rows. sql.js and PGlite already serialized (6/6).

201 creates use `createIdempotentInTx` (session, visit, driver-verifications, batch, invitation with `invitationIdempotencyBody`, change-request, delegation, import, exception). A same-key loser rolls back and replays; official after (and after the CAS adjustment) 9/9/0 on 3 drivers, 0 5xx, one effect row.

CAS / 200 (and proposal/secondary-approval 201) transition routes use `beginIdempotent` early replay plus `completeIdempotentOrReplay` after the service write. Wrapping those handlers in `createIdempotentInTx` opened a request-level transaction that hook-injected concurrent operations joined (same TxScope call chain), which broke existing P2-058, P2-056 NEW-2, invitation CAS, and P2-110 P-C tests. OrReplay after the write still turns a same-key unique violation into a replay, never a 500, and leaves the pre-check/write window intact. Follow-up commit `09d16982`. Isolated re-run of those files 04:11:08–04:11:23 CST 109/109/0.

`returnToClass` and `takeoverGuardianArrival` no longer call `completeIdempotent` inside their domain transaction (OrReplay inside that tx could commit one request’s write and return another’s body). Early `beginIdempotent` replay still runs the fail-closed preflight under the same locks; writes go through `createIdempotentInTx`. Unofficial 117/117 related tests 04:01:30–04:01:37 CST.

Membership assign stays `completeIdempotentOrReplay` after the write because the status is 200 or 201 (`createIdempotentInTx` takes a fixed status).

No remaining product `completeIdempotent(` call sites (only the helper definition).

## NF-19 — residual malformed ids

The 12 residual path routes and body fields from P2-125s3. Official 3-driver before 04:04:02–04:04:05 CST 6/2/4 EXIT 1 (sql.js already the existing 4xx; PGlite+pg 500 / 22P02). After 04:05:36–04:05:39 CST 6/6/0 EXIT 0.

Existing 4xx, no new codes:
- `POST /v1/sessions/:id/start` — `startSession` now uses `getSessionScoped` (404 `SESSION_NOT_FOUND`)
- `POST /v1/batches/:id/hold` — 404 `BATCH_NOT_FOUND` in `getBatchScoped`
- invitations approve/deny — 404 `INVITATION_NOT_FOUND`
- pickup-plans GET/change-request GET+POST (guardian) — 403 `RELATIONSHIP_REQUIRED` in `requireActiveRelationship`
- imports GET/preview/commit — 404 `IMPORT_NOT_FOUND` in `loadJob`
- exceptions GET and secondary-review — 404 `NOT_FOUND` via `loadCase`
- reserve-release missing/malformed `studentId` — 409 `STUDENT_MISMATCH` (after the existing 422 `VISIT_REQUIRED` when visitId is missing); malformed `visitId` — 404 `NOT_FOUND`. A non-UUID is not bound on a uuid column. UPPER of an existing id is unchanged (still 409 `VISIT_MISMATCH`, fails closed).
- handoff malformed `verificationId` — treated as unbound, existing 403 `DRIVER_VERIFICATION_REQUIRED` (not a new 4xx).

## S4-OBS-1 (left unchanged)

When revoke wins and a commit follows on the party route, the commit still returns 409 `VISIT_MISMATCH`. This was not a trivial, local change in code already being touched for this slice: the only `authorizationProtocolService` edit here was the reserve-release body UUID guard. Changing the party-commit error code would be a separate contract-sensitive behavior change. Noted, not fixed.

## Full suites, tsc, contracts

Owned tsc 04:06:40–04:06:42 CST EXIT 0.
contracts 04:06:42–04:06:43 CST passed=258 failed=0. No contract edits.

Official full sql.js+PGlite cloud-api 04:11:45–04:12:54 CST: 1560 tests, 1559 pass, 0 fail, 1 skip, EXIT 0. Date-independence files pass on this base.
Domain 25/25/0, device-adapters 19/19/0.
Envelope: 1604 tests, 1603 pass, 0 fail, 1 skip.

## Security regressions

PROBE_EXPECT=fixed; this worktree as PROBE_ROOT. Prefix `rg_sec_p2125s` for r2 probes, `rg_sec_p2125s2` for s2/s4 (s4 tests import s2 probe-db, which requires that prefix). All three drivers.

NF-14 5/5/0, authz-revision T1–T10+NF22 10/10/0 (T6/T7/T8 included), NF-18 24/24/0, NF-20 delegate 2/2/0, NF-21 repro 1/1/0, NF-20 races 16/16/0, P2-123e 5/5/0, NF-21 consistency 8/8/0, P2-125s4 NF-22 2/2/0, P2-125s4 NF-23 1/1/0. Details and CST windows in SUMMARY.txt.

s4-audit: payload/C10 PASS; file-level EXIT 1 / findings exit 3 is C9 only (Q-AUD-READ still OPEN; held).
p2-125s2 lazy-expiry: 15/14/1 EXIT 1 each driver — same known-open A1/A2/B2/B4/B5/B7/B9 findings as P2-123j; NF23 mint line PASS. Security tests were not edited.

## Unchanged / deferred

- C9 optional, held for Chandra.
- Item 6 optional 120f `after_state` not added.
- S4-OBS-1 party-commit 409 `VISIT_MISMATCH` after a revoke win, not changed (see above).
- Raw SQL audit emitters not put through the C10 runtime guard.
- P2-123j leftovers still present, not deleted: `/workspace/rideguard-wt-backend-P2-123j/P2-123j-AU-WIP-2026-11-20.patch`, `evidence/test-runs/2026-11-12-P2-123j-backend`, durable WIP `/workspace/P2-123j-AU-WIP-2026-11-20/`.
- tests/state-machine and QA acceptance: NO EDITS.
- No schema/migration, route path, role, or contract changes.
- task/P2-123h-qa not touched. 123j not rebased.

## Delivery

Local only; no push or merge. Evidence `evidence/test-runs/2026-11-20-P2-123k-b-backend/` (git add -f for `*.log`). Credential scan before the evidence commit; throwaway URLs redacted. Cluster `/tmp/p2123k-b-pg` and port 55421 torn down after this handoff; 55480 and 5432 left alone. Worktree `node_modules` removed after the evidence commit.
