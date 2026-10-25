# TASK-P2-091 handoff: end-to-end journey harness (RG QA). OFFICIAL RUN DONE at b474535

- **Status (4:22 PM CT): OFFICIAL RUN done at `b4745357d3f097466acc0b833583da4bff1670b9`.** Results:
  - journeys: 138 passed / 0 failed / 5 skipped / 0 not-run;
  - p2-035: 3/3 on sqljs, PGlite and pg;
  - canonical acceptance: sqljs 128/128, pg 121/121;
  - handoff-r1-r2: 7/7 on sqljs and pg; p2-088q: 11/11 on sqljs and pg;
  - P2-014 (tightened to INVITATION_EXPIRED): 15/15 on sqljs, PGlite and pg.
  - Zero product failures. CD-2 resolved. See "Official run (b474535)" below. Earlier text describes the dry runs.
- **Previous status:** harness updated for Backend P2-101 (NF-9/10/11); dry run done at `050d719` (main after 03a4ba3 merge + P2-101).
- **Authorized:** Chandra, 2026-10-25 2:15 PM CT. Steerings at 2:28, 2:47, 2:57, 3:04, 3:14, 3:19 and 3:40 PM CT are all folded in.
- **Branch:** `task/P2-091-e2e-journeys` (worktree `/workspace/rideguard-wt-qa-p2091`). Local commits only; no push, no merge.
  - p2-035 spec commit: `0d15de1`. It is a separate commit: spec + `evidence/test-runs/2026-10-25-p2-091-p2035/`.
  - Harness + dry-run evidence + this handoff: the commit after `0d15de1`. The SHA is in the final report.
  - 050d719 update (3:40 PM CT): branch fast-forwarded to `050d719`; then one commit for the p2-035 spec + `evidence/test-runs/2026-10-25-p2-091-p2035-050d719/`, and one for harness + `evidence/test-runs/2026-10-25-p2-091-dryrun-050d719/` + this handoff. SHAs in the final report.
  - Cherry-pick `1289509` (Coordinator p2-035 flake fix) was a **no-op**, because it is already an ancestor of main.
- **SHA under test:** `bb8cf15f6833144037621264b6784adee8751c56`. It contains P2-093c 584e84b, P2-093b 0b03ebd (+ lockfile fix), P2-099 c1ff2c8 and P2-093 909bdee. `npm ci` was re-run at bb8cf15: exit 0 in the scratch tree and in the QA worktree.

## Dry run (050d719): `evidence/test-runs/2026-10-25-p2-091-dryrun-050d719/`
- Same stack as below (pg driver, PG 18.4 on :55480, api :4185, Teacher :3185, Chrome 155). Run 15:58:27–15:59:15 CT; journeys 15:58:44–15:59:14 CT. Self-tests exit 0. 13 unique DBs. Exit 1 (failed steps; all 3 classified product findings). This is a re-run after the 3:57 PM CT steering made J7 assert exactly 422 VALIDATION; an earlier run at 15:53 CT with the any-4xx J7 gave 135/2/5/0 and was replaced. Demo PIDs unchanged.
- Command: `bash tests/e2e-journeys/p2-091/run-p2091.sh 050d719 "" /workspace/rideguard-wt-qa-p2091/evidence/test-runs/2026-10-25-p2-091-dryrun-050d719`.
- **Totals: 135 passed / 3 failed / 5 skipped / 0 not-run (143).** Delta vs bb8cf15 (119/4/4/0, 127): +16 steps; J2.02 and J2S.02 failed -> passed; J3.10 (PF-1), J7.02 and new J7.03 (PF-3) fail, as expected (P2-103 not in).

| journey | passed | failed | skipped | not-run | vs bb8cf15 |
|---|---|---|---|---|---|
| J1 | 16 | 0 | 1 (J1.15 Q-C) | 0 | +1 (J1.05S) |
| J1B | 12 | 0 | 0 | 0 | = |
| J2 | 13 | 0 | 0 | 0 | +1 (J2.06R); J2.02 now passes |
| J2B | 10 | 0 | 0 | 0 | +2 (J2B.05 stale refusal, J2B.06 UI verify) |
| J2S | 17 | 0 | 0 | 0 | +1 (J2S.06R); J2S.02 now passes |
| J3 | 9 | 1 (J3.10 PF-1) | 0 | 0 | = |
| J4 | 18 | 0 | 1 (J4.19) | 0 | = |
| J4D | 6 | 0 | 0 | 0 | = |
| J5 | 9 | 0 | 2 (J5.10, J5.11) | 0 | = (reordered) |
| J5R | 7 | 0 | 0 | 0 | = (reordered) |
| J6 | 8 | 0 | 0 | 0 | = |
| J7 | 1 | 2 (J7.02, J7.03 PF-3) | 0 | 0 | +1 (J7.03); J7.02/J7.03 now require 422 VALIDATION |
| J8 (new) | 9 | 0 | 1 (J8.09 Q3) | 0 | +10 |

