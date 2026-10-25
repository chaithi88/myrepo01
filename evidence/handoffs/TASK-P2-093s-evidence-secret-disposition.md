# TASK-P2-093s: Disposition of secret-like strings in committed evidence

**Owner:** RG Security · **Base:** `bb8cf15` (main, Teacher P2-093d merged) · **Branch:** `task/P2-093s-evidence-secret-disposition` (local, not pushed)
**Scope:** read-only scan of every tracked file under `evidence/` (including inside `.zip` archives), and a disposition for each finding. No product code changed. No history rewritten. No demo or port 5432 contact. No npm.
**Reproduce:** `python3 evidence/test-runs/2026-10-25-p2-093s-evidence-secret-disposition/scan.py .` → `scan-output.txt`; `python3 .../log-gap.py` → `log-gap-output.txt`. The scripts and outputs print only 10-character token prefixes. The handoff and outputs were checked and contain no full JWT, no signature and no non-default credential.

## Result

- **Escalations: 0.**
- **Redactions: 0.** No REDACT-FORWARD was needed. Every finding is ACCEPT-SYNTHETIC or a false positive.
- **New beyond P2-093d:** two committed Playwright `trace.zip` archives hold **162 full JWT occurrences (9 unique)**. `rg` does not look inside zips, so earlier scans missed them. Like the others, they are synthetic, expired and signed with the dev key, so they are ACCEPT-SYNTHETIC.
- **P2-093d claim check:** "past security runs P2-086s..P2-091s force-added their logs" is **only partly true**. P2-088s2 and P2-088s4 committed **0** `.log` files. See the `*.log` section.

## Signing key (applies to every JWT below)

- Algorithm: HS256 (`{"alg":"HS256","typ":"JWT"}`). No `iss` claim in any token.
- Key: `INSECURE_DEFAULT_SYNTHETIC_HMAC_SECRET` in `services/cloud-api/src/auth/syntheticToken.ts:17-18`, mirrored in `packages/api-client/src/mintSyntheticToken.ts:17-18`, `apps/teacher-web/src/lib/mintDemoToken.ts:14-15`, `apps/rcc/src/api/syntheticAuth.ts:10-11` and `tests/e2e/specs/p2-0{45,57}-*.spec.ts`. It is also the commented default in `.env.example:53`.
- The key is committed and documented as local-dev-only: the code comment says "Documented insecure default — local synthetic demos only. Never use in networked/pilot". The value itself reads `…-do-not-use-networked`. `docs/security/findings/SEC-003.md:12` and `SEC-016.md:9` record it as an accepted local residual that blocks networked/pilot use.
- Audience `rideguard-local` (`DEFAULT_SYNTHETIC_AUD`). Every token carries `syn: true`.
- `verifySyntheticToken` rejects `exp <= now` (`syntheticToken.ts:127-130`).
- **All 13 unique full tokens verify against this committed dev key, and all 13 are expired** (checked locally with HMAC; signatures were never printed).
- Because the key is public in the repo, a committed token gives no capability beyond what anyone with a checkout can already mint.

## Per-file table: JWTs

Counts are occurrences of `eyJ…` in the file. "Full" means a three-segment token with a real signature.

