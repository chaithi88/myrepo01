# P2-126k — QA harness integrity (exit-from-counts + headless default)

Task opened 2026-12-03 19:41 America/Chicago (CST, UTC-6). Worktree `/workspace/rideguard-wt-qa-harness`, branch `task/P2-126k-qa-harness`, branched from `/workspace/rideguard` main `d19d222266572378c16db4451591f2d8b2b4ce43` (Merge P2-131a3 contracts). QA-owned paths only. Oracles not weakened. No push, no remote.

## Root cause (teacher finding, independently verified)

`tests/e2e-journeys/p2-091/main.ts` previously launched Chrome with `const display = process.env.P2091_DISPLAY ?? ':12'` and `headless: process.env.P2091_HEADLESS === '1'` (headed on `:12` by default). A missing or dead display threw `P2-091 BROWSER SETUP FAILED`. That message did **not** set the global `setupError` (only `/^P2-091 SETUP FAILED/` did). Affected browser steps were recorded as `not-run`. HTTP journeys (e.g. J6) still ran. The process exit was `process.exit(setupError ? 2 : totals.failed ? 1 : 0)`, so `not-run` with `failed=0` exited 0, and `run-p2091.sh` forwarded that exit.

Teacher evidence (not on main; read in the teacher worktree):

- File: `/workspace/rideguard-wt-teacher-p2131t2/evidence/test-runs/2026-12-03-p2-131t2-teacher/qa-be-display-failure-cmd.txt` lines 1–4: `START 2026-12-03 19:38:01 CST`; `run-p2091.sh 1902b4247ce4c7ad98c9efe7ab112408e5cf3a1e J1B,J2B,J6`; `exit 0`; `END 2026-12-03 19:38:32 CST`.
- File: `…/qa-be-display-failure-console.txt` line 20 (and 25): `P2-091 BROWSER SETUP FAILED: Playwright Chrome launch failed (DISPLAY=:12): browserType.launch: Target page, context or browser has been closed`.
- Same file line 38: `Totals: {"passed":8,"failed":0,"skipped":0,"not-run":22,"total":30}`.
- Same file line 40: `[2026-12-03 19:38:29 CST] journeys exit 0`; line 44: `[2026-12-03 19:38:32 CST] exit 0`.

A related footgun (found while running the positive control): `run-p2091.sh <sha> official3` used to pass `--journeys official3`. `main.ts` uppercased that token, matched no journey id, wrote `totals` 0/0/0/0, and exited 0. Historical official3 runs (including P2-126j) invoked the suite as `run-p2091.sh <sha> "" <dir>` (empty filter = ALL). That typo is now a failing case, and `official` / `official3` / `all` are aliases for the full suite.

## Fix (diff summary)

QA paths only; no product or oracle changes.

- New `lib/browser-launch.ts`: headless is the default. `DISPLAY` is deleted from the Chrome env in the headless path so a stale shell display cannot break launch. Headed mode is opt-in via `RG_QA_HEADED=1` and requires a live `P2091_DISPLAY` or `DISPLAY` (X socket `/tmp/.X11-unix/X<n>`; `xdpyinfo` when installed). No hardcoded `:12`.
- New `lib/exit-policy.ts`: declared Chandra skip allowlist `J1.15`, `J4.19`, `J5.10`, `J5.11`, `J8.09` (citations in the file header). `deriveExit()`: setupError or `total=0` → 2; any failed, not-run, or unexpected skip → 1; otherwise 0. Always prints `SUMMARY passed=… failed=… skipped=… not-run=… total=… unexpected_skips=… derived_exit=…`. CLI re-reads `results.json`.
- `main.ts`: uses `resolveBrowserLaunch` + `deriveExit`; unknown journey ids fail setup; `official3`/`official`/`all` select ALL; `process.exit` is the derived code. Browser-setup failures still do not set global `setupError` (HTTP journeys still run) but not-run now fails the exit.
- `run-p2091.sh`: aliases official3; after `main.ts`, re-derives exit from `results.json` via `exit-policy.ts` (missing file refuses exit 0). Still `set -uo pipefail` only (no `set -e`).
- `lib/runner.ts`: QA hook `P2091_QA_FORCE_NOT_RUN=<stepId>|*` injects not-run without changing oracles; later `dependsOnPrior` steps stay not-run.
- `README.md`: documents headless default, aliases, count-derived exits, hook.

Out of scope (left unchanged, noted): `tests/e2e-journeys/p2-091/p2035/run-p2035.sh` still hardcodes `DISPLAY=:12`. It is not on the official3 path.

## P2-126j browser verification verdict: DID genuinely run browser journeys (headed on :12). No rerun.

Evidence: `/workspace/rideguard/evidence/test-runs/2026-12-03-P2-126j/` (merge `a6b0bb15`, official3 product `ba009a1a`).

