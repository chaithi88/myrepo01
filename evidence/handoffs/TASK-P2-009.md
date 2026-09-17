# Engineering handoff

Task ID and requirement IDs: **TASK-P2-009 / RG-012 native** (Expo Parent shell; SEC-016 token storage stub; deep links; signing blockers doc)
Author and reviewer: RG Parent (implementer); reviewer: RG Coordinator / RG QA
Repository branch and commit: `task/P2-009-parent-mobile-expo` — implementation `e1732413ab7f2c89fd6a60b665635c13eb8c0654`; branch tip `840e4cf074b7dfcaa61a0cbd04ca734ed6cc247c`
Specification and contract revisions read: `docs/delivery/BACKLOG.md` P2-009, `AGENTS.md` / Parent roster ownership, SEC-016 (`docs/security/findings/SEC-016.md`), parent-web P2-001 Today/API shapes (conceptual only), HANDOFF template

## What is implemented
- **Expo managed TypeScript** app under `apps/parent-mobile` (`@rideguard/parent-mobile`), SDK 52.
- **Synthetic sign-in stub** (Quinn demo actors) + **Today placeholder** that can call `GET /v1/parent/today` at `http://127.0.0.1:4000` (`EXPO_PUBLIC_API_MODE=auto|cloud|synthetic`) or labeled SYNTHETIC mock/fallback.
- **Secure token storage stub (SEC-016):** `SecureStoreTokenStore` (`expo-secure-store`) + `MemoryTokenStore` fallback for web/Node tests; sessions labeled `local-demo-synthetic-bearer` only; Bearer redaction helper (SEC-015).
- **Deep-link routing:** scheme `rideguard-parent://` with validated routes `today`, `invitation`, `signin`; rejects foreign schemes/hosts, unknown routes, malformed invitation ids — unit tests included.
- **README** documents exact run (`npx expo start` / workspace script) and **precise signing blockers** (no Apple/Google identities, no EAS project, web ≠ native release, no store build).
- Privacy: synthetic data only; **no analytics SDKs**; Standard/Enhanced as school context label only; no pickup-bay; no real SMS; no Enhanced/G1 claim.
- Root workspace already `apps/*`; added convenience scripts `start:parent-mobile`, `test:parent-mobile`, `typecheck:parent-mobile`.

## Files changed
- `apps/parent-mobile/**` (Expo app, linking, token store, screens, tests, README)
- `package.json` (parent-mobile scripts)
- `package-lock.json`
- `evidence/handoffs/TASK-P2-009.md`
- `evidence/test-runs/2026-09-17-p2-009-parent-mobile/`

## Interfaces and migrations
- Consumes cloud-api HTTP conceptually — **no** cloud-api or OpenAPI edits from Parent.
- Env: `EXPO_PUBLIC_API_MODE`, `EXPO_PUBLIC_CLOUD_API_URL`, `EXPO_PUBLIC_SCHOOL_ID`, `EXPO_PUBLIC_ACTOR_ID`, `EXPO_PUBLIC_SCHOOL_DATE` (see `.env.example`).
- Deep link scheme: `rideguard-parent` (app.json).

## How to run
```bash
cd /workspace/rideguard-wt-parent-mobile
npm install
npm run start -w @rideguard/parent-mobile
# or: cd apps/parent-mobile && npx expo start
# optional live API:
npm start -w @rideguard/cloud-api   # :4000
```

## Exact verification commands
```bash
cd /workspace/rideguard-wt-parent-mobile
npm run typecheck -w @rideguard/parent-mobile
npm test -w @rideguard/parent-mobile
cd apps/parent-mobile && npx expo config --type public
CI=1 npx expo start   # Metro smoke
```

## Observed pass fail blocked or not run results
- `typecheck`: **PASS**
- `npm test`: **PASS** — 16 tests / 0 fail (deep-link validation, Memory/SecureStore stub, createTokenStore memory fallback, synthetic Today, SEC-015 redact)
- `expo config`: **PASS** (scheme `rideguard-parent`, SDK 52)
- `expo start` Metro smoke: **PASS** (Waiting on http://localhost:8081)
- Native `expo run:ios` / `run:android` / EAS / store IPA-AAB: **BLOCKED** (no Xcode/adb, no signing identities, no EAS project) — documented in README
- Browser device E2E / Expo Go on hardware: **not run** this turn
- BACKLOG status: **not updated** (coordinator-owned)

## Screenshots logs and test artifacts
- `evidence/test-runs/2026-09-17-p2-009-parent-mobile/` (SUMMARY, typecheck, test, expo-config, expo-start-smoke)

## Negative case and side-effect evidence
- Deep link rejects: empty, http(s), foreign host, unknown route (`pickup-bay`), invalid invitation id, extra segments
- Token store rejects empty bearer/school; memory clear works
- Auto API mode falls back to labeled synthetic when cloud unreachable (unit + client path)

## Security privacy and operational implications
- Local-demo synthetic Bearer in SecureStore or memory — not production IdP (SEC-016 open for networked hardening / CSRF on web cookies N/A for this native stub)
- No tokens in error strings (redactBearer)
- No crash analytics SDKs (avoid student PII in telemetry)
- **Not** a store build; **not** Enhanced ready

## Known limitations and unresolved decisions
- Invitation screen is read-only stub (staff approve/deny remains out of scope)
- SecureStore probe may fall back to memory on web preview — expected; document ≠ Keychain parity
- Native release requires future EAS + Apple/Google identities under scoped release process
- Full Today UI polish remains parent-web (P2-001); this is shell + wiring stubs

## Rollback and compatibility
- Local branch only (D02); revert `apps/parent-mobile` + root scripts/lockfile; no migrations; no push

## Next owner and concrete next task
- **RG QA**: Expo Go / emulator smoke vs live cloud-api when device available
- **RG Coordinator**: mark P2-009 done in backlog when satisfied; track EAS/signing as separate release dependency
- **RG Parent (later)**: richer Today UI parity with parent-web once native session story hardens

## Readiness stage
**implemented (simulated)** Expo managed shell locally — **not** production-ready; **not** field-tested; **not** store-signed; **not** Enhanced/G1
