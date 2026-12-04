# TASK-P2-131b Backend — mark-absent, dismiss-other-method, start-time rows

Date: 2026-12-03 America/Chicago (UTC-6)
Branch: `task/P2-131bc-dispositions-exit-close`
Early tip (handed, not merged): `1902b424`
Final branch tip after evidence: see SUMMARY.txt (merge of main is `e949da93` plus this evidence commit)
Local merge into main: **not done** (Security unmodified probes not fully green; see SUMMARY)

## Contract

Implemented exactly as P2-131a / ADR-014. classroom_staff, assigned classrooms only.
Source states `expected` and `staging_requested` only; held → INVALID_TRANSITION.
Already-final and other states refused. 409 METHOD_MISMATCH when the method does not match
the live plan or there is no plan (Q3 fail-closed), or visit_id is not NULL.
422 when any vehicle fields are present. Version / idempotency / row-count / NF-20 student-lock-first
as specified. Audit through rawAudit / insertSuccessAuditEvent with denylist and R-RAW-2 pins
for the new emitters. Outbox and events in one transaction.

Q1/Q2/Q3 isolated in `services/cloud-api/src/policy/p2-131-disposition-policy.ts`.
No contract/OpenAPI edits. No Architect question on the disposition routes.

## Migration 0020

Additive, non-destructive: nullable `student_dismissal.other_method` plus CHECKs
`student_dismissal_other_method_values` (`bus`|`walker`) and
`student_dismissal_other_method_state` (set only when state = dismissed_other_method).
Idempotent on pg (`ADD COLUMN IF NOT EXISTS` + `DO $$ … EXCEPTION WHEN duplicate_object`).
SQLite: column via `SQLITE_ADDITIVE_COLUMNS`; CHECKs in fresh `schema.sqlite.sql` only.
PGlite `MIGRATION_FILES` lists 0020. TCP migrate auto-discovers it. sql.js, PGlite, and throwaway TCP pg all apply it.

## Seed plans (P2-131b early tip)

Date-independent upserts on SEED_SCHOOL_DATE:

| Student | Plan |
|---|---|
| Alice Synthetic | none (METHOD_MISMATCH / no-plan refusals) |
| Bob Synthetic | bus (`IDS.planBob`) |
| Jordan Quinn | car (unchanged) |
| Riley Quinn | walker (was car; car remains on Jordan) |

No staff plan-creation route was added. Riley-was-car fixtures were checked: pickup-plan-cancel,
parent-apis, and guardian-apis use dynamic `before.method` or assert Jordan's car plan; no
assertion was weakened. pg-iso-dto is method-agnostic on planRiley by id.

## Avery Synthetic guardian (Coordinator follow-up)

Existing Avery Quinn (`…3306`, `avery.quinn@synthetic.invalid`) stays linked only to Jordan and Riley.
Linking Avery or Casey to Alice/Bob would have broken:

- parent-apis-p2-020a and guardian-isolation-p2-014 / guardian-apis-p2-002 (Avery must not see Alice/Bob;
  Avery→Alice is RELATIONSHIP_REQUIRED; admin invitation Avery→Alice)
- QA `tests/acceptance/p2-108/invitation-delegation-blackbox.test.ts` (`currentRelationships(AVERY, Bob) === 0`
  before approve) — untouchable
- Security/state-machine probes that invite a fresh or Avery-like guardian to Alice and count
  relationships on that guardian

So the seed adds a **separate** guardian, not Avery Quinn:

- Display name: Avery Synthetic
- id: `IDS.userOakGuardianAverySynth` = `33333333-3333-4333-8333-333333333309`
- email: `avery.synthetic@synthetic.invalid`
- membership: Oak `guardian` (`aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaab10`)
- relationships: `relAverySynthAlice` / `relAverySynthBob`, source `school_roster`,
  permissions `view_today`, `request_plan_change`, `create_delegation`, no restriction_ref (active)