- `journeys-official3/results.json` lines 21–31: `teacherWeb.browser` is `channel: chrome`, `version: 156.0.8078.47`, `"display": ":12"`, `"headless": false`. Totals 138/0/5/0. Started `12/03/2026, 19:03:13 CST`.
- `journeys-official3/logs/main.txt` lines 25–36: all of `J1B.00`–`J1B.11` `[passed]` (12 steps). Lines 54–63: all of `J2B.00`–`J2B.09` `[passed]` (10 steps). Combined 22 browser-journey steps; 20 of them are UI steps (J1B.01–11 and J2B.01–09). No `BROWSER SETUP FAILED`.
- Command (empty journeys filter = full suite): `journeys-official3/step-meta.txt` line 8 and `logs/run-p2091.txt` line 23 (`main.ts` invoked with no `--journeys`).
- Screenshots `journeys-official3/screens/J1B-01`…`J1B-11` and `J2B-*` are committed. File mtimes of 19:05:12 CST are the later merge checkout, not capture time. The journey window is 19:03:13–19:03:39 CST (`results.json` / `main.txt`).
- At 19:38 CST `:12` was down (teacher failure above). A later Xvfb `:12` (pid 320581, started 19:42:35 CST) is a different instance and is not proof of the 19:03 display. The successful headed Chrome launch at 19:03 is evidence that a `:12` was reachable then. Official3 was not rerun for this task.

## Controls (all times America/Chicago CST, UTC-6)

Demo PIDs were read-only before (19:44:49 CST) and after (19:51:56 CST) and unchanged: 5432/58104, 4000/59218, 3002/59271, 3003/59270, 5173/59170, 4100/59217, 3004/59272 (live demo in `/workspace/rideguard-wt-devops-p2129b-serve`). Throwaway 55480/4185/3185/55971 were free after teardown. No seed `--force`/`--reset`. Synthetic only.

| control | window CST | counts p/f/s/nr | exit | notes |
|---|---|---|---|---|
| (3) closed-port TCP pg, `main.ts --journeys J6`, port **55971** (not listening) | 19:46:49 – 19:46:50 | 0/0/0/8 | **2** | `P2-091 SETUP FAILED` + `ECONNREFUSED 127.0.0.1:55971`. Log states "No fallback to sql.js/PGlite." SUMMARY `derived_exit=2`. |
| (1) browser-setup failure: `RG_QA_HEADED=1 DISPLAY=:99 P2091_DISPLAY=:99`, no X99 socket, `run-p2091.sh … J1B,J2B,J6` | 19:47:07 – 19:47:35 | **8/0/0/22** | **1** | Same shape as the teacher bug, now non-zero. `BROWSER SETUP FAILED: RG_QA_HEADED=1 but display :99 is not live (no X socket at /tmp/.X11-unix/X99)`. SUMMARY `derived_exit=1`. Wrapper exit 1. |
| (2a) `P2091_QA_FORCE_NOT_RUN=J6.02` journeys J6 | 19:47:47 – 19:48:10 | 1/1/0/6 | **1** | J6.02 injected not-run; J6.03–J6.07 not-run via dependsOnPrior; J6.08 has no dependsOnPrior and TypeError'd on missing visitId (journey design, not an oracle change). |
| (2b) `P2091_QA_FORCE_NOT_RUN=J6.08` journeys J6 (clean isolation) | 19:48:24 – 19:48:46 | **7/0/0/1** | **1** | Proves not-run alone (failed=0) derives exit 1. |
| typo footgun (pre-alias): `run-p2091.sh … official3` as a journey id | 19:48:56 – 19:49:16 | 0/0/0/0 | 0 (then-current policy) | Archived under `controls/official3-literal-typo-before-alias/`. Replay of the same `results.json` through the fixed `exit-policy.ts` yields `derived_exit=2`. |
| unknown id: `main.ts --journeys NOSUCH` | 19:50:46 – 19:50:47 | 0/0/0/0 | **2** | `SETUP FAILED: unknown journey id(s): NOSUCH`. |
| **positive official3** (alias `official3` → ALL), DISPLAY unset, headless default, TCP pg **55480**, `RG_QA_PG_*` unset except NATIVE + unique ROOT `/tmp/rg-qa-p2126k-official3`, product SHA `d19d2222` | 19:50:57 – 19:51:40 | **138/0/5/0** | **0** | 13 journeys (J1,J1B,J2,J2B,J2S,J3,J4,J4D,J5,J5R,J6,J7,J8). Skips exactly J1.15, J4.19, J5.10, J5.11, J8.09. |

Positive official3 browser confirmation (genuine, headless):

- `official3/results.json` `teacherWeb.browser`: chrome 156.0.8078.47, `display: null`, `headless: true`.
- `official3/logs/main.txt` lines 25–36: J1B.00–J1B.11 all passed; lines 54–63: J2B.00–J2B.09 all passed (22 browser-journey steps). Line 174: `SUMMARY passed=138 failed=0 skipped=5 not-run=0 total=143 unexpected_skips=none derived_exit=0`.
- 19 screenshots under `official3/screens/` (J1B-01..11, J2B-01..08; no BROWSER SETUP FAILED).

`d19d2222` is later product than the P2-126j baseline `ba009a1a`; official3 still holds 138/0/5/0.

## Hygiene

Secret scan with live-password positive control and `evidence-check.sh` recorded in the handoff and `secret-scan.txt`. Logs are `.txt`. No package.json / next-env / historical p2-045 / p2-054 churn committed. Throwaway PG roots and `/tmp/p2091-run-*` scratch trees removed. Worktree `node_modules` removed after the final commit. Disk vs `git ls-files` MATCH at the evidence commit. `git diff --name-only d19d2222..HEAD` is QA paths only. Never pushed.

df after controls (19:51:56 CST): `/` (`/dev/vdc`) 5.5G used / 122G avail, inodes 4%; `/workspace` (`/dev/vdb`) 44G used / 76G avail, inodes 22% (includes this worktree `node_modules` before cleanup).
