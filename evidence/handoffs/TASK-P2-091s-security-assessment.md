# TASK-P2-091s: independent security, privacy and abuse assessment (RG Security)

- **Reviewed:** main `1fe6030` (`1fe60307cffed700e5d4f5e8ea7873e88c8fbc0c`).
- **Item 11:** rechecked at main `c1ff2c8`.
- **Scope:** synthetic data only, with no production claims. No product code was changed, and no git config, push or PR was made.
- **Evidence:** `evidence/test-runs/2026-10-25-p2-091s-security-assessment/` (see its README for counts).
- **Databases:** sql.js, PGlite, and a private TCP pg on 127.0.0.1:55880. That cluster is torn down (`pg-teardown.log`). Port 5432 and `rideguard_cloud` were never contacted.
- **RG-016 and SEC-004 are NOT closed.** `docs/security/findings.md` (SEC-004) is unchanged.

## Per-item result
| # | Item | Result | Evidence (pg counts unless noted) |
|---|---|---|---|
| 1 | R-1 / R-2 / R-3 still fixed | **PASS** | p2086s 21/21 and p2084s-release 11/11 on all 3 drivers. R-1: handoff without a valid commit gives 403 AUTHORIZATION_INVALID (`dismissalService.ts:427-468`). R-2: wrong visit gives 409 NOT_ASSOCIATED. R-3 is covered by p2086s R3. |
| 2 | OPEN-1: guardian route works without a delegation | **PASS** | p2091s A1 guardian flows; R1 guardian vs guardian 24/24 and 12/12, with one guardian commit per round. |
| 3 | Exactly one authorization source (XOR) via 0018 plus the API, including direct writes | **PASS** | A6: 4 UPDATE attempts REJECTED, census of 40 rows with 0 violating. Pre-0018 file fails closed (NF-6). At c1ff2c8, M1/M2 reject both "neither" and "both". **Caveat:** XOR holds per row, but the *binding* can become mixed (NF-9). |
| 4 | NF-1: a guardian pickup never consumes another person's grant | **PASS** | p2091s R2: bad=0 (x2 and x3). nf9 R1/R2: 36 rounds, no delegation consumed without its own commit. |
| 5 | Per-child checks at reserve, commit and handoff, with state changed between steps | **PASS** (with one observation) | A1: 39 flows, 5xx=0, nothing written on any refusal. Restricted, expired, unlinked, disassociated, link-removed and revoked are each refused at the step itself. A hold is enforced only at handoff (403 NOT_READY), per spec 03 (observation, no policy). A1b: missing verification gives 403 DRIVER_VERIFICATION_REQUIRED. |
| 6 | NF-2: restriction after commit blocks handoff; history kept | **PASS** | A2: guardian and delegate get 403 AUTHORIZATION_INVALID, history tables are byte-identical, and after the restriction is lifted handoff returns 200 with the same commit (D9). |
| 7 | pg races: ≥24 rounds x2 and ≥12 x3; no 500s, no double wins, no foreign replays | **FAIL** (2 sub-criteria) | Double wins 0 in every race. R3, R4, R5 and R6a/b are clean. **500s:** p2091s R2 guardian vs delegate gave 1/24 (x2) and 7/12 (x3), all from QR validate (NF-9). **Foreign replay:** R8 shows commit returning another delegation's commit when the caller's key equals that delegation's stored scoped key or a legacy raw key (NF-11). Stale version: 409 VERSION_CONFLICT / INVALID_TRANSITION. Expiry: 409 RESERVATION_EXPIRED. Stale epoch: 409 STALE_EPOCH, writes nothing. |
| 8 | Delegate QR and Standard regression | **PASS** | A7: Standard handoff and confirm 200; Standard reserve gives 409 MODE_NOT_ENHANCED; delegate QR, reserve, commit, verify, handoff and confirm all 200; a re-presented QR gives ALREADY_CONSUMED; duplicate audit groups 0. |
| 9 | DevOps P2-092 QR overwrite observation | **CONFIRMED LIVE: NF-9 (Medium)** | See the NF-9 section. Unchanged at c1ff2c8. |
| 11 | Backend P2-099 at c1ff2c8 | **PASS** | See the item 11 section. |

## NF-9 (Medium, new): delegate QR validation silently replaces an already-recorded guardian party, including one with a pending or committed reservation, and races to 500

