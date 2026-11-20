# TASK-P2-120g-teacher: teacher-web items from Architect P2-120g (RG Teacher)

## Source and base

**Source.** `evidence/handoffs/TASK-P2-120g.md`, read at `04c5054c` with `git show`. Also read: `docs/architecture/P2-120g_REVISION_INVARIANT_AU3.md` §4–5 and `docs/security/P2-120f-ruling.md` (C4, C6).

**Base.** Local main had moved from `04c5054c` to **`4a509a8f`** (Merge P2-127u) when I checked at 03:30 CST.
- P2-127u (`c659cfb0`) is **in** `4a509a8f` and is **not** in `04c5054c`.
- My one code change edits `test/integration-live.test.ts`, which P2-127u also changed.
- So, per the brief, I branched from current main **`4a509a8f`** rather than `04c5054c`. No cherry-pick was needed.

**Branch.** `task/P2-120g-teacher` in `/workspace/rideguard-wt-teacher-p2120g`.

**Commits.** Code commit `1c05d168` (test-only). The evidence and handoff commit is the tip.

**Rules followed.** Local only, no push, not merged. Synthetic data only. No product, API, contract, role or auth change. CST = America/Chicago (UTC-6), 2026-11-20.

## Item table

| # | Architect item | Teacher-web? | Status | Evidence |
|---|---|---|---|---|
| 1 | C1/C5 server-derived revision; strict raw validation; null → 422; 409 last | No (Backend) | **Not teacher-web** | Server gap still open: runtime still 400s an omitted revision (`verificationService.ts` L44-50, seen in P2-127u `r1-guardian.txt`). |
| 2 | C3 INV-AR-TERMINAL product regression | No (Backend) | Not teacher-web | — |
| 3 | C11 canonical audit ids; C13 `ORDER BY id` on the invitation sweep | No (Backend) | Not teacher-web | — |
| 4–11 | AU-3 events: release_authorized, physical_handoff_confirmed, session.started, invitation created / accepted / approved / denied / updated | No (Backend) | Not teacher-web | teacher-web has no audit reads or writes. The only "audit" text in it is a comment in `holdDisplay.ts`. |
| 12 | Shared AU-3 rules / C8 | No (Backend) | Not teacher-web | — |
| 13 | No invitation revoke | No | Not teacher-web | — |
| 14 | Backend tests (3 drivers, races, AR cases) | No (Backend) | Not teacher-web | — |
| 15a / C4 | Teacher removes guessed fallback: **verification** `?? 1` (`EnhancedVerifierPanel.tsx:136`) | **Yes** | **Covered by P2-127t** (`ced6a949`, `79b01e0a`, on main) | `driverVerification.ts` `buildDriverVerificationRequest` and `knownAuthorizationRevision`: the field is omitted when unknown and sent as-is when known. Tests: `driver-verification-p2127t.test.ts` (absent / not null / not 1; known values sent as-is). |
| 15b / C4 | Teacher removes guessed fallback: **party-reserve** `?? 1` (`EnhancedVerifierPanel.tsx:174`) | **Yes** | **Covered by P2-127t** (`79b01e0a`) | The reserve contract requires the field (`ReserveReleaseRequest.required`). So when it is unknown, reserve fails closed with `RESERVE_REVISION_UNKNOWN_COPY` and sends nothing; it does not omit or guess. The P2-127t source test checks there is no `?? <n>`. |
| 15c / C6 | Clients never send `null` | **Yes** | **Covered by P2-127t** | `knownAuthorizationRevision` never returns null. A test asserts the key is absent, not null. |
| 15d | Same C4 pattern left in a teacher-web **live test** (`integration-live.test.ts`, Enhanced reserve `v1.authorizationRevision ?? 1`) | **Yes** | **Implemented here** (`1c05d168`) | Now sends `knownAuthorizationRevision(v1)` and asserts it is present (a valid validate must carry one). |
| 15e | Guard so the C4/C6 patterns can't come back (teacher-web src and live suites, teacher-mobile, display) | **Yes** | **Implemented here** (`1c05d168`) | New `test/revision-fallback-p2120g.test.ts`. Red on old code: it flags exactly C4's `:136` and `:174` on the pre-P2-127t panel, plus the live `:493` (`red-against-old.txt`). |
| 15f | "Teacher owns C4 fallback removal **after Backend ships AR-1/2/3**"; "do not switch Teacher to omit ahead of Backend" | Yes | **Waiting on Backend** (and on Chandra for requiredness) | No runtime switch was made ahead of Backend. Details below. |
| 15g | Requiredness, Q-AUD-READ, retention, Q-C | — | **Blocked on Chandra's decisions** | Not built. |
| — | teacher-mobile / display | — | Nothing assigned | `apps/teacher-mobile` holds only a README. `apps/display` has no request code. The scan covers both. The display role, endpoint and fields remain Chandra's decision. |

