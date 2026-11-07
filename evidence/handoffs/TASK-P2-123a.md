# TASK-P2-123a — guardian acceptance before administrative invitation approval

2026-11-07 CST. Local-only, synthetic data, no push/merge. Worktree `/workspace/rideguard-wt-backend-P2-123a`, branch `task/P2-123a-invitation-accept`.

## Base / history

Used **e6f0e722**, latest local main when work began at approximately 15:27 CST (P2-120b merged); includes required P2-120a contracts from b0c8bcd9. No dependency on P2-116b/P2-123d runtime branches. Repository has no remotes; established local-only code-changes exception applies.

- **13acebf5** initial repro-first test commit.
- **75a9f6ba** corrected explicit TCP pg harness environment, retained refused initial setup log.
- **09c11666** clean failing-first repro: corrected snapshot ordering to actual idempotency compound key, **39 tests /21 pass /18 fail /0 cancelled**. Runtime restored to unmodified base for this run; committed before runtime fix. Earlier diagnostics retained, not counted as valid repro.
- **2ac5f08d** minimal product fix in guardianService.ts only.
- **cbc891df** recovery/rollback controls plus compatible accepted-only legacy fixtures. Final verification source tip.
- Evidence/teardown commits follow; see branch log. No history rewritten.

Plain `npm ci` run in this worktree (npm-ci.txt), domain build successful; bytes/inodes watched (20%/42% at15:34 CST).

## Fix and exact ordering

`POST /v1/invitations/{invitationId}/approve` now reads `accepted_at` and refuses missing acceptance with **409 INVITATION_NOT_ACCEPTED**, message **Guardian must accept the invitation before school approval**. Exact position: after INVITATION_EXPIRED and INVITATION_NOT_OPEN, before VERSION_CONFLICT. Existing school-admin role, tenant/school scope and self-approval checks retained. Deny remains permitted without acceptance.

The existing conditional invitation UPDATE now also requires `accepted_at IS NOT NULL` for approve. Open-state, expiry, expectedVersion CAS and relationship insert remain in the same transaction. `throwLostInvitationTransition` rereads accepted_at and applies the identical error order to a lost conditional transition / unique-violation rollback. No new advisory lock or migration: the existing DB row CAS is sufficient.

A missing-acceptance refusal writes **nothing**: full snapshots of invitation, relationship, audit, outbox and idempotency tables unchanged. Approval's school-wide lazy expiry is delayed into its write transaction, so an unrelated expired invitation is not mutated by a missing-acceptance refusal, including a post-read acceptance-loss race. Deny behavior and established expired-target lazy-expiry behavior remain unchanged. Thus the no-write promise here specifically concerns INVITATION_NOT_ACCEPTED, not the pre-existing intentional EXPIRED lazy sweep.

No idempotency record is stored on refusal. A refused key can be used after actual guardian acceptance with fresh expectedVersion. Successful same-key/same-body replay remains one relationship/effect, as explicitly frozen in OpenAPI lines2522-2525 (stored response before the subsequent checks); no replay policy invented here. Broad RF-5 ineligibility/replay fail-closed work remains P2-123c.

## Contract alignment / narrow documentation delta

P2-120a handoff item3 and current merged OpenAPI error/message/order matched exactly; contracts **253/0**. No contract edits, new route, request/response schema, role expansion, or delegate-without-QR path.

**Documentation note for Architect:** approve's older prose says "after the lazy sweep" before the scoped read. To fulfill the explicit zero-write missing-acceptance requirement, approval's ordinary sweep now occurs inside its write transaction after prechecks; an actually expired target retains established lazy expiry. Codes/check precedence and stored-response replay are unchanged. Only that side-effect placement prose/line references need refreshing; no API schema gap.

No invitation revoke HTTP operation exists on this base. Revoke concurrency is tested through a separate conditional DB writer to the existing `revoked` terminal state, plus a forced post-read terminal-state interleaving. No revoke API invented.

## Tests / counts

New file: `services/cloud-api/test/invitation-accept-required-p2-123a.test.ts`.

| Driver | Valid pre-fix repro | Final file |
|---|---|---|
| sql.js |13 tests:7 pass /6 fail|15/15 pass|
| PGlite |13 tests:7 pass /6 fail|15/15 pass|
| TCP pg55329, migrated/fail-loud|13 tests:7 pass /6 fail|15/15 pass|

Cases: all three open states; missing acceptance before stale-version error; unrelated lazy-expiry no-write snapshot; NOT_OPEN/EXPIRED precedence; actual guardian accept then approve/replay; refused-key recovery; CAS acceptance loss/no orphan/idem; rollback of unrelated expiry; deny without accept; forced post-read deny/revoke winners; natural concurrent accepted/unaccepted approve-v-deny and revoke-state CAS.

Real-pg new races: **24 accepted approve/deny +24 unaccepted approve/deny +24 revoke-state CAS** rounds, zero orphan/duplicate relationships or losing-success idempotency records. Existing P2-107 pg stress also retained:24 lazy-expire/accept/approve rounds +24 approve/deny +12 triple-approve +24 approve/deny/expire, with its strict winner/relationship invariants. New acceptance-specific error is admitted only in the genuinely unaccepted accept-v-approve case.

Focused new+P2-107+P2-104 matrix **123/123** (45 new+33 atomic+45 expiry), zero cancelled. Legacy guardian/delegation-create/security files **57/57**. tsc0. Full default sql.js/PGlite suites chunked3 files (last chunk2): see SUMMARY and raw logs for final totals/timestamps; initial full run1282/1251 pass/30 fail/1 skip, all outdated accepted-prerequisite fixtures or their cascading assertions. No product guard weakened.

Fixture updates are test-only: P2-002 now calls real Casey accept API before approval/version2; P2-104 approve-only expiry probes start with accepted fixtures; P2-107 decision-only races and P2-110 relationship-insert collision probe start accepted while retaining their version1 rollback oracles. P2-107 accept/expiry race fixtures remain unaccepted. Seed function/data and roles untouched.

## Security mapping / limitations

RF-5 inventory c169e08b:
- **E15/Q5:** all new tests, especially null acceptance, error order, no-write/CAS,24-round accepted/unaccepted races.
- **E14:** existing P2-107 X3 accept-after-expiry CAS test retained; forced deny/revoke plus terminal-state precedence ensure no stale administrative relationship creation. No new accept/revoke API behavior.
- **E17:** unchanged scope/self-approval/role checks; P2-056 security regression and P2-002 guardian/RCC refusals pass.
- E1-E13,E16,E18: not claimed newly closed by this scoped task; existing full regressions plus their assigned Backend tasks remain owners. No change to Hold/Retain (item10).

## Evidence / teardown

`evidence/test-runs/2026-11-07-P2-123a/SUMMARY.txt`, raw before/after/full/focused outputs, sanitized pg guard records, CREDENTIAL-SCAN and TEARDOWN. Credential values excluded. Temp PG55329 only, no demo ports or rideguard_cloud connection, no seed reset. Own task databases dropped; own PG and /tmp removed; this worktree dependencies removed after verification. Final timestamp/SHAs in SUMMARY/branch log. Stop after P2-123a as requested.
