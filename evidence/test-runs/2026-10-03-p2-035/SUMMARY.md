# TASK-P2-035 — Parent → Delegate → Teacher → RCC browser journey (RG QA)

Date (America/Chicago): **2026-10-03 ~13:42 CT**
Worktree: `/workspace/rideguard-wt-qa-p2035`
Branch: `task/P2-035-qa-delegate-journey`

## Tip actually executed

| Field | Value |
|-------|-------|
| `git rev-parse HEAD` at suite time | **`262e5d465c484267212e1f694cfe3bc00f7a3b79`** |
| Equals named tip | **yes** |
| Subject | Merge P2-034b membership.version on GET /v1/me |
| Prior simulated G1 tip | `6cc288f` — **not expanded** |

Stage: **simulated** (fresh sqljs + `AUTH_MODE=signed-synthetic`). Not production. Not OIDC. Not physical devices. No product code changes.

The spec and catalog notes were uncommitted working-tree files on that tip when the suites ran. The evidence commit records them after the run.

## Env

- `AUTH_MODE=signed-synthetic` only (legacy-user-id not used)
- `PRESENTATION_TTL_MS=600000` on the API so the minted QR stays valid through teacher sign-in. Without that, validate checks presentation expiry before grant state and a slow UI would report `QR_EXPIRED` instead of `GRANT_REVOKED` / `ALREADY_CONSUMED` / `GRANT_EXPIRED`. This is the product's own TTL env, not a policy change.
- Fresh sqlite: `evidence/test-runs/2026-10-03-p2-035/rideguard-qa-p2035.sqlite` (seed on first open; **untracked**; no `--force` / `--reset`)
- API `127.0.0.1:4090` (not 4045: Chromium/undici fetch treats 4045 as a bad port, so the first attempt skipped all three cases as "api not reachable". That skip is not a product result.)
- UIs: teacher `localhost:3045`, parent `localhost:3046`, delegate `localhost:3047`, RCC `127.0.0.1:5195` → API `127.0.0.1:4090`
- Shared demo **4000 / 4100 / 3002 / 5173** left running. Not seeded. Not stopped.
- Browser: `DISPLAY=:12`, Playwright channel `chrome`
- Teacher URL `http://localhost:3045` (not 127.0.0.1)
- One synthetic school (Oakridge), one child (Jordan), one enhanced dismissal session (`bbbb2222-2222-4222-8222-222222222221`). The journey delegation is a new Parent create, not the seeded `synth-claim-jordan` / `cccc3333-…3301` grant.

## What the new spec asserts

File: `tests/e2e/specs/p2-035-delegate-journey.spec.ts`

| Case | Status | One-line actual outcome |
|------|--------|-------------------------|
| Parent creates delegation | **passed** | Avery UI create returned 201 claimToken, active chip, not the seeded Jordan grant |
| Delegate claims and presents QR without an app | **passed** | delegate-web `/d/{claim}` confirm-possession minted a QR (`qr-display` img + eligible outcome + child label). No native app |
| Authorized Teacher verifies | **passed** | Enhanced verifier validate showed valid true / consumed false; API grant stayed `active` with null consumption id |
| Staff electronic consume, distinct from physical | **passed** | Pickup staff reserve→commit; UI "physical handoff still separate"; API grant `consumed` while Jordan dismissal was not `handed_over` and Parent broad status was not completed |
| Duplicate consumption rejection | **passed** | Fresh staff page validate of the same opaque: visible `Already consumed` / `ALREADY_CONSUMED` / valid false; reserve disabled; same `consumptionReleaseCommitId` |
| Staff confirms physical handoff | **passed** | Confirm dialog named Jordan and "Physical handoff is separate from consume"; after confirm, dismissal `handed_over` and the shared banner said Physical handoff confirmed. Grant stayed `consumed` with the same commit id |
| Parent and RCC same final outcome | **passed** | API Parent Today Jordan `dismissalState=handed_over` `broadStatus=completed`; Parent card "Handed over" + "Completed"; RCC `outcome-bbbb…2221` text Handed over and `data-broad-status` completed |
| Revoked delegation rejection | **passed** | Parent revoke chip revoked; delegate outcome `revoked`, no QR; teacher `Revoked —` / `GRANT_REVOKED`; consumption id null |
| Expired delegation rejection | **passed** | Parent create POST `windowEnd` shortened to +15s (UI hardcodes +4h; API rejects a past end). After the window, delegate outcome `expired` and no QR; API state `expired`; teacher `Expired —` / `GRANT_EXPIRED`; reserve disabled |
| Electronic vs physical distinct | **passed** | Not collapsed. Consume left dismissal not handed_over; physical confirm is what moved it to handed_over |

Counts: **3 passed / 0 failed / 0 blocked / 0 not-run** in the final spec run (`playwright-p2-035.txt`). Harness `@harness` **passed** 1/1 (`playwright-harness.txt`).

`playwright-results.json` is the last Playwright invocation (harness) because the config writes one JSON file. Counts above come from the txt logs.

## Specs not re-run

Helpers were not changed. `playwright.config.ts` only retargets reporter/outputDir to this folder. Parent shell, RCC shell, Teacher Enhanced, Jordan, and AB-PD-11 headers were **not** re-run on this sqlite. Jordan and Teacher Enhanced both drive the same seeded Jordan dismissal; this journey already moved it to `handed_over`, so a re-run would not be an independent result. Not waived: the new journey itself ran.

## Reconciliation — what P2-028b covered

P2-028b (product tip `16aa782b8e2949aa9180de60b0e5d891823dbbe0`, evidence commit `4fed06f`, later on main) recorded Jordan Parent → Teacher validate/consume/physical → Parent + RCC as **passed** via `tests/e2e/specs/zz-jordan-shared-outcome.spec.ts`. That spec creates a Parent delegation, then the teacher panel validates the **seeded** Jordan opaque token already filled in the field, consumes it, confirms physical handoff, and checks Parent + RCC. It never opens delegate-web and does not present a no-app QR. The same evidence recorded Parent → Delegate → Teacher → RCC as **not-run** because no spec existed. Not-run is not a pass. This P2-035 run is the first execution of that delegate journey. It does not rewrite the old Jordan result into this spec.

Files corrected on this branch so the Jordan pass is not described as the complete delegate journey:

- `evidence/test-runs/2026-10-02-p2-028b-wave-16aa782/SUMMARY.md`
- `evidence/test-runs/2026-10-02-p2-028/SUMMARY.md`
- `evidence/handoffs/TASK-P2-028b.md`
- `docs/acceptance/traceability.md`
- `docs/acceptance/T17-T30-catalog.md`
- `tests/e2e/specs/zz-jordan-shared-outcome.spec.ts` (header comment only)

## G1

Prior simulated claim on `6cc288f` **not expanded**.

## Shared demo

Ports 4000, 4100, 3002, and 5173 were still listening after the run. They were not stopped and were not seeded.