Baseline with the UNCHANGED bb8cf15 harness at 050d719 (ad hoc, not evidence): 118/3/4/2. J2B.05 failed because Authorize was refused with only the stale seeded verification (NF-10), so J2B.06–07 were not-run. That was a harness fixture gap, now fixed (below).

### Expected changes once P2-103 (PF-1, PF-3) is in the tip
No harness change is needed; the assertions already encode the contract:
- J2.02, J2S.02 (already passing at 050d719) and J3.10 should pass (ISO-8601 date/date-time).
- J7.02 and J7.03 should pass: they require 422 `VALIDATION` per P2-097g `11e0899` (not just any 4xx) and an unchanged batch.
- classification.json keeps PF-1/PF-3 entries for these steps only as regression labels.

### P2-101 fixture changes (fixtures, not assertions)
Contracted order everywhere: commit the party -> record the driver verification for that visit/party through the product endpoint -> handoff.
- J1 / J1B: the `DELETE FROM driver_verification` DB fixture is **removed**; the seeded (pre-party) verification is kept and only read. J1.06 / J1B.08 record the verification via `POST /v1/visits/{v}/driver-verifications` after the commit (already in that order).
- J2 / J2S: verify moved after reserve + commit (renumbered .05 reserve, .06 commit, .07 verify, .08 handoff …), with `authorizationRevision` from the validate response.
- J2B: after the UI commit, the enhanced_verifier page clicks "Record driver verification" (product UI) before Authorize.
- J5 / J5R: verify moved after commit.
- p2-035: same UI step added (see below).
- DB fixtures still in use (no product endpoint): authorized_driver active/inactive (J1, J1B, J2S.07c and the other journeys that need it), J4D.02 visit_disassociation on a batched visit. None touch driver_verification.

### New contract assertions
- Stale verification: J1.05 (handoff, no verificationId, only the pre-party seeded one) and **J1.05S** (handoff naming the seeded verificationId) -> 403 `DRIVER_VERIFICATION_REQUIRED`, nothing written; **J2B.05** same in the browser (UI saw 403, Physical stays disabled); J1B.07 reworded to the same condition.
- Wrong authorization context: **J2.06R / J2S.06R** verification after commit with a different `authorizationRevision`; handoff naming it -> 403 `DRIVER_VERIFICATION_REQUIRED`, nothing written.
- **J8.06 / J8.08:** delegate QR validate while a pending / committed guardian reservation owns the party row -> 409 `VISIT_PARTY_CONFLICT`; visit_party, reservations, dismissal and delegation unchanged; Guardians read still `partyRecorded: guardian`.
- **J8.02–J8.04:** delegation route reserve-release: same key + same body -> 200 `replay: true`, same reservationId, no new row; same key + different body -> 409 `IDEMPOTENCY_KEY_REUSE`, no ids leaked, nothing written.
- **J8.05 / J8.05b:** delegation route commit-consumption: same key + same body -> same releaseCommitId; same key + different reservationId -> 409 `IDEMPOTENCY_KEY_REUSE`, no foreign ids.
- **J8.07:** party-neutral commit of another reservation with the same raw key -> never a replay of the other commit (observed: 200 with its own new releaseCommitId; key scoping is implementation-defined, so invariant only).
- **J8.09 skipped:** wrong-party verification is only reachable through the Q3 replace path (OPEN for Chandra).