### Where the code does this (identical at 1fe6030 and c1ff2c8)
- **The overwrite** is in `authorizationProtocolService.ts:272-309`, `recordDelegateVisitParty`. It is called from `validateQrPresentation` at `:482`.
  - It runs `SELECT id FROM visit_party WHERE visit_id=? AND student_id=?` (`:280-283`).
  - If a row exists, it runs `UPDATE visit_party SET delegation_id=?, guardian_user_id=NULL, actor_id=?, recorded_at=?, tenant_id=?, school_id=? WHERE id=?` (`:285-291`).
  - Otherwise it INSERTs without `actor_role`/`source` (`:294-308`).
  - The whole sequence has no transaction, no conflict check, no unique-violation handling and no audit row.
- **The reverse direction** is in `guardianArrivalService.ts`. `resolveExisting` (`:145-150`) throws `partyConflict()` at `:149`; line `:73-75`, cited by DevOps, is where that error is defined. Arrival re-checks inside its transaction (`:190`) and handles a unique violation (`:219-221`). So guardian-after-delegate is refused, while delegate-after-guardian overwrites.

### Live results (identical on sql.js, PGlite and pg; logs `probe-p2091s-nf9-*.log`, and `-c1ff2c8-*` for main c1ff2c8)
- **S1: guardian arrives, then delegate QR.**
  - QR returns 200 valid=true, and the **same row id** is rewritten.
  - guardian_user_id goes from G to NULL, delegation_id from NULL to D, actor_id from RCC (…3301) to verifier (…3305), and recorded_at to the QR time.
  - **actor_role and source stay `pickup_staff` / `checkpoint_confirm`**, which are the guardian arrival's values. The row now names the delegate but carries the guardian checkpoint's attribution.
  - The QR writes no audit row; the guardian's `guardian_arrival_confirm` audit row is the only trace of the arrival.
  - A guardian re-arrival then gets 409 VISIT_PARTY_CONFLICT.
  - A later staff (party-neutral) reserve resolves the party as **delegate**, and its commit consumes the delegation.
- **S2: delegate QR first, then guardian arrival.** The arrival gets 409 VISIT_PARTY_CONFLICT, writes nothing, and the row is unchanged. This confirms the asymmetry.
- **S3: guardian reservation pending, then QR.**
  - The guardian reservation's `visit_party_id` now points at a row naming delegate D: a **mixed binding** (the D1/D5 binding no longer holds, although per-row XOR still holds).
  - The guardian's commit gets 409 VISIT_MISMATCH (`authorizationProtocolService.ts:1099-1104`), so it fails closed.
  - The delegate's reserve and commit return 200, and handoff returns 200 with the delegate commit. The guardian reservation is left stranded.
- **S4: guardian reservation committed, then QR.**
  - QR still returns 200 valid=true and rewrites the row. The **committed** guardian reservation's `visit_party_id` now references a row naming the delegate, which rewrites the committed release's party binding.
  - The delegate's reserve still returns 200 (a dangling second reservation).
  - Handoff returns 200 using the guardian's commit while visit_party names the delegate (misattribution). The delegation stays active (not consumed).
- **S4b.** The original guardian is restricted after the overwrite, and handoff gets 403 AUTHORIZATION_INVALID. Eligibility still keys on `reservation.guardian_user_id`, so the overwrite does not bypass restriction.

### pg races (`probe-p2091s-nf9-pg.log`)
| Race | Rounds | 5xx | Commits | Row overwritten | Mixed binding | Other |
|---|---|---|---|---|---|---|
| R1: guardian already arrived; QR + delegate reserve/commit vs guardian reserve/commit, x2 | 24 | 0 | delegate 24, guardian 0 | 24/24 | 2 | bad=0 |
| R2: same, x3 | 12 | 0 | delegate 12 | 12/12 | 5 | bad=0 |
| R3: fresh visit, guardian arrival vs QR, x2 | 24 | **1** | — | — | — | the 500 is `/v1/qr-presentations/validate` |
| R4: fresh visit, arrival vs 2 QRs, x3 | 12 | **7** | — | — | — | — |

- The server log shows each of these 500s is a `duplicate key value violates unique constraint "visit_party_visit_student"` on the **QR-path INSERT** (`:294-308`, the column list without actor_role/source). There were 8 such errors, which equals the 1+7 500s in p2091s R2.
- **At c1ff2c8:** R3 2/24 and R4 4/12 500s; everything else is the same.

### Answers
- **(a)** An unconditional overwrite (update in place) when a row exists, and a non-atomic SELECT-then-INSERT otherwise (`:280-308`). It is not an upsert under a lock.
- **(b)** Yes, the delegate can reserve and commit under the guardian's party row, even with a pending guardian reservation (S3), and can reserve even after a guardian commit (S4).
  - Sources become mixed at the binding level: a guardian reservation's `visit_party_id` points at a delegate row (S3, S4; 2 of 24 and 5 of 12 race rounds).
  - No other person's authority is consumed: no grant is consumed without its own commit, there is at most one commit per (session, student, visit), and per-row XOR holds.
