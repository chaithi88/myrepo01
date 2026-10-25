# VERIFIED STATUS SNAPSHOT — RG Coordinator inventory

**Generated:** 2026-09-17 08:37 CDT (America/Chicago)  
**Scope:** `/workspace/rideguard` (+ listed local worktrees). No invented evidence.  
**Production deploy:** none observed (expected).

---

## 1. Git remotes, HEAD, worktrees

| Item | Observed value |
|------|----------------|
| Remotes | **none** (`git remote -v` empty; D02 local-only) |
| Branch | `main` (clean working tree at finalize) |
| HEAD (full) | `639a3a0a44307f417304fa4dbbc474ab95354ed8` |
| HEAD (short) | `639a3a0` — *Record official logo accept; unblock RG-010 on board.* |
| Committer time | 2026-09-17 13:36:41 UTC → **08:36:41 CDT** |

**Note:** During this inventory (~08:35–08:37 CDT) `main` advanced while tests ran:

| Hash | Subject |
|------|---------|
| `32a1d3c` | Mark TASK-W1-011 Design D03 doc-align integrated. |
| `c51c332` | Add official RideGuard Kit logo raster assets from Chandra. |
| `639a3a0` | Record official logo accept; unblock RG-010 on board. |

Test commands below were executed against the on-disk tree under `/workspace/rideguard` in that window (logo-only commits; suite packages unchanged for pass counts).

### Worktrees (`git worktree list`)

| Path | HEAD | Branch |
|------|------|--------|
| `/workspace/rideguard` | `639a3a0` | `main` |
| `/workspace/rideguard-wt-backend` | `32a1d3c` | `task/W1-010-backend-rcc-api-gaps` |
| `/workspace/rideguard-wt-design` | `c4331a9` | `task/W1-design-d03-doc-align` |
| `/workspace/rideguard-wt-edge` | `9fea00a` | `task/W1-007-edge-durable-ingest` |
| `/workspace/rideguard-wt-rcc` | `a6fe59a` | `task/W1-008-rcc-live` |
| `/workspace/rideguard-wt-teacher` | `9282b1a` | `task/W1-009-teacher-staging-handoff` |

---

## 2. Delivery docs (read)

### `docs/delivery/BACKLOG.md` (as of finalize; tip `639a3a0` tweaked RG-010 row)

| Milestone focus | M1 vertical slice / G0→G1 (not G1 complete) |
|-----------------|-----------------------------------------------|
| Wave-1 integrated (claimed) | W1-001..009, W1-011 (D03 doc-align) |
| RG-010 | **ready to start** (RG-008/009 integrated; QA agent not yet created) — was “blocked” in earlier wording |
| Partial | RG-003 (threat model), RG-004 (Docker/sim env) |
| Not started | RG-011..RG-027 |

### `docs/delivery/tasks.csv` status column (verbatim)

| task_id | status |
|---------|--------|
| RG-001 | done |
| RG-002 | done |
| RG-003 | partial |
| RG-004 | partial |
| RG-005 | done |
| RG-006 | implemented_local_sqlite |
| RG-007 | done_simulators |
| RG-008 | done_simulated_local |
| RG-009 | done_simulated_local_standard |
| RG-010 | not_started |
| RG-011..RG-027 | not_started |
| W1-004..W1-009, W1-011 | done |

### `docs/delivery/OPEN_DECISIONS.md` (blocking / local)

| ID | Status | Blocking? |
|----|--------|-----------|
| D02 | unresolved — no origin/remote | remote publish blocked |
| D03 | **accepted** (theme + official raster logo `c51c332`) | SVG optional |
| L01 | open — Docker/`psql` not found | integration / Postgres |
| L02 | accepted local (npm) | no |
| Others | mostly unresolved / proposed | pilot/M4/prod as noted |

### `evidence/status/DAILY_STATUS.md`

- Still dated as post W1-001..005 narrative; **stale vs tip** (omits W1-011 integrate stamp, official logo accept, RG-010 “ready to start”).
- Claims cloud-api **11/11** historically for W1-001; live suite now **19/19** (includes W1-006).
- Correct on: no remotes; simulated edge; sql.js interim; synthetic bearer auth; not production-ready.

---

## 3. Handoffs inventory (`evidence/handoffs/*.md`)

