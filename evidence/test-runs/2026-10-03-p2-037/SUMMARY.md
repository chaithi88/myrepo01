# TASK-P2-037 — final integrated-product check (RG QA)

Date (America/Chicago): **2026-10-03 ~13:47–13:50 CT**
Worktree: `/workspace/rideguard-wt-qa-p2037`
Branch: `task/P2-037-qa-wave-check`

## Tip actually executed

| Field | Value |
|-------|-------|
| `git rev-parse HEAD` at suite time | **`cc4edee01d7e7179b8d17003e30a1999bc2588d6`** |
| Equals named tip | **yes** |
| Subject | Merge P2-036b exception-cover seed |
| Did not move off the tip | **yes**. Spec `tests/e2e/specs/p2-035-delegate-journey.spec.ts` is on this commit. |
| Prior simulated G1 tip | `6cc288f` — **not expanded** |
| RG-016 | **not closed**. No acceptance gate added. Running `exceptions-api-p2-036.test.ts` is coverage already on the tip, not a close. |

Stage: **simulated** (fresh sqljs + `AUTH_MODE=signed-synthetic`). Not production. Not OIDC. Not physical devices. No product code changes.

Proof of SHA at suite time (before the evidence commit): `rev-parse-before-suites.txt`, `rev-parse-after-playwright-glue.txt`, `rev-parse-playwright-start.txt`.

Harness glue only: `tests/e2e/playwright.config.ts` reporter JSON and `outputDir` retargeted from `evidence/test-runs/2026-10-03-p2-035/` to this folder so the prior matrix was not overwritten. Uncommitted while suites ran. HEAD stayed `cc4edee`.

## Env

- `AUTH_MODE=signed-synthetic` only (legacy-user-id not used)
- `PRESENTATION_TTL_MS=600000` on the API, same as the P2-035 COMMANDS.md, so grant-level denials are not masked by `QR_EXPIRED`
- Fresh sqlite: `evidence/test-runs/2026-10-03-p2-037/rideguard-qa-p2037.sqlite` (seed on first open; **untracked**; no `--force` / `--reset`)
- API `127.0.0.1:4060` (not 4045)
- UIs: teacher `localhost:3055`, parent `localhost:3056`, delegate `localhost:3057`, RCC `127.0.0.1:5197`
- Browser: `DISPLAY=:12`, Playwright channel `chrome`
- Teacher URL `http://localhost:3055` (not 127.0.0.1)
- Shared demo **4000 / 4100 / 3002 / 5173** still listening after the run. Not seeded. Not stopped. Prior QA port 4028 also left alone.
- Servers this run started were stopped after the Playwright log was captured.

## Matrix

Statuses: passed | failed | blocked | not-run. No skips in any executed suite (`# skipped 0` or Playwright `3 passed`).

| Row | Status | Counts / where |
|-----|--------|----------------|
| P2-035 journey (parent create → delegate QR no app → teacher verify → electronic consume distinct from physical → duplicate consumption → staff physical handoff → Parent + RCC same Handed over) | **passed** | Playwright test 1 of 3. `playwright-p2-035.txt` |
| Revoked delegation rejection | **passed** | Playwright test 2. `GRANT_REVOKED`, no QR |
| Expired delegation rejection | **passed** | Playwright test 3. Spec shortens Parent create `windowEnd` to +15s (UI hardcodes +4h; API rejects a past end). Not a product patch. |
| T24 | **passed** | suite inside parent-enhanced 24/24 |
| T25 | **passed** | suite inside parent-enhanced 24/24 |
| T26 | **passed** | suite inside parent-enhanced 24/24 |
| T27 | **passed** | suite inside parent-enhanced 24/24 |
| T28 | **passed** | suite inside parent-enhanced 24/24 |
| T29 | **passed** | suite inside parent-enhanced 24/24 |
| Cancel behavior | **passed** | `pickup-plan-cancel-p2-029a.test.ts` **8/8** |
| Classroom assignment filtering | **passed** | API `classroom-assignment-p2-030a.test.ts` **5/5**; teacher `classroom-filter.test.ts` **16/16** |
| GET /v1/me membership.version | **passed** | `exceptions-api-p2-031b.test.ts` first case asserts integer `memberships[0].version` on GET /v1/me and the post-update read; `exceptions-api-p2-036.test.ts` reads the same field as `expectedVersion`. Suites **8/8** and **3/3** |
| VERSION_REQUIRED | **passed** | membership POST without `expectedVersion` → 409 `VERSION_REQUIRED` in both 031b and 036 |
| STALE_VERSION | **passed** | membership POST stale `expectedVersion` → 409 `STALE_VERSION` in 036. 031b also asserts 409 `STALE_VERSION` on exception resolve (not the membership route). Cancel suite asserts pickup-plan `STALE_VERSION` (missing expectedVersion there is 422, per that existing test). |

Playwright spec file: **3 passed / 0 failed / 0 skipped** (`playwright-p2-035.txt`). Duplicate consumption and electronic-vs-physical are assertions inside the first test, not separate Playwright tests. They ran. Not waived.

Parent-enhanced command was the full folder (`tests/acceptance/parent-enhanced/*.test.ts`): **24 passed / 0 failed / 0 skipped**. T24–T29 were not waived.

## Failures

None. No actual-vs-expected mismatch.

## Not-run

No required row was not-run. Harness, Jordan, and the other P2-028b browser specs were not part of this assignment and were not re-run. That is not a waiver of the P2-035 journey: that spec ran on this tip.

## G1 / RG-016

Prior simulated claim on `6cc288f` **not expanded**. RG-016 **not closed**.

## Shared demo

Ports 4000, 4100, 3002, and 5173 were still listening after this run's processes were stopped. They were not stopped and were not seeded.
