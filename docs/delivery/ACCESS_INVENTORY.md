# Access inventory — RideGuard local box

**Date:** 2026-09-25 (America/Chicago, CT) — re-verified for TASK-P2-022 / TCP Postgres  
**Host:** shared agent Linux box (`/workspace/rideguard-wt-devops`)  
**Purpose:** Honest record of tools and access available for M0/M1/P2. Do not invent credentials or cloud access.

## Verified runtimes and tools

| Tool | Result | Notes |
|------|--------|-------|
| Node.js | **v20.19.2** | `/usr/bin/node` |
| npm | **9.2.0** | registry `https://registry.npmjs.org/` |
| npx | present | `/usr/bin/npx` |
| Python | **3.13.5** | `/usr/bin/python3` |
| Go | **go1.24.4 linux/amd64** | present |
| Rust (`rustc`) | **1.85.0** | present |
| Git | **2.47.3** | present; local repo only |
| Docker | **NOT FOUND** | no `docker` binary on PATH; no local container runtime verified for compose |
| apt / system packages | **DENIED** | `apt-get` Permission denied; do not rely on root installs |
| pnpm | **NOT FOUND** | use npm workspaces |
| yarn | **NOT FOUND** | use npm workspaces |
| PostgreSQL client (`psql`) | **NOT FOUND** as system binary | migrations use node-pg against embedded server |
| PostgreSQL server (system) | **NOT FOUND** | see embedded TCP + PGlite below |
| Redis client (`redis-cli`) | **NOT FOUND** | not required for M0 domain tests |

## Disposable TCP Postgres (P2-022) — PRIMARY for multi-connection / Nest `pg`

| Item | Result | Notes |
|------|--------|-------|
| `embedded-postgres` | **18.4.0-beta.17** | + `@embedded-postgres/linux-x64`; user-space; no root/Docker |
| Engine | **PostgreSQL 18.4** | TCP listen `127.0.0.1:5432` |
| User / password | `rideguard` / `rideguard` | matches `.env.example` placeholders |
| Databases | `rideguard_cloud`, `rideguard_edge` | created by `infra/tcp-postgres` start |
| Data dir | `infra/tcp-postgres/data/cluster` | Disposable; gitignored; preserve by default |
| Schema apply | **PASSED** | `database/schema.sql` + `0002`…`0007` → **41** public tables each |
| Multi-connection / `FOR UPDATE` | **PASSED** | `npm run locking-test` (3/3) |
| Health | **PASSED** | `npm run health` (2026-09-25 CT) |
| Evidence | `evidence/test-runs/2026-09-25-p2-022-tcp-pg/` | SEPARATE from PGlite runs |

## Disposable Postgres-compatible PGlite (W1-019) — in-process only

| Item | Result | Notes |
|------|--------|-------|
| `@electric-sql/pglite` | **0.5.8** | Installed under `infra/pglite/` (user-space, no root) |
| Engine reported | **PostgreSQL 18.3 (PGlite 0.5.8)** | WASM / in-process — **not** TCP `:5432` |
| Cloud / Edge data dirs | `infra/pglite/data/rideguard_*` | Disposable; gitignored |
| Schema apply | **PASSED** (W1-019) | Evidence under `evidence/test-runs/2026-09-17-w1-019-pglite/` |
| Multi-connection races | **Not applicable** | Use TCP path (P2-022) for `FOR UPDATE` / Pool tests |

## System snapshot (box)

- OS: Linux x86_64 (kernel 6.12.x)
- Workspace disk: ample free on `/` at check time
- User: `box` (uid 1000) — no sudo/apt
- Timezone for evidence dates: America/Chicago (CT)

## Explicit non-access (not verified / not claimed)

| Resource | Status |
|----------|--------|
| Physical RFID/LPR/loop/signal hardware | **No verified access** |
| Cloud hosting (AWS/GCP/Azure accounts, Terraform apply) | **No verified access**; no remotes or paid resources created |
| SIS / school roster APIs | **No verified access** |
| SMS / notification providers (live) | **No verified access**; `NOTIFICATION_PROVIDER_MODE=sandbox` |
| App stores / native signing | **No verified access** |
| Production OIDC / secrets manager | **No verified access**; placeholders in `.env.example` only |
| GitHub / Git remote origin | **None configured** by design (ownership unresolved — D02) |
| Real student / guardian / staff PII | **Forbidden**; synthetic data only |
| System apt PostgreSQL / Docker Engine | **Blocked** on this box (permission / not installed) |
| Chandra Mac installs | **Out of scope** for this task |

## Implications for M0/M1/P2

- Domain unit/state-machine tests can run with Node only.
- **TCP Nest/`pg` Pool + multi-connection `FOR UPDATE`:** available on this box via `infra/tcp-postgres` (P2-022).
- **PGlite** remains for in-process disposable dialect checks; keep evidence separate.
- Optional `infra/docker-compose.yml` stays as secondary when Docker appears elsewhere.
- Edge hardware adapters remain simulated stubs; `SIGNAL_ACTUATION_ENABLED=false`.
- Do **not** claim G1/production ready from this inventory alone.
