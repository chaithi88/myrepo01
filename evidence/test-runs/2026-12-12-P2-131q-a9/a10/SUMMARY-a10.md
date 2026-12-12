# a10 fold-in (Coordinator 1:23 AM CT) — 2026-12-12 CST

## Target
The a9 QA wave was already merged locally as `8aecbb9c` before this fold-in arrived. Main `8aecbb9c` is newer than `72a78f52` and contains both `1a69e114` and `72a78f52` (`diff-verification.txt`). Branch `task/P2-131q-qa-a9` was fast-forwarded to `8aecbb9c` and reused (not renamed).

`git diff --stat 1a69e114..72a78f52`: 68 files, +2999/−8 (Parent c4 rerun evidence, RCC c4 code/tests/evidence, a10 contracts/design/handoff, parent-web devDeps).
Runtime paths `1a69e114..main`: `apps/parent-web/package.json` (+ajv, js-yaml devDeps), `package-lock.json`, `apps/rcc/src/lib/serverCodes.ts`, three `apps/rcc` test files, `packages/contracts/openapi/openapi.yaml`, `packages/contracts/scripts/validate-schemas.mjs`. No services/, infra/, database/ change. Runtime paths changed, so canonical and official3 were rerun.

## §17 (evidence/handoffs/TASK-P2-131a-architect.md, copy `handoff-17.txt`)
- `:575` §17 heading. `:581-586` §17.1 finding: early guard keyed on commit match; QA's RELEASE_COMMIT_MISMATCH expectation and the live STUDENT_UNAVAILABLE are both wrong under the ruling.
- `:590` §17.2 ruling: terminal check keys on the bound visit; 409 INVALID_TRANSITION (`Visit is <state>`), zero writes, Standard and Enhanced, before availability / commit-match checks; unbound row keeps existing order.
- `:592-604` §17.3 Backend delta (c5).
- `:608` §17.4 Backend tests: mark-absent, cancel `all_students_non_car`, confirm-physical with any releaseCommitId.
- `:617-619` §17.5 QA delta: the two confirmPhysicalHandoff-cancelled cells are runnable. `:621` window cell stays not-run.

## Changes (QA paths only; `qa-a10-changes.diff`)
- `tests/acceptance/p2-131q/a8.ts`: removed the not-run return for std confirmPhysicalHandoff-cancelled; old reason kept as a comment "Superseded by a10 §17 … :586, :590, :617-618". Cancelled bound row sends a fresh uuid as "any releaseCommitId". Message `Visit is cancelled` checked on that cell only.
- `tests/acceptance/p2-131q/nf33.ts`: same for Enhanced confirmPhysicalHandoff-cancelled; old reason kept as history comment citing §17.2 :590, §17.5 :617, :619.
- `tests/acceptance/p2-131q/cases.ts:116`: Enhanced cell status awaiting → run; old not-run reason kept in a comment marked superseded by a10 §17.2 :590.
- Window cell `Q131q-15.5.1-std-window-confirmPhysicalHandoff`: unchanged, not-run.
- Delegation cancelled cell `Q131q-13.2.1-commitDelegationConsumption-cancelled`: not added. The all_students_non_car pattern does build a cancelled visit (nf33.ts:689-696), but commit-consumption is addressed by a body `reservationId`, and a cancelled visit has no reservation (a live reservation blocks cancel). §17 says nothing about delegation routes except §17.3 :604 "No other route". Stays not-run with its existing reason.

## Results (CST)
| suite | SHA | window | passed/failed/skipped/not-run | exit |
|---|---|---|---|---|
| P2-131q pg pass, TCP pg 18.4 127.0.0.1:55671 | e206d661 | 01:29:47–01:29:54 | **101/2/14/23** (140) | 1 |
| closed-port control :55698 | e206d661 | 01:30:00 | ECONNREFUSED, no fallback | 1 |
| sql.js pass (separate, explicit) | e206d661 | 01:29:59–01:30:00 | **3/0/0/0** | 0 |
| contracts | 8aecbb9c tree | 01:26:52–01:26:53 | **321/0** (a10 added one check; 320 on 1a69e114) | 0 |
| canonical 11 files | 8aecbb9c tree | 01:27:02–01:27:16 | **123/0/0/0** | 0 |
| official3 | dbbdcffa (tree = e206d661) | 01:27:33–01:28:22 | **138/0/5/0** (143) | 0 |

Earlier a10 pg runs: 01:26:03 draft with an over-strict message check (4 failed, 2 of them QA-caused; `scaffold-first-draft/`); 01:26:23 and 01:26:38 pre-commit 101/2/14/23; 01:27:24 on dbbdcffa 101/2/14/23; 01:29:12 on 462cfd31 crashed (QA ReferenceError, fixed in e206d661; `scaffold-462cfd31-broken/`).

## Failures
- `Q131q-15.5.1-std-confirmPhysicalHandoff-cancelled`: got 409 STUDENT_UNAVAILABLE, writes none. Expected 409 INVALID_TRANSITION "Visit is cancelled". **expected-fail: awaiting Backend c5** (§17.3 :592-602).
- `Q131q-13.2.1-confirmPhysicalHandoff-cancelled`: got 409 STUDENT_UNAVAILABLE, writes none. Same class.
- Ruling/new/QA fixture failures in the final run: 0.