| Path | Kind | Count | Decoded claims summary | Signing key | Disposition | Rationale |
|---|---|---|---|---|---|---|
| `evidence/test-runs/2026-09-25-p2-018-security-recheck/mint-token.txt` | Full JWT, same token twice (`token` + `authorization: Bearer`) | 2 (1 unique) | `eyJhbGciOi…`; HS256; no iss; aud `rideguard-local`; sub `…333333333301` = seed `userOakRcc`; syn true; iat 2026-09-25 19:08Z; exp 2026-09-26 19:08Z (**expired**) | Committed dev key (verifies) | ACCEPT-SYNTHETIC | Synthetic seed user, documented dev key, expired a month ago, aud local-only; output of P2-018 mint CLI proving `usingInsecureDefaultSecret: true` |
| `evidence/test-runs/2026-09-25-p2-022-tcp-pg/03-mint-token.txt` | Full JWT, same token twice | 2 (1 unique) | `eyJhbGciOi…`; HS256; no iss; aud `rideguard-local`; sub `userOakRcc`; syn true; exp 2026-09-26 21:18Z (**expired**) | Committed dev key (verifies) | ACCEPT-SYNTHETIC | As above |
| `evidence/test-runs/2026-10-09-p2-057/playwright/ATTEMPT3-p2057-teacher-hold-output/…/trace.zip` | Full JWT inside Playwright trace (network log) | 9 (1 unique) | `eyJhbGciOi…`; HS256; aud `rideguard-local`; sub `…333333333302` = seed `userOakTeacher`; syn true; exp 2026-10-10 20:32Z (**expired**) | Committed dev key (verifies) | ACCEPT-SYNTHETIC | Synthetic seed user, dev key, expired. Binary archive, and redaction is not needed |
| `evidence/test-runs/2026-10-09-p2-057/playwright/INVALID-nonfresh-p2045-rcc-closure-output/…/trace.zip` | Full JWT inside Playwright trace | 153 (8 unique) | `eyJhbGciOi…`; HS256; aud `rideguard-local`; subs: seed `userOakAdmin` (…304), `userOakRcc` (…301), and e2e fixtures `…333333404503` (proposer) and `…333333404504` (reviewer) from `tests/acceptance/p2-045/harness.ts:43-44`; syn true; exp 2026-10-10 20:26–20:27Z (**all expired**) | Committed dev key (verifies) | ACCEPT-SYNTHETIC | As above. Fixture UUIDs are synthetic patterned IDs |
| `evidence/test-runs/2026-09-25-p2-019-teacher-signed-tokens/mint-demo-tokens.txt` | Truncated (header + 11 payload chars + `…`) | 5 | Header HS256/JWT; payload prefix decodes only to `{"sub"`; labelled subs are seed users …301/302/303/305 | n/a (no signature present) | ACCEPT-SYNTHETIC | Not a usable token, since the signature is absent. This is the "p2-019 mint-token" file P2-093d named |
| `evidence/test-runs/2026-09-25-p2-021-playwright-auth/app-logs/seed.txt` | Truncated (`seed-cli.ts:82` prints `token.slice(0,48)...`) | 3 (+1 false positive `relCaseyJordan`) | Header HS256/JWT; payload prefix `{"sub"`; labels `userOakRcc`, `userOakGuardianAvery`, `userOakAdmin` | n/a | ACCEPT-SYNTHETIC | Already truncated at the source, so it cannot be replayed |
| `evidence/test-runs/2026-09-25-p2-021-prep/smoke-seed-fresh-sqlite.txt` | Truncated (seed CLI) | 3 (+1 FP) | As above | n/a | ACCEPT-SYNTHETIC | As above |
| `evidence/test-runs/2026-10-02-p2-032-local-demo/04-seed-no-force.txt` | Truncated (seed CLI) | 3 (+1 FP) | As above | n/a | ACCEPT-SYNTHETIC | As above |
| `evidence/test-runs/2026-09-25-p2-022-edge-sim-signal-tcp/03-mint-token.txt` | Pre-redacted (`header…payload8…tail12`; `JWT_REDACTED=` with `[REDACTED_PAYLOAD_154chars]`) | 3 | Header fragment `{"alg":"HS256",`; payload not recoverable | n/a | ACCEPT-SYNTHETIC | Already redacted when committed; no usable token |
| `evidence/test-runs/2026-09-25-p2-022-edge-sim-signal-tcp/SUMMARY.txt` | Pre-redacted shape | 1 | Not recoverable | n/a | ACCEPT-SYNTHETIC | As above |
| `evidence/test-runs/2026-09-25-p2-020c-security-recheck/sanitize-probe.{mjs,test.ts,txt}` (3 files) | Fake fixture `eyJhbGciOi….abc.def` + regex `/eyJhbGci/` | 2 + 2 + 2 | Header `{"alg":"HS256"}` only; payload/signature are 3-char placeholders | n/a | ACCEPT-SYNTHETIC | Sanitizer test input, not a token |
| `evidence/handoffs/TASK-P2-025.md`, `TASK-P2-025c-security-recheck.md`, `test-runs/2026-10-02-p2-025c-security-recheck/{SUMMARY.txt,sec016-mobile-probe.ts}`, `test-runs/2026-10-25-p2-093d-teacher-docs/LOG-BACKFILL.md` | Literal `eyJ` in prose and assertions | 1 + 1 + 1 + 3 + 1 | No token | n/a | ACCEPT-SYNTHETIC (false positive) | A text or regex pattern only |
| `evidence/test-runs/2026-10-25-p2-093c-…/seed-db-{g,l}.log`, `p2-057 …/V1-2-…png`, `INVALID-… trace.zip` (`eyJp`) | `relCaseyJordan` substring / binary noise | 1 each | No token | n/a | False positive | Not a JWT |