- **(c)** Yes. visit_party's guardian, actor and recorded_at are wiped, and actor_role/source become stale and wrong. The arrival history survives only in `audit_event` (`guardian_arrival_confirm`), and the overwrite itself is unaudited. Eligibility checks are not wiped (S4b).
- **(d)** Guardian re-arrival gets 409. A pending guardian commit gets 409 VISIT_MISMATCH (fail closed). A staff neutral reserve or commit is applied to the **delegate** party. A guardian commit that already exists still hands off (200) while the record names the delegate.

### Severity: Medium (F-2, previously Low and parked on Q3, is the subset "row is overwritten")
- **Why it rises above F-2:** the live evidence adds four impacts F-2 did not include:
  1. committed and pending reservation bindings are rewritten (mixed binding, which breaks the D1/D5 binding);
  2. the release record is misattributed (stale actor_role/source; handoff under a guardian commit with a delegate party);
  3. a party change at the release point is unaudited;
  4. QR validation returns 500 under concurrent first recording on pg.
- **Why not High:** in no tested sequence was an unauthorized or ineligible person released. Both parties hold valid authority, restriction rechecks still apply (S4b, A1, A2), no grant is consumed without its own commit, double commits are 0, and XOR holds per row.

### Affected workflow
Enhanced checkpoint: guardian arrival confirmation (RCC or pickup staff), then staff QR validation of a delegate pass for the same student and visit, then reserve, commit and handoff. The same issue occurs in the demo sequence on visit …11 that DevOps flagged; that sequence was not run here, because the demo DB is out of bounds.

### Minimal repro (synthetic)
1. POST `/v1/visits/{v}/guardian-arrival` `{studentId, guardianUserId:G}` → 200.
2. Optionally reserve (and commit) for the guardian.
3. POST `/v1/qr-presentations/validate` `{opaqueToken(D for the same student), visitId:v}` as the enhanced verifier → 200 valid=true.
4. `SELECT * FROM visit_party WHERE visit_id=v` → the same id, now with delegation_id=D, guardian_user_id NULL, and actor_role/source unchanged. `release_reservation.visit_party_id` of the guardian reservation equals that id.

### Fix, stated only as the invariants violated (no policy proposed; whether a delegate may replace a recorded guardian is pending Chandra decision Q3)
1. A reservation or commit's `visit_party_id` must reference a row that names the same party as the reservation (D1/D5 binding). Today this breaks after the fact.
2. The recorded party and its attribution columns (0017 `actor_role`/`source`, `actor_id`, `recorded_at`) must describe the recording that produced the current values.
3. Any change of the recorded party must be audited.
4. First-party recording for (visit, student) must be atomic and must never return 5xx under concurrency, as the arrival path already ensures (`guardianArrivalService.ts:190`, `:219-221`).
5. Both recording paths must apply the same rule to an existing different party. Which rule that is falls under Q3.

**Regression evidence once fixed:** `probe-p2091s-nf9.test.mts` (S1–S4b, and R1–R4 with `PROBE_DRIVER=pg`) plus p2091s R2. Today they assert no 5xx and log mixed/overwrite counts; a fix should make the R3/R4 5xx count 0 and the mixed-binding count 0.

## NF-10 (Medium, new): Enhanced handoff accepts any driver verification on the visit
- **Where:** `dismissalService.ts:500-512`. With `verificationId`, the row only has to match `visit_id`. Without it, any `driver_verification` on the visit counts. The verification is not bound to the arriving party, the person, the authorization revision, or the time relative to arrival.
- **Evidence (A4, all 3 drivers):**
  - (a) A verification of an unrelated person with revision 999 is accepted, and handoff returns 200.
  - (b) A verification recorded while the guardian was the party authorizes the delegate's handoff after the QR overwrite.
  - (c) A verification recorded before any party arrived is accepted.
- **Invariant violated:** spec 03:41 ("Changed driver, vehicle, or authorization invalidates the old verification context") and spec 13 INV-04 (current required verification).
- **Fix as an invariant:** the verification used at handoff must belong to the current party and authorization context.
- **Affected workflow:** Enhanced handoff.
- **Regression evidence:** p2091s A4a/b/c.

