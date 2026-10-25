# TASK-P2-091 handoff: end-to-end journey harness (RG QA). DRY RUN

- **Status:** harness complete; dry run done at `bb8cf15` (main). The official run waits for the Coordinator's tip.
- **Authorized:** Chandra, 2026-10-25 2:15 PM CT. Steerings at 2:28, 2:47, 2:57, 3:04, 3:14 and 3:19 PM CT are all folded in.
- **Branch:** `task/P2-091-e2e-journeys` (worktree `/workspace/rideguard-wt-qa-p2091`). Local commits only; no push, no merge.
  - p2-035 spec commit: `0d15de1`. It is a separate commit: spec + `evidence/test-runs/2026-10-25-p2-091-p2035/`.
  - Harness + dry-run evidence + this handoff: the commit after `0d15de1`. The SHA is in the final report.
  - Cherry-pick `1289509` (Coordinator p2-035 flake fix) was a **no-op**, because it is already an ancestor of main.
- **SHA under test:** `bb8cf15f6833144037621264b6784adee8751c56`. It contains P2-093c 584e84b, P2-093b 0b03ebd (+ lockfile fix), P2-099 c1ff2c8 and P2-093 909bdee. `npm ci` was re-run at bb8cf15: exit 0 in the scratch tree and in the QA worktree.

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

## p2-035 (separate commit `0d15de1`): `evidence/test-runs/2026-10-25-p2-091-p2035/`
- **3/3 passed on each of sqljs, PGlite and pg** at bb8cf15, each on a fresh store. Run 15:22–15:25 CT. Demo helpers were off.
- What the spec changes do:
  - The token minted for the delegate pass is typed into the Teacher verifier. The spec asserts the field starts empty and holds exactly that token before Validate, and that the demo banner count is 0.
  - The stale single confirm dialog was replaced with P2-093b split ready-card checks.
  - The verifier Reserve/Commit buttons are scoped to the verifier panel. This was a test bug: the P2-093 guardian panel added a second "Reserve release" button, which caused 2 strict-mode failures in the first sqljs try at 584e84b.

## Findings
| id | owner | sev | status | evidence |
|---|---|---|---|---|
| PF-1 | Backend | medium | open | On pg, Delegation `schoolDate/windowStart/windowEnd/createdAt` and PickupPlanChangeRequest `createdAt/decidedAt` serialize as JS `Date.toString()` ("Sun Oct 25 2026 14:43:29 GMT-0500 …") rather than ISO-8601 (OpenAPI date/date-time; spec 13). Steps J2.02, J2S.02, J3.10. |
| PF-2 | Chandra (open question) | — | reclassified (not a defect) | The authorized_driver precondition on guardian-party Enhanced authorize is contracted as built (P2-097b). Whether it should apply to the guardian party is OPEN for Chandra. |
| PF-3 | Backend | low | open | `POST /v1/batches/{id}/stage` with no `studentIds` returns 500 INTERNAL instead of a 4xx (StageBatchRequest requires `studentIds`). Nothing is written. Step J7.02. |
| PF-4 | RG Coordinator (P2-098) | — | **resolved** in 0b03ebd | package-lock was out of sync, so `npm ci` gave EUSAGE. `npm ci` is clean at 0b03ebd, 584e84b and bb8cf15. |
| CD-1 | Architect | low | open | Contract drift: the lockBatch 409 description does not list `VISIT_DISASSOCIATED`, but the server returns it (P2-099; J4D.03–05 pass on it). |
| HF-1 | QA | low | open (not changed, per steering) | Old harnesses swallow "already exists": the PGlite store, `infra/pglite/migrate.mjs` and `tcp-pg-harness`. `infra/tcp-postgres/migrate.mjs` also swallows it on schema.sql. The P2-091 harness rejects any such skip on a fresh DB (self-test M5). |

Observations (no step fails on them):
- **O-1 Teacher:** the AUTHORIZATION_INVALID copy "there is no current committed guardian release" is misleading when the cause is an inactive authorized_driver.
- **O-2 Teacher:** the ready-list card button still reads "Authorize + confirm handoff".
- **O-3 Teacher/Backend:** the session select shows schoolDate as `2026-10-25T05:00:00.000Z` on pg (related to PF-1).
- **O-4:** no handoff refusal audit rows (Q-C, skipped).
- **O-5 Teacher:** after a *delegate* consumption, the "Guardian pickup (no delegation)" panel shows steps 2–5 as done ("Recovered from server: release is authorized"). The label is misleading (see `screens/J2B-05-authorized.png`).
- **O-6:** extra `claimToken` fields in some responses.

## Limitations
- J4D.02 uses a documented DB fixture to insert `visit_disassociation` on a batched visit, because resolve from queued/assigned is 409 INVALID_TRANSITION. J4D.06 covers the public-API path on an un-queued visit.
- The authorized_driver active/inactive and driver-verification removal steps use DB fixtures on the throwaway DB (J1, J1B). No product endpoint exists for them.
- Skipped for open questions: Q-C (J1.15, J5.10), OPEN-RETAIN-HELD (J4.19), OPEN-A (J5.11).
- Only Teacher web is browser-driven in the journeys (J1B, J2B). Parent/RCC consistency is checked via their APIs. p2-035 drives Parent, Delegate, Teacher and RCC in the browser.
- The J2B screenshots show part of a synthetic presentation token typed in the field. It was minted on a throwaway DB that has since been destroyed. The text scan cannot read PNGs.
- The secret scan's "throwaway PG password" pattern could only run while the PG existed (it ran for p2-035). The PG root has been deleted after each run. The `conn-with-password` pattern covers any leaked URL.
- The harness typecheck has one pre-existing narrow-literal TS nit in `j4-*.ts` (it runs fine under tsx).

## Evidence integrity + secret scan
Both checks used `tests/e2e-journeys/p2-091/evidence-check.sh`. Output is in each evidence dir's `EVIDENCE-CHECK.txt`.
- **Secret scan:** CLEAN for `2026-10-25-p2-091-dryrun` and for `2026-10-25-p2-091-p2035`. It covered JWT, Bearer, connection strings with a password, password assignments, `pres_` tokens and claim/opaque token values, and found 0 `*.log` files.
- **git check:** after `git add`, `git status --ignored --short <dir>` shows no ignored or untracked entries, and the disk file list equals `git ls-files` for both dirs. It was re-checked after each commit.

## Demo
Demo PIDs were the same before and after every run: 5432=34180, 4000=36168, 5173=36143, 3002=36212, 3003=36213. The `rideguard_cloud` DB was never touched. No seed `--force`/`--reset`. QA ports were 4185/3185/3186/3187/5185/55480; ports 3285–3287/4285/5285 were not touched.

## Official run
```
cd /workspace/rideguard-wt-qa-p2091
bash tests/e2e-journeys/p2-091/run-p2091.sh <tip-sha> "" /workspace/rideguard-wt-qa-p2091/evidence/test-runs/<YYYY-MM-DD>-p2-091-official
bash tests/e2e-journeys/p2-091/evidence-check.sh scan evidence/test-runs/<YYYY-MM-DD>-p2-091-official
git add evidence/test-runs/<YYYY-MM-DD>-p2-091-official && bash tests/e2e-journeys/p2-091/evidence-check.sh git evidence/test-runs/<YYYY-MM-DD>-p2-091-official
```
Before running, nothing may be on 55480/4185/3185 (the script refuses if 55480 is busy). The tip must exist in `/workspace/rideguard`.