**JWT counts:** 20 tracked text files contain `eyJ`, with 42 occurrences. The task regex `eyJ…\.…\.` matches 8 files. Only **2 text files hold full tokens (4 occurrences, 2 unique)**, and **2 zip archives hold 162 occurrences (9 unique)**. That makes 13 unique full tokens in total, all expired and all dev-key-signed. P2-093d's "10 files" does not exactly match any of these counts. The closest set is the 11 Sep 25–Oct 2 files above (p2-018, p2-019, p2-021 ×2, p2-022 ×3, p2-032, p2-020c ×3), most of which hold truncated, redacted or fixture strings rather than tokens.

## Per-file table: `postgres://user:pass@` URLs

All 781 userinfo URLs in tracked text evidence fall into these groups:
- **737** masked (`***`, `${PW}`, `<pw>` …) throwaway loopback instances on ports 5548x/5544x/5587x/5599x/5508x/5596x.
- **34** of the dev default `rideguard:rideguard@`.
- **8** that are the sed redaction regex (`s#(://[^:]+:)[^@]*@#\1***@#g`) in scripts, not URLs.
- **2** non-loopback hits, both masked:
  - `${HOST}` template in `p2-051-migrate-script/verify.mjs:11`.
  - `u:***@10.0.0.5` in `p2-085b/logs/H-seed-fixtures-pg-guard.txt:7`. This is a guard self-test negative case whose next line is "refused: pg host must be loopback".

**No cleartext credential other than the dev default was found.**

Dev default reference: `.env.example:12-13` (`postgresql://rideguard:rideguard@localhost:5432/rideguard_{cloud,edge}`), `infra/docker-compose.yml` (`POSTGRES_USER/PASSWORD: rideguard`, comment "Synthetic local credentials only (match .env.example placeholders)"), `infra/README.md:12-13`, `infra/LOCAL_DEMO.md:19`.

| Path | Kind | Count | Host:port/db | Matches dev default? | Disposition | Rationale |
|---|---|---|---|---|---|---|
| `evidence/handoffs/TASK-P2-022.md` | `rideguard:rideguard@` | 3 | 127.0.0.1:5432/rideguard_cloud ×2, /rideguard_edge ×1 | Yes | ACCEPT-SYNTHETIC | Documented local docker/dev default, loopback only |
| `evidence/handoffs/TASK-P2-022-backend-seed-cli.md` | same | 1 | 127.0.0.1:5432/rideguard_cloud | Yes | ACCEPT-SYNTHETIC | same |
| `evidence/handoffs/TASK-P2-032.md` | same | 1 | 127.0.0.1:5432/rideguard_cloud | Yes | ACCEPT-SYNTHETIC | same |
| `evidence/handoffs/TASK-P2-072.md` | same | 1 | 127.0.0.1:5432/rideguard_edge | Yes | ACCEPT-SYNTHETIC | same |
| `evidence/handoffs/TASK-W1-019.md` | same | 1 | localhost:5432/rideguard_ (prose) | Yes | ACCEPT-SYNTHETIC | same |
| `evidence/test-runs/2026-09-17-w1-019-pglite/verify-output.txt` | same | 4 | localhost:5432/rideguard_{cloud,edge} | Yes | ACCEPT-SYNTHETIC | Echo of `.env.example` TCP form |
| `evidence/test-runs/2026-09-17-w1-022-pglite-store/pglite-verify.txt` | same | 4 | localhost:5432/rideguard_{cloud,edge} | Yes | ACCEPT-SYNTHETIC | same |
| `evidence/test-runs/2026-09-25-p2-022-tcp-pg/01-health-locking.txt` | same | 5 | 127.0.0.1:5432/rideguard_{cloud,edge} | Yes | ACCEPT-SYNTHETIC | Local embedded-postgres |
| `evidence/test-runs/2026-09-25-p2-022-tcp-pg/02-migrate.txt` | same | 2 | 127.0.0.1:5432 | Yes | ACCEPT-SYNTHETIC | same |
| `evidence/test-runs/2026-09-25-p2-022-edge-sim-signal-tcp/05-tcp-health.txt` | same | 2 | 127.0.0.1:5432 | Yes | ACCEPT-SYNTHETIC | same |
| `evidence/test-runs/2026-09-25-p2-022-edge-sim-signal-tcp/SUMMARY.txt` | same | 1 | 127.0.0.1:5432 | Yes | ACCEPT-SYNTHETIC | same |
| `evidence/test-runs/2026-10-02-p2-032-local-demo/01-pg-stop.txt` | same | 2 | 127.0.0.1:5432 | Yes | ACCEPT-SYNTHETIC | same |
| `evidence/test-runs/2026-10-02-p2-032-local-demo/02-pg-start.txt` | same | 2 | 127.0.0.1:5432 | Yes | ACCEPT-SYNTHETIC | same |
| `evidence/test-runs/2026-10-02-p2-032-local-demo/03-pg-health.txt` | same | 2 | 127.0.0.1:5432 | Yes | ACCEPT-SYNTHETIC | same |
| `evidence/test-runs/2026-10-02-p2-032-local-demo/README.md` | same | 1 | 127.0.0.1:5432 | Yes | ACCEPT-SYNTHETIC | same |
| `evidence/test-runs/2026-10-09-p2-051b-ci-migrate/NOTES.md` | same | 2 | 127.0.0.1:5432 | Yes | ACCEPT-SYNTHETIC | same |

