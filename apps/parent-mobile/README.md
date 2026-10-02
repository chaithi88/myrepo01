# @rideguard/parent-mobile — Parent Expo shell

Local **M2** Parent native shell (**TASK-P2-009** / RG-012). **Simulated / implemented locally — not production-ready. Not a store build. Not Enhanced / G1.**

Depends on conceptual guardian APIs from **P2-001 / P2-002** (`GET /v1/parent/today`). Code stays in this package (no shared runtime dependency on parent-web).

## What this slice delivers

| Area | Status |
|------|--------|
| Expo (managed) TypeScript app | Yes — `apps/parent-mobile` |
| Synthetic sign-in stub | Yes — Quinn demo actors |
| Today placeholder | Yes — mock **or** fetch `http://127.0.0.1:4000` |
| Session storage | `expo-secure-store` + **memory fallback** (web/tests); **actor id + school id only**; label `local-demo-signed-synthetic`; Bearer minted per request (SEC-016 / P2-025) |
| Deep links | Scheme `rideguard-parent://` with validated routes `today`, `invitation`, `signin` |
| Store / EAS release | **No** — see **Signing blockers** below |
| Analytics SDKs | **None** — do not add crash analytics that could ship student PII |

## How to run

From the monorepo worktree (or main checkout):

```bash
cd /workspace/rideguard-wt-parent-mobile   # or your rideguard checkout
npm install
npm run start -w @rideguard/parent-mobile
# equivalent:
#   npx expo start
# from apps/parent-mobile after install
```

Expo Dev Tools open in the terminal. Options:

- Press `w` — **web preview** (Metro). Useful for UI shell only; **not** a native release.
- Press `a` / `i` — Android emulator / iOS simulator **if** the host has them (usually **not** on this shared Linux box).
- Scan QR with Expo Go on a personal device on the same network (optional).

### Optional live cloud-api Today

```bash
# terminal 1 — P2-002-capable API
npm start -w @rideguard/cloud-api    # http://127.0.0.1:4000

# terminal 2
EXPO_PUBLIC_API_MODE=auto npm run start -w @rideguard/parent-mobile
```

Sign in as **Avery Quinn (demo)**. With API up, Today prefers live `GET /v1/parent/today`. If cloud is down and mode is `auto`, UI shows a labeled **SYNTHETIC** fallback.

Env: see `.env.example` (`EXPO_PUBLIC_API_MODE`, `EXPO_PUBLIC_CLOUD_API_URL`, `EXPO_PUBLIC_SCHOOL_ID`, `EXPO_PUBLIC_ACTOR_ID`, `EXPO_PUBLIC_SCHOOL_DATE`).

### Scripts

| Script | Purpose |
|--------|---------|
| `npm run start -w @rideguard/parent-mobile` | `expo start` (managed) |
| `npm run web -w @rideguard/parent-mobile` | Expo web preview |
| `npm test -w @rideguard/parent-mobile` | Node tests (deep-link + token store) |
| `npm run typecheck -w @rideguard/parent-mobile` | `tsc --noEmit` |

## Deep links

Scheme: **`rideguard-parent://`**

| URL | Behavior |
|-----|----------|
| `rideguard-parent://today` | Today shell |
| `rideguard-parent://signin` | Sign-in stub |
| `rideguard-parent://invitation/<uuid>` | Invitation stub (read-only) |

Rejected: empty/malformed URLs, `http(s)://…`, other schemes, foreign hosts (e.g. `rideguard-parent://evil.example/today`), unknown routes (e.g. `pickup-bay`), invalid invitation ids. See `src/linking/deepLink.ts` + `test/deepLink.test.ts`.

## Signing blockers (precise)

This package is an **Expo managed local shell only**. It is **not** a store build.

| Blocker | Detail |
|---------|--------|
| **No Apple signing identity** | No Apple Developer Team ID, no distribution certificate, no provisioning profile on this box or in-repo. `eas build --platform ios` / Xcode Archive **cannot** produce an App Store or TestFlight IPA here. |
| **No Google Play signing** | No Play Console app, no upload keystore / Play App Signing key configured for RideGuard Parent. Android release AAB/APK signing is **unavailable**. |
| **No EAS project** | No `eas.json`, no Expo account project linked, no `projectId` / EAS credentials. Do not treat `npx expo start` or web as a substitute for EAS. |
| **Web preview ≠ native release** | `expo start --web` / Metro web is a **browser preview** of the RN shell. It does **not** exercise iOS Keychain / Android Keystore the same way as device builds, and it is **not** an App Store or Play Store artifact. |
| **No native toolchain on shared box** | Typical agent box lacks Xcode, Android SDK / emulators, and cocoapods. Native compile (`expo run:ios` / `run:android`) is expected to be **blocked** in this environment; document and use Node tests + Expo start instead. |

Until identities + EAS exist under a scoped release process, ship only local/demo evidence — never claim production readiness.

## Product / privacy boundaries

- Synthetic Quinn / Oakridge data only; privacy copy on Today.
- **Standard / Enhanced** as **school context** label only — not a parent toggle; no Enhanced/G1 claim.
- No pickup-bay UI; no real SMS; no analytics / crash SDKs (avoid student PII in telemetry hooks).
- Session storage (SEC-016 / P2-025): SecureStore (device) or memory (web/tests) keeps **actor id + school id only**. Signed synthetic Bearer is minted per request via `@rideguard/api-client` `resolveLocalSyntheticBearer` (same path as parent-web). Raw `bearerToken` is not persisted; legacy key `rideguard.parent.localDemoBearer` is deleted on sign-in/sign-out. Errors redact Bearer (SEC-015). `AUTH_MODE=legacy-user-id` is not used.

## Workspace notes

Root `package.json` already includes `"apps/*"` workspaces. Optional convenience scripts: `start:parent-mobile`, `test:parent-mobile`.