| File | Branch / commit refs claimed | Paths claimed (summary) | Commit exists? | Ancestor of current main tip? |
|------|------------------------------|-------------------------|----------------|-------------------------------|
| `TASK-W1-001.md` | `task/W1-001-backend-persist`; impl `1ec1475` | `services/cloud-api`, `database/sqlite/*`, `database/migrations/0001_*`, evidence test-runs `2026-09-17-w1-001-*` | yes | yes (`1ec1475`) |
| `TASK-W1-002.md` | `task/W1-002-design-tokens` (no fixed impl SHA in body; BACKLOG cites `78fa722`) | `packages/ui/**`, `docs/design/**` | `78fa722` yes | yes |
| `TASK-W1-003.md` | `task/W1-003-edge-simulators`; `83a66b75163ad8a4589e7066ff27d5c2503c92ae` | `packages/device-adapters/**`, `services/edge/**`, `tests/device-fixtures/**`, `evidence/test-runs/2026-09-17-w1-003-edge-simulators/*` | yes | yes |
| `TASK-W1-004.md` | `task/W1-design-enhanced-delegate-states`; `c3ff17c12650c829dc0acf04b5d8466c04a1dd17` (BACKLOG `aa183cd` stamp) | `docs/design/screens/enhanced-verification.md`, `delegate-qr.md`, README, a11y | yes | yes |
| `TASK-W1-005.md` | `task/W1-design-parentview-today`; `94135badcb10e74dfc6f8189af829c4e3d8c10e0`; base main `9590fb8` | `docs/design/screens/parentview-today.md`, README, a11y | yes | yes |
| `TASK-W1-006.md` | `task/W1-006-backend-observations-enhanced-write`; `f3aea456d0875c456b12e83b2c71cc30be26c418` | cloud-api services/routes/tests, `database/*0002*`, `evidence/test-runs/2026-09-17-w1-006-obs-enhanced/` | yes | yes |
| `TASK-W1-007.md` | `task/W1-007-edge-durable-ingest`; impl `5a2577d…`, evidence `5e7e0c8…`, tip `4e8256e…` | `services/edge/src/*` (durable log, forwarder, Fastify), `evidence/test-runs/2026-09-17-w1-007-edge-durable-ingest/*` | yes | yes (`5a2577d`) |
| `TASK-W1-008.md` | `task/W1-008-rcc-live` (“see git tip after handoff”) | `apps/rcc/**`, `evidence/test-runs/2026-09-17-rg-008-rcc-live/` | branch tip `a6fe59a` present | integrated content on main (suite green) |
| `TASK-W1-009.md` | `task/W1-009-teacher-staging-handoff`; impl `24f6319`; tip `0c7a4b4` | `apps/teacher-web/**`, `evidence/test-runs/2026-09-17-w1-009-teacher-web/*` | yes | yes (`24f6319`) |
| `TASK-W1-design-d03-doc-align.md` | `task/W1-design-d03-doc-align`; base `9df0b42…`; commit `76cfdd5…` | design docs + `packages/ui/README.md` | yes | yes |

**CSV path mismatches (missing files named in `tasks.csv`):**

| tasks.csv `evidence_path` | Present? | Actual handoff present |
|---------------------------|----------|------------------------|
| `evidence/handoffs/RG-008.md` | **MISSING** | `evidence/handoffs/TASK-W1-008.md` OK |
| `evidence/handoffs/RG-009.md` | **MISSING** | `evidence/handoffs/TASK-W1-009.md` OK |

Other done-task evidence dirs checked present:  
`2026-09-17-w1-001-cloud-api`, `w1-001-backend-persist`, `w1-003-edge-simulators`, `w1-006-obs-enhanced`, `w1-007-edge-durable-ingest`, `rg-008-rcc-live`, `w1-009-teacher-web`.

---

## 4. Key path presence

| Path | Status |
|------|--------|
| `services/cloud-api` | PRESENT |
| `services/edge` | PRESENT |
| `apps/rcc` | PRESENT |
| `apps/teacher-web` | PRESENT |
| `packages/ui` | PRESENT |
| `docs/design/brand` | PRESENT (`README.md`, `references/`, `rideguard-kit-logo.png`) |

Also confirmed present: `packages/domain`, `packages/device-adapters`, `packages/contracts`, `database/schema.sql`, design screen docs for enhanced/delegate/parentview.