**URL count:** 34 occurrences in 16 files: 23 on `127.0.0.1:5432`, 11 on `localhost:5432`, all on `rideguard_cloud` or `rideguard_edge`. No URL has a non-localhost host or a credential that differs from the dev default. P2-093d said 27, and I could not reproduce that number: `rg -o` and per-line counts both give 34 at `bb8cf15`. Limited to the Sep 25–Oct 2 run directories, the count is 17 lines in 8 files.

## Other secret classes

- **Bearer with raw UUIDs:** `Authorization: Bearer 33333333-…-3301/05/06` in `TASK-P2-001.md`, `TASK-P2-005.md` and `TASK-P2-015.md`. These are synthetic seed `app_user.id`s from the legacy-user-id era, which is now rejected by default (`UNSIGNED_TOKEN_REJECTED`). **ACCEPT-SYNTHETIC.** The many "raw Bearer app_user.id is rejected" lines are test titles, so they are false positives.
- **`PGPASSWORD=rideguard`** in 3 `counts.sh` files (p2-089, p2-092, p2-099-dryrun), and **`password: 'rideguard'`** in 7 `pgtool.cjs`/`schema-check.cjs`/`counts.mjs` files (p2-046/063/075/089/090). All are the dev default on 127.0.0.1. **ACCEPT-SYNTHETIC.**
- **`secret: 'wrong-secret-for-probe'`** (`p2-018 independent-probe.mjs:88`) is a deliberately wrong key used in a negative test. **ACCEPT-SYNTHETIC.**
- **Seed QR opaque token `synth-qr-opaque-jordan-2026-09-17`** appears in 17 tracked evidence files. Its source of truth is `services/cloud-api/src/db/ids.ts:52`. It is synthetic seed data, and P2-093d removed it from the docs only. **ACCEPT-SYNTHETIC.**
- **Private keys (`BEGIN … PRIVATE KEY`), AWS `AKIA…`, GitHub `ghp_/gho_/github_pat_`, Slack `xox?-`, `sk-…`:** 0 hits. The single "private keys" match is prose in `p2-042fg-security-recheck/README.md:58`.
- **Throwaway-instance passwords:** all are masked (`***` or a variable) in every tracked file.

## Redactions

None. REDACT-FORWARD was not needed, so no working-tree file was changed except the new evidence and this handoff. History was not rewritten.

## Observations (not dispositions; no policy proposed)

1. **Archives are a scan blind spot.** `rg` and `git grep` do not decompress `.zip`, so Playwright `trace.zip` files carry full request headers, including Bearer tokens. Those found here are synthetic, but any future scan should include archives. `scan.py` does.
2. The dev-default credential `rideguard:rideguard` is also what the local demo instance on 127.0.0.1:5432 uses. That is as documented and loopback-only, and it is already covered by the existing networked/pilot residuals (SEC-003/SEC-016).

## `*.log` gap (root `.gitignore` line 7: `*.log`)

A plain `git add` silently drops `*.log`. I compared each evidence directory's README/SUMMARY/COMMANDS/NOTES/PLAN `.log` references, with brace lists expanded, against `git ls-files`. I did not recover any lost logs.

**Directories whose docs cite `.log` files that are not in git:**