## Dry run (bb8cf15): `evidence/test-runs/2026-10-25-p2-091-dryrun/`
- Driver `pg` (/health persistence=pg). PostgreSQL 18.4 throwaway on 127.0.0.1:55480. cloud-api on :4185 (`AUTH_MODE=signed-synthetic`). Teacher web (`next dev`) on :3185 with `NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:4185`. Chrome 155 on DISPLAY=:12.
- Run 15:28:17–15:29:06 CT; journeys ran 15:28:36–15:29:05 CT. Command: `bash tests/e2e-journeys/p2-091/run-p2091.sh bb8cf15 "" <evidence dir>`. Exit 1 because of failed steps; all 4 failures are classified product findings.
- **Totals: 119 passed / 4 failed / 4 skipped / 0 not-run (127).** Self-test PASSED (F1a, F1b, F2, M1–M5).
- One fresh DB **and** a fresh EDGE_DATA_DIR per journey (12 unique DBs; listed in `results.json.dbIsolation`).

| journey | passed | failed | skipped | not-run |
|---|---|---|---|---|
| J1 guardian Enhanced (API) | 15 | 0 | 1 (J1.15 Q-C) | 0 |
| J1B Teacher UI: guardian panel + split ready-card | 12 | 0 | 0 | 0 |
| J2 delegate Enhanced (API) | 11 | 1 (J2.02 PF-1) | 0 | 0 |
| J2B Teacher UI: delegate token typed, split ready-card | 8 | 0 | 0 | 0 |
| J2S sibling delegate | 15 | 1 (J2S.02 PF-1) | 0 | 0 |
| J3 cancel pending | 9 | 1 (J3.10 PF-1) | 0 | 0 |
| J4 session/exceptions/permissions | 18 | 0 | 1 (J4.19 OPEN-RETAIN-HELD) | 0 |
| J4D lockBatch on disassociated visit | 6 | 0 | 0 | 0 |
| J5 restriction | 9 | 0 | 2 (J5.10 Q-C, J5.11 OPEN-A) | 0 |
| J5R | 7 | 0 | 0 | 0 |
| J6 Standard | 8 | 0 | 0 | 0 |
| J7 stageBatch validation | 1 | 1 (J7.02 PF-3) | 0 | 0 |

Per-step detail (title, oracle, status, error) is in `SUMMARY.md` and `results.json`; HTTP bodies are in `http-bodies.jsonl` (tokens redacted). Screenshots: `screens/J1B-01…11`, `screens/J2B-01…06`.

## p2-035 at 050d719: `evidence/test-runs/2026-10-25-p2-091-p2035-050d719/`
- First sqljs try with the unchanged spec: 2 passed / 1 failed (journey test: Physical never enabled after Authorize, because of the stale seeded verification). Spec gap.
- Spec fix (test only): after the staff commit, the verifier page clicks "Record driver verification" and waits for "Driver verified", then Authorize.
- Then **3/3 passed on each of sqljs (15:50–15:51 CT), PGlite (15:51–15:52 CT) and pg (15:52–15:53 CT)**, each on a fresh store. Demo helpers off; demo PIDs unchanged.

## p2-035 (separate commit `0d15de1`): `evidence/test-runs/2026-10-25-p2-091-p2035/`
- **3/3 passed on each of sqljs, PGlite and pg** at bb8cf15, each on a fresh store. Run 15:22–15:25 CT. Demo helpers were off.
- What the spec changes do:
  - The token minted for the delegate pass is typed into the Teacher verifier. The spec asserts the field starts empty and holds exactly that token before Validate, and that the demo banner count is 0.
  - The stale single confirm dialog was replaced with P2-093b split ready-card checks.
  - The verifier Reserve/Commit buttons are scoped to the verifier panel. This was a test bug: the P2-093 guardian panel added a second "Reserve release" button, which caused 2 strict-mode failures in the first sqljs try at 584e84b.