## NF-11 (Low, new): delegation-route commit replays a foreign commit on an idempotency-key collision
- **Where:** `authorizationProtocolService.ts:654-669`, especially `:656`. The prior-commit lookup is `school_id AND idempotency_key AND release_commit_id IS NOT NULL`, with no actor, delegation or reservation filter.
- **Evidence (R8, all drivers):** when staff2 commits its own delegation C with a key equal to delegation A's stored scoped key (`p2088d:${actor}:${student}:${visit}:${key}`) or a legacy raw key, the response is 200 replay with **A's** commit and delegation id, and C is not committed.
- **Exposure:** handoff then fails closed (C is not consumed). The response discloses another delegation's identifiers, and the caller believes a commit happened.
- **Why Low:** it requires knowing or guessing another reservation's stored key.
- **Fix as an invariant:** an idempotent replay may only return a result recorded for the same actor and target (NF-5 scope).
- **Regression evidence:** p2091s R8.

## Item 11: Backend P2-099 recheck at c1ff2c8 (separate section)
- **Code at c1ff2c8:** the only src change is in `services/cloud-api/src/services/batchService.ts`.
  - `lockBatch` (`:238`) calls `assertBatchHasNoDisassociatedVisit` (`:91`) before the transition (`:251`) and again **inside the write transaction** (`:276`). This is the same order and code as stageBatch (`:297`/`:326`).
  - `database/migrations/0018_p2_088_release_reservation_party.sql`: `CREATE UNIQUE INDEX IF NOT EXISTS` (`:23`), a `DO $p2_088$` block (`:26-39`) that runs `ADD CONSTRAINT … NOT VALID` only when `pg_constraint` lacks it (`:28-33`), then `VALIDATE CONSTRAINT` (`:40`).
- **Results:** `probe-p2099-recheck-{sqljs,pglite,pg}.log` 8/8 each; Backend tests 23/23 on all three drivers.

| Check | sql.js | PGlite | pg :55880 |
|---|---|---|---|
| L1: API disassociation (`/v1/visits/:v/resolve` unknown:true), then lock | 409 VISIT_DISASSOCIATED (first try, same-key retry, new-key retry); batch, audit, signal, outbox and idempotency rows unchanged | same | same |
| L2: lock first, then disassociation, then stage | stage 409 VISIT_DISASSOCIATED | same | same |
| L3: disassociation committed, then lock | 4/4 → 409 | 4/4 → 409 | **24/24 → 409** |
| L4: race disassociation vs lock, x2 | 0 × 5xx, bad=0 | same | **24 rounds: 0 × 5xx**; 10 refused, 14 serialized lock-before-disassociation (both 200); later lock 24/24 → 409 |
| L5: race disassociation vs 2 locks, x3 | 0 × 5xx | same | **12 rounds: 0 × 5xx**, bad=0 (10 lock-before-disassociation, 2 refused); later lock 12/12 → 409 |
| M1: 0018 applied 3× on the current schema | N/A (pg migration; sqlite schema has the CHECK and the index) | 0 errors, shape unchanged, constraint validated | same |
| M2: rewound pre-0018 table plus a legacy row, 0018 applied 2× | N/A | 0 errors, rows 2→2, legacy row kept, constraint validated | same |
| XOR / unique after re-apply | sqlite CHECK present | neither → REJECTED(xor), both → REJECTED(xor), 2nd commit for the same (session, student, visit) → REJECTED(unique) | same |

- **Pre-fix contrast at 1fe6030 (sql.js):** L1 lock returned 200 and the batch became `locked`; L3 gave 4/4 × 200. So the fix closes the latent note "lock lacks disassociation check".
- **Ordering:** in the race rounds where both calls returned 200, lock's in-transaction re-check ran before the disassociation committed. At READ COMMITTED a committed disassociation is always visible to that later statement, so these rounds are lock-before-disassociation serializations, not a 200 after the commit. Every lock attempted after the disassociation committed was refused (L3 24/24, plus post-race 24/24 and 12/12).
- **Item 9 at c1ff2c8:** unchanged (`authorizationProtocolService.ts` is identical); see the nf9-c1ff2c8 logs.