| Directory | Missing (cited, untracked) | Committed by |
|---|---|---|
| `2026-09-17-p2-012-sec014-rate-limit` | `npm-test.log`, `focused-claims.test.log` (SUMMARY.md:30 "Artifacts") | RG Backend |
| `2026-10-09-p2-045` | `reg-b1-a2-p2-042d.log`, `reg-events-p2-042b.log` (SUMMARY.md:73) | RG QA/Coordinator |
| `2026-10-09-p2-056` | `teacher-web-integration-server.log` (README.md:16) | RG Coordinator |
| `2026-10-15-p2-062` | `logs/pg-initdb.log`, `logs/pg-postgres.log`, `logs/pg_ctl-*.log` (SUMMARY.md:69) | RG QA |
| `2026-10-15-p2-071-snapshot-restore` | `before-start.log`, `after-start.log`, `after-stop.log`, `after-rerun.log`, `negative-missing-pg_wal.log` (README) | RG Coordinator |
| `2026-10-15-p2-072-edge-migrations` | `scratch-migrate-run1.log`, `scratch-migrate-run2.log` (README) | RG Coordinator |
| `2026-10-16-p2-090-restart-recovery` | `logs/postgres-start.log` (README.md:5) | RG Coordinator |
| `2026-10-25-p2-099-dryrun` | `throwaway-cloud-api-4900.log` (README.md:34) | RG Coordinator |

These were checked and are not gaps:
- `p2-042fg-security-recheck`: `contracts.log` and `rcc-realapi.log` are explicitly "out of scope (not copied)".
- `p2-054` and `p2-057`: `initdb.log` and `postgres.log` are `/tmp` paths in COMMANDS.md, and the copies were committed as `logs/*-55449.txt`.
- P2-093c and the other P2-085t/u/v and P2-093/093b folders were already backfilled by P2-093d, so there is no residual gap.

**Security evidence directories:**

| Run | Tracked `.log` | Status |
|---|---|---|
| P2-042fg, 054s, 055s, 057s, 058s, 061s, 079s, 081s, 082s, 083s, 084s | 9/9/13/19/22/18/14/9/11/14/36 | Present; no cited log missing |
| **P2-086s** (`c057b0f`) | 29 | Force-added ✔ |
| **P2-088s** (`c955877`) | 33 | Force-added ✔ |
| **P2-088s2** (`871d206`, recommit after restart) | **0** | **Gap.** 36 run logs exist only as ignored files in `/workspace/rideguard-wt-security-p2088s2/evidence/test-runs/2026-10-16-p2-088s2-security-recheck/`. The commit has scripts and probes only, and no `TASK-P2-088s2` handoff is on main |
| **P2-088s3** (`1bc335b`) | 43 | Force-added ✔ |
| **P2-088s4** (`8d4c5e4`) | **0** | **Gap.** 7 logs (`probe-p2088s4-{sqljs,pglite,pg}.log`, `pg-preconnect-guard.log`, `pg-teardown.log`, `run-s4.log`, `tsc-cloud-api.log`) exist only as ignored files in `/workspace/rideguard-wt-security-p2088s4/…`. The handoff records the results |
| **P2-091s** (`5cae542`) | 58 | Force-added ✔ (README-cited logs all present) |
| Pre-Oct-9 security runs (P2-004…P2-027c, W1-0xx) | 0 | Their evidence is `.txt`/`.md`; no `.log` is cited |

**Correction to the premise:** P2-086s, 088s, 088s3 and 091s did force-add their logs. **P2-088s2 and P2-088s4 did not.** Those results still stand, because they are recorded in the P2-088s4 handoff and in Coordinator reports, and P2-091s re-ran the earlier probes with logs committed. But the raw logs for those two rounds are not in git. A read-only pre-scan of the 43 ignored files found 0 JWTs and 0 cleartext pg URLs. Per this task they were **not** backfilled here. Backfilling them is a separate, small follow-up if Coordinator wants it.

**Rule from now on (RG Security):** security run logs are force-added (`git add -f <file>.log`) only after a secret scan (JWT, userinfo URL, Bearer, key, password). The alternative is to save them as `.txt`. After each commit, `git ls-files <dir> | grep -c '\.log$'` is checked against the count on disk. `.gitignore` is not changed, since it is not a Security-owned path.

## Files in this commit
- `evidence/handoffs/TASK-P2-093s-evidence-secret-disposition.md` (this file)
- `evidence/test-runs/2026-10-25-p2-093s-evidence-secret-disposition/{scan.py,scan-output.txt,log-gap.py,log-gap-output.txt}`