## Findings
| id | owner | sev | status | evidence |
|---|---|---|---|---|
| PF-1 | Backend (P2-103) | medium | **resolved at b474535** (J2.02, J2S.02 and J3.10 pass); was: open, partly fixed at 050d719 | Delegation dates now pass (J2.02, J2S.02). Still failing: J3.10 PickupPlanChangeRequest `createdAt/decidedAt`. Originally: on pg, Delegation `schoolDate/windowStart/windowEnd/createdAt` and PickupPlanChangeRequest `createdAt/decidedAt` serialize as JS `Date.toString()` ("Sun Oct 25 2026 14:43:29 GMT-0500 …") rather than ISO-8601 (OpenAPI date/date-time; spec 13). Steps J2.02, J2S.02, J3.10. |
| PF-2 | Chandra (decision batch item 5) | — | OPEN; skipped, never a failure | The authorized_driver precondition on guardian-party Enhanced authorize is contracted as built (P2-097b). Whether it should apply to the guardian party is OPEN for Chandra. |
| PF-3 | Backend (P2-103) | low | **resolved at b474535** (J7.02, J7.03 pass with exact 422 VALIDATION); was: open at 050d719 | Contract P2-097g `11e0899`: studentIds required, minItems 1 -> 422 `VALIDATION`. At 050d719: missing studentIds -> 500 INTERNAL, no write (J7.02); `[]` -> 200 and the batch moves locked v2 -> staging v3 (J7.03). J7.02/J7.03 assert exactly 422 VALIDATION + nothing written. | `POST /v1/batches/{id}/stage` with no `studentIds` returns 500 INTERNAL instead of a 4xx (StageBatchRequest requires `studentIds`). Nothing is written. Step J7.02. |
| PF-4 | RG Coordinator (P2-098) | — | **resolved** in 0b03ebd | package-lock was out of sync, so `npm ci` gave EUSAGE. `npm ci` is clean at 0b03ebd, 584e84b and bb8cf15. |
| CD-1 | Architect | low | routed to Architect | Contract drift: the lockBatch 409 description does not list `VISIT_DISASSOCIATED`, but the server returns it (P2-099; J4D.03–05 pass on it). |
| CD-2 | Architect | low | **resolved: verified at b474535** (openapi.yaml validateQrPresentation 409 VISIT_PARTY_CONFLICT :1293/:1343; commitDelegationConsumption/commitReservation 409 IDEMPOTENCY_KEY_REUSE :2808/:2969; authorizeHandoff P2-097h binding wording :1058–1115) | At 050d719 the OpenAPI validateQrPresentation lacked 409 `VISIT_PARTY_CONFLICT`, the handoff text still said "any verification on that visit", and the commit 409 `IDEMPOTENCY_KEY_REUSE` was undocumented. P2-097h documents all three; re-check at the official tip. |
| HF-1 | QA | low | open (left alone, per steering) | Old harnesses swallow "already exists": the PGlite store, `infra/pglite/migrate.mjs` and `tcp-pg-harness`. `infra/tcp-postgres/migrate.mjs` also swallows it on schema.sql. The P2-091 harness rejects any such skip on a fresh DB (self-test M5). |

Observations (no step fails on them):
- **O-1 Teacher:** the AUTHORIZATION_INVALID copy "there is no current committed guardian release" is misleading when the cause is an inactive authorized_driver.
- **O-2 Teacher:** the ready-list card button still reads "Authorize + confirm handoff".
- **O-3 Teacher/Backend:** the session select shows schoolDate as `2026-10-25T05:00:00.000Z` on pg (related to PF-1).
- **O-4:** no handoff refusal audit rows (Q-C, skipped).
- **O-5 Teacher (routed: P2-093e, merged on main after 050d719):** after a *delegate* consumption, the "Guardian pickup (no delegation)" panel shows steps 2–5 as done ("Recovered from server: release is authorized"). The label is misleading (see `screens/J2B-05-authorized.png`).
- **O-6:** extra `claimToken` fields in some responses.

## Limitations
- J4D.02 uses a documented DB fixture to insert `visit_disassociation` on a batched visit, because resolve from queued/assigned is 409 INVALID_TRANSITION. J4D.06 covers the public-API path on an un-queued visit.
- The authorized_driver active/inactive steps use DB fixtures on the throwaway DB. No product endpoint exists for them. The driver-verification DELETE fixture was removed at 050d719 (P2-101 makes the seeded row stale, which is now asserted).
- Skipped for open questions: Q-C (J1.15, J5.10), OPEN-RETAIN-HELD (J4.19), OPEN-A (J5.11).
- Only Teacher web is browser-driven in the journeys (J1B, J2B). Parent/RCC consistency is checked via their APIs. p2-035 drives Parent, Delegate, Teacher and RCC in the browser.
- The J2B screenshots show part of a synthetic presentation token typed in the field. It was minted on a throwaway DB that has since been destroyed. The text scan cannot read PNGs.
- The secret scan's "throwaway PG password" pattern could only run while the PG existed (it ran for p2-035). The PG root has been deleted after each run. The `conn-with-password` pattern covers any leaked URL.
- The harness typecheck has one pre-existing narrow-literal TS nit in `j4-*.ts` (it runs fine under tsx).