## Status of the specific items asked about
- **RF-5 / OPEN-A: open (Low).** `delegationService.ts:231-249` (`getDelegation`, creator check only at `:243`) and `:337-353` (`revokeDelegation`, creator check `:353`) have no eligibility check. Tied to Q2/Q3.
- **NF-6: open (Low, documented).** New code on a pre-0018 DB has no XOR. A guardian reserve gives 500 INTERNAL with 0 rows written, and a raw NULL-delegation insert is rejected (NOT NULL), so it fails closed (`probe-pre0018-sqljs.log`). P2-099 makes 0018 re-runnable (item 11), which removes the "already exists" blocker for applying it.
- **AUD-R: open, Chandra decision.** The delegation route writes no `release.reserve`/`release.commit` audit rows (`auditRelease` is only called on the neutral route, `:1024`/`:1163`). p2091s R6a: delegation-route commits produce 0 audit rows.
- **C1: open, Chandra decision.** Standard mode has no server restriction check at handoff (unchanged; A7 Standard handoff 200 without verification or commit).

## Open-findings table (P2-058s through P2-091s, plus docs/security)
| ID | Severity | Status | Owner | Note / evidence |
|---|---|---|---|---|
| **NF-9** | **Medium** | **Open (new)** | Backend (Q3 rule: Chandra) | QR overwrite with rebinding, misattribution, unaudited change and race 500 (above) |
| **NF-10** | **Medium** | **Open (new)** | Backend | verification not bound (A4) |
| **NF-11** | Low | **Open (new)** | Backend | foreign replay on key collision (R8) |
| F-2 / Q3 | Low → part of NF-9 | Parked on Q3 | Chandra, then Backend | now subsumed by NF-9 evidence |
| RF-5 / OPEN-A | Low | Open | Chandra (Q2/Q3), then Backend | above |
| NF-6 | Low | Open (documented) | DevOps/Backend (0018 apply) | fails closed |
| AUD-R | — | Open | Chandra decision | delegation route unaudited |
| C1 | Medium | Open | Chandra decision | Standard handoff |
| NF-4 | Medium | Fixed (done_integrated P2-100) | — | R6a/b 0 double commits |
| NF-5 | Low | Fixed | — | R8 same raw key: no leak (but see NF-11) |
| NF-7 | Low | Fixed | — | p2088s3/s4 pass |
| NF-8 / NF-8a | Low / Info | Fixed / info | — | s4 10/10 on 3 drivers |
| VISIT_MISMATCH (cross-visit) | Low | Behaves fail-closed | — | A5 |
| OPEN-1, NF-1, NF-2 | — | Closed (re-verified) | — | items 2, 4, 6 |
| R-1, R-2 (High), R-3 (Medium) | — | Fixed (re-verified) | — | item 1 |
| F-1, N-1, N-2, RF-1–RF-4 | — | Fixed (re-verified by ported probes) | — | p2081s–p2084s pass on all drivers |
| NEW-3 (P2-055s) | Medium | **Fixed** | — | `GET /v1/dismissals` now `requireRole(actor, LIVE_SESSION_READ_ROLES)` at `routes/register.ts:602` |
| NEW-4/5/6 (P2-058s) | — | Fixed in P2-061s | — | not re-tested beyond suites |
| P2-061s info C | Info | Unchanged | — | not re-tested |
| Latent: lock lacks disassociation check | Low | **Fixed at c1ff2c8** (P2-099) | — | item 11 |
| Latent: detached async txScope; pg VISIT_ALREADY_BATCHED race 500; plain resolve not audited; whitespace-only restriction_ref (Q2); D-4 uuid canonicalisation | Low | Unchanged (not re-tested) | Backend / Chandra (Q2) | carried from P2-081s/082s |
| obs d (custody wording in free text) | Low | Unchanged | Chandra | carried |
| Obs A3: confirm-physical-handoff after restriction succeeds | Obs | Reported factually | Chandra | A3 |
| Obs R7: edge epoch checked at reserve only | Obs | Reported factually | Chandra | R7 |
| Obs: holds enforced at handoff only | Obs | Matches spec 03 | — | A1 |
| SEC-004 | — | **Open** (blocks live actuation) | — | unchanged; not closed |
| RG-016 | — | **Open** | — | not closed |
| SEC-009 / SEC-011 | — | Accepted residual | — | unchanged |

**Pending Chandra decisions:**
1. C1.
2. Q1–Q4 (Q3 now carries NF-9's "which direction" rule).
3. RF-5 / delegations of a restricted guardian.
4. Pass wording after a creator restriction.
5. AUD-R.
6. The A3/R7 observations.
7. The earlier list carried from P2-084s.

## Environment notes
- **cloud-api npm test:** 817/819 on sql.js and 803/806 on PGlite. The failing files were SIGKILLed, plus one reservation-TTL timeout, because other agents' suites were running at the same time. Re-run singly, they pass 64/64 (`npm-test-rerun-failed-files.log`).
- **QA worktree:** read only. Its pg binaries were copied, and none were modified (0 files newer than the before-snapshot).
