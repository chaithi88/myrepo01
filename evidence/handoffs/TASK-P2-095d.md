# TASK-P2-095d — Parent suites on main + delegation-create replay (P2-105b) (Parent)

- Branch `task/P2-095d-parent-suites` (local only, not pushed), fresh worktree `/workspace/rideguard-wt-parent-p2095d`.
- Base: `1db6e61` (main; includes Backend P2-105b `8cc2cb2`). Fix commit `ae8ac65`.
- Evidence: `evidence/test-runs/2026-10-30-p2-095d/` (README has every command).
- Rules: synthetic data only; throwaway TCP pg :55495 (/tmp/pg-p2095d), cloud-api :4197, parent-web :3197, delegate-web :3198,
  all stopped and removed afterwards. Demo :3003/:4000 and its DB were not touched. No agent messages. No guardian-arrival UI,
  QR bypass or authz change.

## Defect fixed (apps/parent-web)
On a create replay (P2-105b: 201 without `claimToken`), `DelegationPanel` said
"Delegation created. If claimToken missing, use seeded Jordan claim for shared E2E." That advice points the guardian at a
different delegation's token, and the panel gave no explicit state.
- New `src/lib/claimLink.ts` `claimLinkFromCreate()`: the link comes only from a non-empty `claimToken` on this response.
  There is no `demoClaimToken` or seed fallback, and `""` or whitespace never becomes `/d/`.
- Panel: when issued it shows `deleg-claim-link`. On a replay it shows `deleg-claim-unavailable` plus "issued only once…
  revoke this delegation and create a new one". `cloudClient.createDelegation` no longer maps `""` to a token.
- Tests: `test/delegationCreateReplay.test.ts` (6). The client test covers the first 201 with a token and a same-key replay
  without one, and checks nothing is fabricated.

## Live (headless Chrome, device zone Asia/Tokyo, school America/Chicago)
- (a) PASS. The UI create got 201 with `claimToken`, and the claim link equals `/d/<token from that 201>`.
- (b) PASS after the fix. The 2nd UI create was routed with the 1st Idempotency-Key and the identical body, so it got a real
  server replay. The replay was 201 with the same delegationId and no `claimToken`, and no new row was created. The UI showed
  no link, no empty path, the "not shown again" state, no error banner and 0 page errors. Before the fix it showed the
  seeded-Jordan advice. The DB check found 0 idempotency rows containing `claimToken`.
- (c) PASS. delegate-web `/d/<token>`: GET resolve 200, approve-access 200, presentations 200, presentations/renew 200.
  The QR and child label show, with window `Fri, Oct 30, 2026 · 12:57 PM – 5:57 PM CDT` and `expires 1:59 PM CDT`
  (school tz, not Tokyo). No tz-unavailable state and 0 page errors.

## Outside Parent paths (reported, not changed)
- `packages/contracts/openapi/openapi.yaml:4959`: the `Delegation.claimToken` text says "returned only on create" but does not
  say that a replay (same Idempotency-Key) omits it. P2-097l documented this for invitations.
- `packages/contracts/openapi/openapi.yaml:2597`: `createDelegation` still says "Contract ahead of implementation".
- Server behaviour matches P2-105b (`services/cloud-api/src/routes/register.ts:1298`). No defect found there.
- Still in place (Parent, pre-existing E2E aid, unchanged): `apps/parent-web/src/api/cloudClient.ts:176-185` attaches the
  seeded `synth-claim-jordan` token to the seeded Jordan delegation in the list only (its real seeded claim).

No G1 / Enhanced-complete / production-ready claim.
