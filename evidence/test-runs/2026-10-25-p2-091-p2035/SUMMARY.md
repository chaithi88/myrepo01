# P2-091 / p2-035 delegate journey: spec update for P2-093b/P2-093c, re-run on sqljs, PGlite and pg

- **SHA under test:** `bb8cf15` (main; contains P2-093c 584e84b, P2-093b 0b03ebd, P2-099 c1ff2c8, P2-093 909bdee). `npm ci` re-run at bb8cf15 (exit 0); `@rideguard/domain` + `@rideguard/api-client` rebuilt.
- **Run by:** RG QA, 2026-10-25 15:22–15:25 CT (America/Chicago). Worktree `/workspace/rideguard-wt-qa-p2091`, branch `task/P2-091-e2e-journeys`.
- **Spec:** `tests/e2e/specs/p2-035-delegate-journey.spec.ts` (only file changed in this commit besides this evidence).
- **Statuses:** passed / failed / skipped / not-run only.

## Results (each driver on a FRESH store; nothing reused between runs)

| Driver | Store | /health persistence | passed | failed | skipped | not-run |
|---|---|---|---|---|---|---|
| sqljs | new `CLOUD_SQLITE_PATH` in a fresh `mktemp -d /tmp/p2091-p2035-sqljs-XXXX` | `sqljs` | 3 | 0 | 0 | 0 |
| PGlite | fresh mktemp dir symlinked at `infra/pglite/data` (symlink removed after) | `pglite` | 3 | 0 | 0 | 0 |
| pg | fresh DB `rg_qa_p2091_p2035_1792959856` on throwaway PG 18.4 at 127.0.0.1:55480, migrated by the real `infra/tcp-postgres/migrate.mjs` (strict: exit 0, 18 applied, nothing swallowed), dropped after | `pg` | 3 | 0 | 0 | 0 |

Tests (all 3 drivers): `journey: parent create → delegate QR → teacher verify → staff physical → parent+RCC`; `rejects a revoked delegation (no QR, teacher denial)`; `rejects an expired delegation (short window the API accepts)`. Flaky: 0. No retries were used.

Apps: teacher 3185, parent 3186, delegate 3187, RCC 5185, api 4185 (`AUTH_MODE=signed-synthetic`, explicit `NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:4185`). **`NEXT_PUBLIC_RIDEGUARD_DEMO_HELPERS` was unset** in every app process. Demo untouched: demo PIDs identical before/after (`demo-pids-before.txt`, `demo-pids-after.txt`: 5432=34180, 4000=36168, 5173=36143, 3002=36212, 3003=36213).

## Spec changes (why)

1. **Token entry like an operator (P2-093c removed the seed prefill + gated the Jordan banner behind dev + demo helpers).** The banner dependency is gone. The token is the one minted for the delegate pass (`POST /v1/claims/{t}/presentations`, the call delegate-web makes). It is typed into the Teacher verifier with `pressSequentially`. Before every Validate the spec asserts that the field started empty (no prefill) and holds exactly that token. It also asserts that the demo banner count is 0.
2. **Split ready-card (P2-093b).** The old single "Confirm handoff" dialog was replaced with the `enhanced-ready-card` checks:
   - Authorize is enabled and Physical is disabled before authorize.
   - After authorize, the API state is `release_authorized` with `releaseCommitId` equal to the delegate consumption commit, and Physical is enabled.
   - Physical leads to "Physical handoff completed".
3. **Scoped verifier buttons (since P2-093).** The guardian panel added its own "2. Reserve release" button, which made `getByRole('button', {name:/Reserve release/})` ambiguous (strict-mode violation). That was the cause of the 2 failures in the first sqljs try at 584e84b. The verifier `Reserve release` / `Commit consumption` locators are now scoped to `region "Enhanced verifier panel"`. This is a test bug, not a product finding.

## Commands
```
bash tests/e2e-journeys/p2-091/p2035/run-p2035.sh apps-up  $E
bash tests/e2e-journeys/p2-091/p2035/run-p2035.sh run sqljs  $E
bash tests/e2e-journeys/p2-091/p2035/run-p2035.sh run pglite $E
bash tests/e2e-journeys/p2-091/p2035/run-p2035.sh run pg     $E
bash tests/e2e-journeys/p2-091/p2035/run-p2035.sh apps-down
# E=/workspace/rideguard-wt-qa-p2091/evidence/test-runs/2026-10-25-p2-091-p2035 ; throwaway PG via tests/acceptance/p2-085/throwaway-pg.sh
# (run-p2035.sh is committed with the P2-091 harness commit)
```

## Evidence
- `logs/E-p2035-<drv>.txt` (Playwright list reporter) and `logs/E-p2035-<drv>.json` (Playwright JSON; written here via `PLAYWRIGHT_JSON_OUTPUT_NAME`, so the config default `evidence/test-runs/2026-10-09-p2-045/playwright-results.json` was not churned).
- `logs/run-<drv>.txt` (health and DB lines), `logs/api-p2035-<drv>.txt`, `logs/migrate-p2035-pg.txt`, `logs/{teacher-3185,parent-3186,delegate-3187,rcc-5185,apps-up}.txt`.
- `pw-output-<drv>/.last-run.json`. There are no failure artifacts because all tests passed.
- All logs are written as `.txt`, because the root `.gitignore` `*.log` would silently drop them.

## Evidence integrity and secret scan
See `EVIDENCE-CHECK.txt`. It holds the output of `tests/e2e-journeys/p2-091/evidence-check.sh scan|git <this dir>`:
- The secret scan covers JWT, Bearer, connection strings with an unredacted password, password assignments, the throwaway PG password value, raw `pres_` presentation tokens, claim/opaque token values and `*.log` files.
- The git check confirms that `git status --ignored --short` is empty and that the disk file list equals `git ls-files`.