---

## 5. Live test runs (exact commands + results)

Working directory: `/workspace/rideguard`. Captured ~**08:35–08:36 CDT**.

| Command | Exit code | Pass / fail (TAP or vitest) | Notes |
|---------|-----------|-----------------------------|-------|
| `npm run test -w @rideguard/domain` | **0** | **17 pass / 0 fail** (5 suites) | Domain state machines |
| `npm run test -w @rideguard/device-adapters` | **0** | **15 pass / 0 fail** (5 suites) | Labeled SIMULATED |
| `npm test -w @rideguard/cloud-api` | **0** | **19 pass / 0 fail** (2 suites) | M1 persist 11 + W1-006 obs/Enhanced 8 |
| `npm run test -w @rideguard/edge` | **0** | **27 pass / 0 fail** (9 suites) | Includes adapter fixtures + durable/forwarder/HTTP SIMULATED |
| `npm run test -w @rideguard/ui` | **0** | **8 pass / 0 fail** (1 suite) | build + `scripts/selfcheck.mjs` |
| `npm test -w @rideguard/rcc` | **0** | **9 passed / 0 failed** (3 files, vitest) | Unit only |
| `npm test -w @rideguard/teacher-web` | **0** | **6 pass / 0 fail** (1 suite) | **Unit only** — script is `test/api-client.test.ts` |

### Teacher-web integration

- Package defines separate `test:integration` → `test/integration-live.test.ts` (needs live cloud-api).
- **Not invoked** by requested `npm test -w @rideguard/teacher-web` (unit-only by design).
- At inventory time `GET http://127.0.0.1:4000/health` returned **200**, but integration suite was **skipped** per command scope.
- Prior handoff claims integration 3/3 in `evidence/test-runs/2026-09-17-w1-009-teacher-web/` (historical artifact; not re-run here).

### Aggregate

| Suites run | All exit 0? | Total unit tests counted |
|------------|-------------|---------------------------|
| 7 workspace targets | **yes** | 17+15+19+27+8+9+6 = **101** pass, **0** fail |

---

## 6. Major surface classification

Labels used: **documentation** / **implemented** / **unit-tested** / **simulated** / **deployed**.  
**deployed = no** for all (no production / no remote).

| Surface | Classification | Basis |
|---------|----------------|-------|
| `docs/product`, contracts OpenAPI, ADRs | documentation (+ implemented contracts) | files present; RG-001/002 done |
| `docs/design/**`, `docs/design/brand` | documentation | matrices + brand pack; W1-002/004/005/011 |
| `packages/ui` | implemented + unit-tested | tokens/selfcheck 8/8; not a deployed UI host |
| `packages/domain` | implemented + unit-tested | 17/17 |
| `packages/device-adapters` | implemented + unit-tested + **simulated** | 15/15; no hardware |
| `services/cloud-api` | implemented + unit-tested + **simulated** (sql.js + synthetic bearer) | 19/19; **not** Postgres/OIDC/production |
| `services/edge` | implemented + unit-tested + **simulated** | 27/27; Fastify host; no hardware bench |
| `apps/rcc` | implemented + unit-tested + **simulated** local | 9/9 vitest; talks to local API |
| `apps/teacher-web` | implemented + unit-tested + **simulated** local Standard | 6/6 unit; Enhanced UI deferred |
| Hardware / SMS / SIS / OIDC / staging cloud | **not implemented** | open decisions D05/D09/L01 etc. |
| Production | **not deployed** | D02 no remote; G3–G5 not started |

---

## 7. Missing / stale evidence for tasks marked done

| Issue | Detail |
|-------|--------|
| `tasks.csv` RG-008 / RG-009 `evidence_path` | Points to missing `evidence/handoffs/RG-008.md` / `RG-009.md`; real handoffs are `TASK-W1-008.md` / `TASK-W1-009.md` |
| `DAILY_STATUS.md` | Stale vs HEAD `639a3a0` and vs live cloud-api **19/19**; still narrates early wave incompletely |
| W1-008 handoff body | Does not pin a single implementation SHA (says “see git tip”); content is on main and tests pass |
| Teacher integration | Marked done in backlog with live evidence dir present, but **this snapshot did not re-run** `test:integration` |
| Postgres / Docker (L01) | Still unproven for any “done” backend task claiming real DB — correctly labeled local SQLite / simulated |
| RG-003 / RG-004 | Still **partial** (not done) — threat model incomplete; Docker/sim env blocked |