- Idempotent upsert next to the plan upserts
- **No password is stored.** Auth is the signed synthetic Bearer (P2-018), same as other seed actors.
  Mint: `npm run mint-token -w @rideguard/cloud-api -- --sub 33333333-3333-4333-8333-333333333309`
- Parent demo picker still lists Avery Quinn only (`apps/parent-web` was not edited; Backend-only merge path).
  QA can use the minted token or a later Parent picker entry.

Avery Quinn's Today/list still excludes Alice and Bob (re-checked on 3 drivers after the seed change).
Avery Synthetic's Today shows Alice (no plan) and Bob (bus), not Jordan/Riley/Carol.

## Plan-change after a final disposition (Coordinator follow-up)

No product change. A 3-driver API test proves:

- After Bob is `dismissed_other_method`/`bus` and Alice is `absent`, a change request never
  mutates `state`, `other_method`, `version`, hold columns, or `release_commit_id`.
- Car/walker within cutoff still auto-applies today (`disposition=applied`, plan method updates).
  Coordinator observed `pending_school_review` for some live requests (bus or cutoff-passed).
  Both paths are covered: auto-apply, then school approve (cutoff-passed → car), then school reject
  (Alice stays walker). Approve/reject do not revert the final row.

## Start-time rows and changed fixtures

`provisionExpectedDismissals` at session start (after the guarded UPDATE, before `session.started`
audit; `rosterRowsProvisioned` in after_state). Seed also provisions remaining Oak actives on the
already-active Enhanced session. Reopen does not provision.

Backend tests that inserted a first dismissal after start, or closed an empty roster, were updated
without weakening assertions (reuse the provisioned row or terminalize siblings so the later check
still fires; lists/counts include the provisioned room-101 roster and still exclude other rooms):

- helpers/startProvisionedRows.ts (new)
- api.test.ts (dismissal expectedVersion after bind: ack 3, ready 4, handoff 5, physical 6)
- session-close-resolution-p2-042.test.ts (reuse; close counts `{absent:3, held:1}`)
- session-rowcount-p2-073, close-ack-cap-p2-065, role-gates-w1-023 (terminalize so close mechanics run)
- classroom-assignment-p2-030a (assigned-room list includes all four room-101 students; still excludes 202/303/no-room)
- security-fixes-p2-056, dismissal-hold-detail-p2-050b, disassoc-owner-p2-048b (reuse)
- observations-w1-006 (versions 3/4/5)
- au3-audit-p2-123k (session.started keys include rosterRowsProvisioned === 4; reuse in standardReady)
- b1-a2-fixes-p2-042d, event-payloads-p2-042b, exception-rowcount-p2-061, pg-path-fixes-p2-042g (terminalize / reuse)
- disposition-incomplete-details-rg016, disposition-order-r2, disposition-unknown-state-r4 (terminalize seed rows; keep designed lists / unknown-state 500 / HELD_STAFF_REQUIRED order)
- pickup-person-binding-p2-123b (Riley reuse on Enhanced)
- retain-staff-audit-txn-p2-050d, stage-batch-validation-p2-103, standard-rf5-p2-123c
- p2-123m-s6-followup (NF-29 counts visit_id IS NOT NULL, not the whole provisioned roster)
- stage-batch P2-103: Bob is no longer a same-school "no dismissal row" stand-in (start provisions Bob).
  Replaced with SAME_SCHOOL_NO_ROW inserted after start; CROSS_SCHOOL_DENIED still asserted.
- parent-apis-p2-020a and guardian-isolation-p2-014: accessGranted removed earlier (P2-131a2); SEC-013
  behaviour now asserts relationshipStatus.

## Verification

See `evidence/test-runs/2026-12-03-P2-131-backend/SUMMARY.txt`.
No contract defect requiring an Architect stop. Policy defaults unchanged in
`p2-131-disposition-policy.ts`. NF-28 and held policy untouched.

Parent / Security follow-up may want: demo picker entry for Avery Synthetic; Security probe
setup updates for start-time rows and the R-RAW-2 frozen site count (22+8 vs 17+3).
