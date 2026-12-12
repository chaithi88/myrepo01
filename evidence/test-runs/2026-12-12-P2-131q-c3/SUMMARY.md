# P2-131q verification of Backend c3 — 2026-12-12 (America/Chicago, CST)

**Target:** `d07af09b` (merge of Backend c3 `3c2950d1` into `b1c87b50`). **Branch:** `task/P2-131q-qa-c3` from `d07af09b`. **QA test commit:** `f2cd85a3`. Suites ran on `f2cd85a3` (baseline on unmodified `d07af09b`).

## Diff verification (`evidence: diff-verification.txt`)
- `d07af09b` parents: `b1c87b50` and `3c2950d1`. `b1c87b50` is an ancestor.
- `git diff --stat b1c87b50..d07af09b`, non-evidence: only `services/cloud-api/src/services/{authorizationProtocolService,batchService,dismissalService,guardianArrivalService,verificationService,visitService}.ts`, new `terminalVisit.ts`, and new `services/cloud-api/test/p2-131c3-nf33-nf30-nf31.test.ts`. No change in `database/`, `packages/` (contracts), `docs/`, `apps/`, `infra/`, `tests/`.
- The claim "only services/cloud-api and evidence changed" holds. Note: the Backend test is under `services/cloud-api/test/`.

## Results (CST)

| suite | SHA | window | passed/failed/skipped/not-run | exit |
|---|---|---|---|---|
| P2-131q baseline, unmodified tests (TCP pg 18.4 `127.0.0.1:55631`) | d07af09b | 00:37:35–00:37:42 | **82/0/14/19** (115) | 0 |
| P2-131q with QA gap additions (same PG) | f2cd85a3 | 00:49:15–00:49:22 | **88/0/14/13** (115) | 0 |
| closed-port control (`:55699`, no listener) | f2cd85a3 | 00:49:22 | setup failed loud: `ECONNREFUSED 127.0.0.1:55699`; no fallback | 1 |
| official3 (headless, run-p2091.sh, `:55480`) | f2cd85a3 | 00:49:44–00:50:31 | **138/0/5/0** (143) | 0 |
| canonical 11-file set (`--test-concurrency=1`, `:55631`) | f2cd85a3 | 00:49:22–00:49:35 | **123/0/0/0** | 0 |
| contracts (`npm test -w @rideguard/contracts`) | f2cd85a3 | 00:49:35–00:49:37 | **313/0** | 0 |

official3 first attempt 00:49:39–00:49:42 exit 2 was a harness setup failure (relative evidence path; npm-ci log path missing), not a product result; rerun with an absolute path. See `official3-wrapper.txt`.

## Backend figure 82/0/14/19
Confirmed independently on unmodified `d07af09b` with the unmodified Phase 2 catalog. After the QA gap additions the count is 88/0/14/13: six previously not-run cells now run and pass (reserveDelegationRelease ×3, commitDelegationConsumption exited/pickup_resolved, 13.2.3c). 10.5.8b and 10.5.2b were already counted as passed and were extended, not added.

## NF-33 cells (`scaffold/nf33-cells.txt`)
All 19 cells that failed in Phase 2 pass. Each matrix cell: expected 409 `INVALID_TRANSITION`, actual 409 `INVALID_TRANSITION`, `writes=none`. `13.2.2-stale-link`: revert 409 `INVALID_STATE`, reserve 409 `INVALID_TRANSITION`, zero writes asserted. `13.2.3a-revert-party-cancelled`: revert 409 `INVALID_STATE`, zero writes asserted. `13.2.4-C2W-STALE-PARTY`: PASS via refused revert (blocker).
Failures classified: NF-33/30/31 not fixed 0; close-precedence 0; T01 0; p2048b 0; new 0.

## Scope 3 gap cases
- **10.5.8b — passed, extended.** Seeded Enhanced session on 2026-12-12, product delegation + approve-access + mint for Bob. Control QR validate before absent 200 `valid:true`. After mark-absent: guardian-arrival, QR validate, mint, renew each 409 `STUDENT_UNAVAILABLE`. Oracles: openapi.yaml:1898 (validate); openapi.yaml:2581-2584 (mint/renew, Q-A3 fail-closed default).
- **10.5.2b — passed, extended with confirm-physical.** confirm-physical on the absent dismissal → 409 `STUDENT_UNAVAILABLE`. Oracle: design §10.2 (sibling case: absent student blocked on reserve, both commits, handoff and confirm-physical). **Commit (visit reservation and delegation) not covered:** commit is addressed by `reservationId`, and mark-absent is only allowed from `expected`/`staging_requested`, so an absent student cannot hold a reservation created through product routes.
- **Delegation NF-33 cells.** reserveDelegationRelease cancelled/exited/pickup_resolved and commitDelegationConsumption exited/pickup_resolved: passed, 409 `INVALID_TRANSITION`, `writes=none`. Fixture: seeded today session, Alice (authorized_driver present), delegation by synthetic guardian, QR validate, delegation reserve/commit, verify, handoff, physical, authorize-exit; exited reuses the pickup_resolved fixture and exits it. `commitDelegationConsumption-cancelled`: **not-run** — commit-consumption is addressed by body `reservationId` (missing → 422 VALIDATION, unknown → 404 RESERVATION_UNKNOWN); a live reservation blocks cancel (`release_reservation_live`) and no product expiry route exists.
- **13.2.3c — passed.** Riley delegation, QR validate, mark-absent, cancel, revert → 409 `INVALID_STATE`, blockers `qr_presentation_validated|visit_party_on_cancelled_visit`, `writes=none`.
- Still not-run (unchanged): commitReservation-cancelled, confirmPhysicalHandoff-cancelled (fixture limits), 10.5.3d, 10.5.7, 10.5.12b, 11.2.5, C-TV-01, external-suite rows, 13.2.5.

## Hygiene
Demo PIDs before 00:37:08 CST and after 00:50:53 CST identical (5432/58104, 4000/59218, 3002/59271, 3003/59270, 5173/59170, 4100/59217, 3004/59272). tsc clean for `tests/acceptance/p2-131q/*.ts`. Secret scan with live-password canary: canary detected (2 hits), evidence 0 hits. Logs `.txt`, passwords redacted.
