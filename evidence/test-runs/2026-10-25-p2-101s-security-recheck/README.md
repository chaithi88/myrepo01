# P2-101s Security recheck of Backend P2-101 (NF-9a/b/c, NF-10, NF-11) on main 050d719

- **Author:** RG Security. Synthetic data only; no product code changed.
- **Reviewed:** main `050d7192bd964cebdbfabaf831e46e14d5fb4017` (merge of Backend tip 25e89fa). Worktree `/workspace/rideguard-wt-security-p2101s` (no clone).
- **Drivers:** sql.js, PGlite, and a private throwaway TCP PostgreSQL 18.4 on `127.0.0.1:55881`. Binaries were a private /tmp copy of QA's embedded-postgres; QA's 1023 files had the same sha256 before and after. One DB per probe file (`rg_sec_p2101s_*`). Port 5432 and `rideguard_cloud` were never contacted (`pg-guard.jsonl`: 23/23 entries on 55881, 0 mentions). Teardown is in `pg-teardown.log`.
- Everything ran sequentially (`--test-concurrency=1`, one file at a time).
- Handoff: `evidence/handoffs/TASK-P2-101s-security-recheck.md`.

## Setup
- `npm-ci.log`: exit 0.
- `build-all.log`: every workspace with a build script exited 0. contracts and parent-mobile have no build script; apps/teacher-mobile has no package.json.

## Probe counts (pass/total)
| Probe | sql.js | PGlite | pg :55881 |
|---|---|---|---|
| p2101s (NF-9 new) | 14/14 | 14/14 | 14/14 (+ rerun N2=48/N3=36: 14/14) |
| p2101s-nf10 (NF-10 + person binding) | 8/8 | 8/8 | 8/8 |
| p2101s-nf11 (NF-11 new) | 5/5 | 5/5 | 5/5 |
| p2091s-nf9 (ported) | 10/10 | 10/10 | 10/10 |
| p2091s (ported) | 26/26 | 26/26 | 26/26 |
| p2099-recheck | 8/8 | 8/8 | 8/8 |
| p2088s4 / s3 / s2 / s | 10 / 9 / 8 / 12 | 10 / 9 / 8 / 12 | 10 / 9 / 8 / 13 |
| p2086s | 21/21 | 21/21 | 21/21 |
| p2084s-release / p2084s | 11 / 6 | 11 / 6 | 11 / 6 |
| p2083s / p2082s / p2081s | 14 / 17 / 12 | 14 / 17 / 12 | 14 / 17 / 12 |
| p2079s | 19/19 (+1 pg-only skip) | 19/19 (+1 skip) | 20/20 |
| **Total** | **210/210** | **210/210** | **212/212** |

**Logs that are superseded but kept** (see PORTING.md): `probe-p2101s-nf10-pglite-run1-probebug.log` (a probe SQL cast bug), plus `probe-p2101s-pg-run1-tsTie.log` and `probe-p2101s-pg-run2-tsTie-diag.log` (probe judged audit order by a millisecond timestamp; OBS-1).

**Label note:** the residual id is **NF-14**, following the Coordinator's allocation; NF-12 and NF-13 are taken. Logs for p2091s were produced before the label edit, so their A4a line says "see NF-12". That label means NF-14. The nf10 logs were re-run after the edit.

## pg race rounds (all 0 5xx)
NF-9a, fresh visit, final `visit_party` rows = 1 in every round, audit chain intact:
- A1 arrival vs QR: 24 x2, and 48 x2 on rerun.
- A2 QR vs QR: 24 x2, and 48 x2 on rerun.
- A3 arrival + 2 QR: 12 x3, and 36 x3 on rerun.
- A4 3 QR: 12 x3, and 36 x3 on rerun.

NF-9b:
- A5 reserve vs QR: 24 x2, and 48 x2 on rerun. mixed = 0.
- nf9 R1: 24 x2. nf9 R2: 12 x3. mixedBindingRounds = 0.

NF-11:
- K7a A vs C using A's stored key: 24 x2. No foreign ids.
- K7b one raw key across 3 delegations: 12 x3.

Backend's own tests (`backend-p2101-tests-*.log`):
- security-nf9-11-p2-101, guardian-reserve-commit-p2-088 and enhanced-seed-p2-015 on sql.js and PGlite: 86/86.
- On pg: P2-101 18/18 with RACE_ROUNDS=24, and P2-088 24/24.

## Regression (sequential, after pg teardown)
| Check | Result |
|---|---|
| `tsc-cloud-api.log` | exit 0 |
| `npm-test-sqljs.log` | 957 pass / 0 fail / 1 skip (958) |
| `npm-test-pglite.log` | 957 / 0 / 1 (958) |
| `teacher-web-test.log` | 255 / 0 |
| `parent-web-test.log` | 67 / **1 fail** (see below) |
| `contracts-test.log` | 191 / 0 |

The parent-web failure is P2-095 "both dateDisplay copies … stay in sync". `apps/delegate-web/src/lib/dateDisplay.ts` was changed by Parent P2-095b (f530868, `formatSchoolWindow`), but the parent-web copy was not. The P2-101 merge touches no `apps/` or `packages/` files (`git diff --stat 050d719^1 050d719 -- apps/ packages/` is empty), so this is not a P2-101 regression. It is not a security issue; it should be routed to Parent.

## Scripts
- `run-probes.sh <driver> [suffix]`
- `run-all.sh`
- `run-regression.sh`
- `pg-env.sh`: the password is read from a 0600 file outside the repo, which has since been deleted.
- `PORTING.md`, `porting.diff`, `porting-pathonly.diff`