No fabricated test logs created beyond this snapshot’s command capture.

---

## 8. Commands to reproduce this verification

```bash
cd /workspace/rideguard
git remote -v
git rev-parse HEAD
git branch -v
git worktree list
test -d services/cloud-api && test -d services/edge && test -d apps/rcc \
  && test -d apps/teacher-web && test -d packages/ui && test -d docs/design/brand

npm run test -w @rideguard/domain
npm run test -w @rideguard/device-adapters
npm test -w @rideguard/cloud-api
npm run test -w @rideguard/edge
npm run test -w @rideguard/ui
npm test -w @rideguard/rcc
npm test -w @rideguard/teacher-web
# optional (needs live API): npm run test:integration -w @rideguard/teacher-web
```

---

*End of verified snapshot. Not a production-readiness claim. Gate remains G0→G1 in progress.*

## P2-100 board refresh — verified 2026-10-25 2:26 PM CT (America/Chicago)

- **main HEAD at refresh base:** `6e5d500` (only evidence merges since `1fe6030`: `1a6d0f5` QA post-merge, `6e5d500` Security P2-088s). No code changes since `1fe6030`.
- **Last tested product commit (P2-088 integrated):** `b638854` (merged 2026-10-16 4:20 PM CT, approved by Chandra); Security P2-088s4 PASS `8d4c5e4`; QA P2-088q PASS `fad7256`.
- **Running demo:** `e453dc0` from `/workspace/rideguard-wt-devops-p2089` on 127.0.0.1 (P2-089, evidence `ead2c20`); cloud 0017 applied, **0018 NOT applied**. Demo predates P2-088.
- **Coordinator re-verification on 1a6d0f5 (2:19–2:26 PM CT, `/workspace/coord-verify-1025/SUMMARY.txt`):** build/typecheck/contracts pass; cloud-api 825/825 sql.js; **PGlite 820/821 (1 fail: media-url-sec010-p2-027; isolated rerun passed)**; teacher 137, parent 33, delegate 31, RCC 219 pass; handoff-r1-r2 7/7 and p2-088q 11/11 on sql.js, PGlite and TCP pg; acceptance 127/127 sql.js, 120/120 TCP pg; TCP pg guard self-test pass. **Migration re-run FAILED:** `0018_p2_088_release_reservation_party.sql` — constraint `release_reservation_exactly_one_party` already exists (not idempotent) → P2-099.
- **Security findings (corrected):** NF-1, NF-2, OPEN-1, **NF-4 (medium), NF-5, NF-7, NF-8 (low)** fixed in P2-088 (TASK-P2-088.md Rounds 3–4) and rechecked: P2-088s2 probes re-run in P2-088s3 PASS 120/120 sqljs, 120/120 PGlite, 122/122 TCP pg (s2 handoff fbcfa9e lost in box restart; s3 carries the recheck); QA P2-088q Q9 covers the NF-4 race; P2-088s4 PASS. LOW-R1J (P2-086s pg loser VISIT_MISMATCH vs ALREADY_CONSUMED) is claimed fixed by the NF-4 lock (TASK-P2-088.md Round 3) but NOT independently rechecked; it stays open pending Security P2-091s. **Open: NF-6 (low, documented caveat, not rechecked, unassigned).** **SEC-004 OPEN (high, blocks live actuation).** G1 simulated only.
- **RG-016: partially_complete** — Architect matrix (`docs/architecture/RG016_ACCEPTANCE_MATRIX.md`, on main via 25dd4a0): 3 met, 2 not met (PRD-009.1 bus/walker, T41), 5 unverified.
- **In progress (assigned Oct 25):** P2-091 QA, P2-091s Security, P2-092 DevOps, P2-093 Teacher, P2-094 Backend, P2-095 Parent, P2-096 RCC, P2-098 Teacher, P2-099 Backend. Done: P2-097 (merged 25dd4a0), P2-100 (board refresh).
- **Open known issues:** QA P2-088 post-merge run partial (a428efc); p2-035 browser journey flaky on PGlite (2/3 fail, untriaged).
- **Awaiting Chandra:** see `docs/delivery/OPEN_DECISIONS.md` § P2-100.