## Evidence integrity + secret scan
Both checks used `tests/e2e-journeys/p2-091/evidence-check.sh`. Output is in each evidence dir's `EVIDENCE-CHECK.txt`.
- **Secret scan:** CLEAN for `2026-10-25-p2-091-dryrun`, `2026-10-25-p2-091-p2035`, `2026-10-25-p2-091-dryrun-050d719` and `2026-10-25-p2-091-p2035-050d719`. It covered JWT, Bearer, connection strings with a password, password assignments, `pres_` tokens and claim/opaque token values, and found 0 `*.log` files.
- **git check:** after `git add`, `git status --ignored --short <dir>` shows no ignored or untracked entries, and the disk file list equals `git ls-files` for all four dirs. It was re-checked after each commit.

## Demo
Demo PIDs were the same before and after every run: 5432=34180, 4000=36168, 5173=36143, 3002=36212, 3003=36213. The `rideguard_cloud` DB was never touched. No seed `--force`/`--reset`. QA ports were 4185/3185/3186/3187/5185/55480; ports 3285–3287/4285/5285 were not touched.

## Official run (b474535): `evidence/test-runs/2026-10-25-p2-091-official/`
The full tables, commands and CT times are in that dir's SUMMARY.md (bottom section). Throwaway PG 18.4 was on 127.0.0.1:55480 with a fresh DB per journey and per suite. Migrations used the real `infra/tcp-postgres/migrate.mjs`.

- **Journeys:** 138/0/5/0 across 143 steps, J1–J8, with 13 unique DBs.
  - Change from the 050d719 dry run: J3.10, J7.02 and J7.03 now pass (P2-103).
  - The 5 skips are Q-C, OPEN-RETAIN-HELD, OPEN-A and Q3 (all for Chandra).
- **p2-035:** sqljs 3/3, PGlite 3/3, pg 3/3.
  - Harness issue: the first pg attempt was missing the PG env because the journey harness teardown had stopped the throwaway PG. Fixed and rerun; the first-attempt log is kept.
- **Canonical acceptance:** sqljs 128/128 (12 files), pg 121/121 ($ACC, 11 files).
  - The 7-test delta is p2-080 guardian-arrival-qa, which is sqljs/PGlite-parameterised with no TCP-pg mode (the same as earlier api-pg baselines).
  - Against earlier baselines: pg was about 120 + 3b-422 (9ee93e2) = 121; sqljs matches the P2-103q baseline.
- **Extra suites:** handoff-r1-r2 7/7 on sqljs and pg; p2-088q 11/11 on sqljs and pg.
- **P2-014:** `services/cloud-api/test/guardian-isolation-p2-014.test.ts` (test-only) now requires 409 `INVITATION_EXPIRED` on both accept and approve; it previously also allowed INVITATION_NOT_OPEN.
  - Contract: OpenAPI acceptInvitation `'409': Token consumed, expired, or invitation not open`, approveInvitation 409 Conflict. The code comes from TASK-P2-014.md:70 and TASK-P2-104.md:24.
  - Results: sqljs 15/15, PGlite 15/15, pg 15/15.
  - Harness issue: the first pg attempt used a DB name that `make-pg-stack-db.ts` refused (no DB was created). Rerun; the log is kept.
- **Harness change:** run-p2091.sh now prebuilds domain, api-client, device-adapters, ui, edge and cloud-api, and fails loudly on any error.
  - The official run had every prebuild except `@rideguard/ui`. That one was added afterwards at the Coordinator's 4:20 PM CT note, because RCC builds fail with TS2307 without it.
  - The journey harness only starts teacher-web, so that run did not need it.
  - `npm run build -w @rideguard/ui` exits 0.

## Official run command
```
cd /workspace/rideguard-wt-qa-p2091
bash tests/e2e-journeys/p2-091/run-p2091.sh <tip-sha> "" /workspace/rideguard-wt-qa-p2091/evidence/test-runs/<YYYY-MM-DD>-p2-091-official
bash tests/e2e-journeys/p2-091/evidence-check.sh scan evidence/test-runs/<YYYY-MM-DD>-p2-091-official
git add evidence/test-runs/<YYYY-MM-DD>-p2-091-official && bash tests/e2e-journeys/p2-091/evidence-check.sh git evidence/test-runs/<YYYY-MM-DD>-p2-091-official
```
Before running, nothing may be on 55480/4185/3185 (the script refuses if 55480 is busy). The tip must exist in `/workspace/rideguard`.
