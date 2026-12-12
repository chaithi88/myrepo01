# P2-131q — Architect a9 follow-up — 2026-12-12 (America/Chicago, CST)

**Target:** `1a69e114` (merge of a9 `e64f4d18`; parents `d9ec4c6e`, `e64f4d18`; contains `d9ec4c6e`). **Branch:** `task/P2-131q-qa-a9` from `1a69e114`. **QA commit:** `88709778`.

## Diff (`diff-verification.txt`)
`d9ec4c6e..1a69e114`: docs (architecture, delivery), architect handoff, two new Parent contract fixtures, `packages/contracts/openapi/openapi.yaml`, `validate-schemas.mjs`. Runtime paths: only `packages/contracts` (contracts + fixtures). No apps/, services/, infra/, database/ change. official3 and canonical rerun because packages/ changed.

## Handoff text
- §15.4.2 `evidence/handoffs/TASK-P2-131a-architect.md:519`: lower-case a uuid-shaped `dismissalId` at entry on the three disposition writes.
- §15.5.4 `:527`: "... **P2-131a9 correction:** the same on sql.js: an upper- or mixed-case id gets the same status as the lower-case id (200 for a successful write), with a lower-case target. Parity across sql.js, PGlite and pg."
- §16.1 `:548`: "Handoff section 15.4.2 stands: canonicalize a uuid-shaped `dismissalId` at entry ... in every driver." `:552`: old sql.js-404 sentence corrected.
- §16.4 QA delta `:573`: "NF-30 cells on sql.js expect parity with pg/PGlite (same status as lower-case), not 404."
- Coordinator summary matches the handoff. The handoff's §15.5.4 replay clause ("lower then upper with the same key and body replays (one record, one audit row)") is stated for pg and PGlite; by the parity sentence it applies to sql.js too, and the sql.js cells include it.

## sql.js approach
The P2-131q harness is pg-only (`harness.ts` refuses non-pg). A new separate script `tests/acceptance/p2-131q/sqljs-nf30.ts` runs only when `CLOUD_DB_DRIVER=sqljs` is set explicitly; unset exits 2 (the shared helper would otherwise default unset to sql.js), `pg` exits 2; after open it checks `driver === sqljs`. It is never called by `run.ts`, and the pg runner never switches drivers. In the pg catalog the three sql.js rows stay not-run with a pointer to this separate pass.

| cell (sql.js pass) | lower-case control | upper-case | mixed-case | target | replay | result |
|---|---|---|---|---|---|---|
| mark-absent | 200 | 200 | 200 | lower-case | 200, 1 record, 1 audit row | passed |
| dismiss-other-method | 200 | 200 | 200 | lower-case | 200, 1 record, 1 audit row | passed |
| revert | 200 | 200 | 200 | lower-case | 200, 1 record, 2 audit rows (incl. setup) | passed |

## Results (CST)

| suite | SHA | window | passed/failed/skipped/not-run | exit |
|---|---|---|---|---|
| P2-131q pg pass (primary, TCP pg 18.4 `127.0.0.1:55653`) | 88709778 | 01:21:19–01:21:25 | **101/0/14/25** (140) | 0 |
| closed-port control (`:55699`) | 88709778 | 01:21:25 | `ECONNREFUSED 127.0.0.1:55699`, no fallback | 1 |
| sql.js pass (separate, explicit) | 88709778 | 01:21:26 | **3/0/0/0** | 0 |
| contracts | 88709778 | 01:21:26–01:21:28 | **320/0** (confirmed) | 0 |
| canonical 11-file set | 88709778 | 01:21:34–01:21:47 | **123/0/0/0** | 0 |
| official3 (headless, absolute evidence path) | 88709778 | 01:21:47–01:22:33 | **138/0/5/0** (143) | 0 |

## Failures
None. Classes: ruling (a9 not implemented) 0; QA fixture 0; new 0.

## Relabel
See `relabel/RELABEL.md` and `relabel/qa-changes.diff`.

## Hygiene
Demo PIDs before 01:19:43 CST and after unchanged. tsc clean for tests/acceptance/p2-131q/*.ts. Secret scan with canary.