### Item 15f detail

- With a valid validate result, the panel always has a revision, because the contract makes it an integer when `valid: true`. So in practice it always sends it.
- The panel omits it only in the "unknown" case. Today's server would answer that with a visible 400 error rather than a guess. The panel never got there in J2B.
- The guardian-party live fixture sends a literal `1` with a Backend-gap comment. The guard test allows this documented exception.
- Teacher follow-up after Backend ships P2-120f: switch that fixture to omit, and re-run.

## Commands and counts (`apps/teacher-web`)

| What | Result | CST |
|---|---|---|
| Baseline `npm test` (`4a509a8f`) | 302/302 pass, 0 fail, 0 skip | 03:31 |
| Red check: new guard test vs. old code | 53/55 pass, 2 fail (`:136`, `:174`, `:493`), exit 1 | 03:32:12 |
| `npm run typecheck`, `npm run lint` (lint = tsc) | exit 0 / 0 | 03:32 |
| `npm test` | **357/357 pass**, 0 fail, 0 skip, 57 suites (302 + 55 new) | 03:32 |
| Live, fresh DBs (`live.sh final`) | Std+Enh **15/15**, guardian **22/22**, 0 fail, 0 skip, exit 0 / 0 | 03:32 |
| QA `run-p2091.sh 1c05d168 J1B,J2B,J6` | **30/0/0/0**, exit 0, J2B.06 passed, self-tests exit 0, demo PIDs unchanged | 03:32:40–03:33:13 |

The guard test produces 55 cases because it runs one per scanned file.

**Live setup.** Throwaway TCP PostgreSQL 18.4 on `127.0.0.1:55495` using QA `throwaway-pg.sh` (run only) and the `infra/tcp-postgres` binaries. Fresh DB per suite. Temp cloud-api on 4521 and 4522, `AUTH_MODE=signed-synthetic`, signed mint JWTs. Torn down afterwards.

## Gaps

1. **Backend (server gap):** P2-120f AR-1/2/3 is not shipped. An omitted `authorizationRevision` on `recordDriverVerification` is still 400 `INVALID_VERIFICATION`. Teacher's remaining C4 step (the guardian fixture literal) waits on it.
2. **Wording conflict for Coordinator:** Architect §4 says "do not switch Teacher to omit ahead of Backend", but Security's P2-120f steering on P2-127t asked to omit when unknown. As built, these do not conflict at runtime, because the revision is always known on a valid pass. Please confirm the P2-127t behaviour is acceptable to Architect and Security.
3. **Chandra:** requiredness, Q-AUD-READ, retention and Q-C are open. None of these were built.

## Hygiene

- Demo ports 5432, 4000, 3002, 3003 and 5173 were not listening and were never touched.
- Evidence in `evidence/test-runs/2026-11-20-p2-120g-teacher/`. Logs are `.txt`; HTTP bodies are `.jsonl.txt`.
- **Secret scan:** JWT, Bearer, userinfo DB URLs, HMAC default. Seed JWTs were redacted as written. The only hit is the redaction regex itself in `live.sh.txt` (the positive control).
