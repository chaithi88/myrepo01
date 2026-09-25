# Post P2-015 coordinator re-smoke

Date: **2026-09-25 ~10:51 CT** (America/Chicago)  
Repo: `/workspace/rideguard` tip **`bc46f89`** (`git rev-parse HEAD` = `bc46f8940891ed494fb18e8ebf5099a681ea8f44`)  
Scope: D02 local only; synthetic; **no deploy; no G1**.

## Tip / seed confirmation
- Tip includes P2-015 integrate (`41ebe9a`) + board notes (`fe42dcd`, `bc46f89`).
- Seed IDs match `evidence/handoffs/TASK-P2-015.md`: Jordan Enhanced dismissal `bbbb…2221` `ready_for_pickup`, claim `synth-claim-jordan`, visit/session/verification IDs as documented; relative claim/window TTLs present in `seed.ts`.

## What ran

### cloud-api unit (tip workspace)
```bash
npm test -w @rideguard/cloud-api
```
**PASS 94/94** (0 fail) — includes P2-015 seed readiness + reserve→commit→handoff→confirm-physical; guardian Today/relationships; claim resolve `eligible`.

### Live API curl (fresh seed on disposable port)
- Pre-existing `:4000` was **stale** worktree `rideguard-wt-teacher-enhanced @ 330a2a1` (pre–P2-015) — **not** used for this re-smoke.
- Started tip API: `PORT=4015 CLOUD_SQLITE_PATH=/tmp/rideguard-resmoke-p2015.sqlite npm start -w @rideguard/cloud-api` then stopped after checks.

| Check | Result |
|-------|--------|
| `GET /health` | 200 ok / sqljs |
| Avery `GET /v1/relationships` | 200 — Jordan + Riley active |
| Avery `GET /v1/parent/today` | 200 — schoolDate **2026-09-25**; Jordan **`broadStatus=in-progress`**, `dismissalState=ready_for_pickup` |
| `GET /v1/claims/synth-claim-jordan` | 200 — **`outcome=eligible`** |
| Enhanced session list (Chicago today) | 200 — ENHANCED_SECURITY active |
| Snapshot Jordan dismissal | `ready_for_pickup` on visit `bbbb…2211`, version 1 |
| `POST …/handoff` (RCC + seeded verification) | 200 → `release_authorized` v2 |
| `POST …/confirm-physical-handoff` | 200 → **`handed_over`** v3 |

Enhanced reserve→commit→consume skipped in live curl (already covered by cloud-api 94/94 / P2-015 suite).

### Web apps
| App | Check | Result |
|-----|-------|--------|
| parent-web | `npm run typecheck -w @rideguard/parent-web` | **PASS** |
| teacher-web | `npm run typecheck -w @rideguard/teacher-web` | **PASS** |
| delegate-web | `npm run typecheck -w @rideguard/delegate-web` | **FAIL** — missing `qrcode` / `@types` install in tip `node_modules` (`TS2307`); dependency declared in package.json. Pre-existing install gap, not a P2-015 code regression. |
| delegate-web :3004 | HTTP probe (running from `rideguard-wt-delegate`) | `/` 200; `/d/synth-claim-jordan` **200** |
| parent-web :3003 | HTTP probe | not listening (Connection refused) — typecheck only |

No full browser E2E; no full Next builds.

## Pass / fail summary
- **PASS** for Parent Today + relationships, claim eligible, Teacher Enhanced physical path (API), tip cloud-api 94/94.
- **Residual:** tip `delegate-web` typecheck needs `npm install` (qrcode); parent-web not running locally; stale `:4000` worktree API must not be used for P2-015 QA.

## Healthy for QA P2-008 re-run?
**Yes (API/seed).** Fresh-seed tip cloud-api recommended (`rm` sqlite + start from `/workspace/rideguard`). Parent/Teacher Enhanced verifier paths look healthy at API layer. Delegate claim route `/d/synth-claim-jordan` serves; tip typecheck residual is install-only.

## Explicit non-claims
- **Not G1.** No remotes pushed. Synthetic only.
