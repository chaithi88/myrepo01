# Access inventory — RideGuard local box

**Date:** 2026-09-17 (America/Chicago, CT) — re-verified for TASK-W1-019 / RG-004  
**Host:** shared agent Linux box (`/workspace/rideguard-wt-devops`)  
**Purpose:** Honest record of tools and access available for M0/M1. Do not invent credentials or cloud access.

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
| Docker | **NOT FOUND** | no `docker` binary; no local container runtime verified |
| apt / system packages | **DENIED** | `apt-get update` → Permission denied (no package lists); do not rely on root installs |
| pnpm | **NOT FOUND** | use npm workspaces |
| yarn | **NOT FOUND** | use npm workspaces |
| PostgreSQL client (`psql`) | **NOT FOUND** | system client not installed |
| PostgreSQL server (`postgres`) | **NOT FOUND** as system binary | **PGlite WASM Postgres available** (see below) |
| Redis client (`redis-cli`) | **NOT FOUND** | not required for M0 domain tests |

## Disposable Postgres-compatible (W1-019)

| Item | Result | Notes |
|------|--------|-------|
| `@electric-sql/pglite` | **0.5.8** | Installed under `infra/pglite/` (user-space, no root) |
| Engine reported | **PostgreSQL 18.3 (PGlite 0.5.8)** | WASM / in-process — **not** TCP `:5432` |
| Cloud DB data dir | `infra/pglite/data/rideguard_cloud` | Disposable; gitignored |
| Edge DB data dir | `infra/pglite/data/rideguard_edge` | Disposable; gitignored |
| Schema apply | **PASSED** | `database/schema.sql` + `0002_…` → **36** public tables each |
| Health | **PASSED** | `cd infra/pglite && npm run verify` (2026-09-17 CT) |
| Evidence | `evidence/test-runs/2026-09-17-w1-019-pglite/` | Real command transcripts |

## System snapshot (box)

- OS: Linux x86_64 (kernel 6.12.x)
- Workspace disk: ~96G free on `/` at check time
- Memory: ~15 GiB total (shared; load varies)
- User: `box` (uid 1000) — no sudo/apt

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

## Implications for M0/M1

- Domain unit/state-machine tests can run with Node only.
- **Schema dialect + disposable cloud/edge DBs:** validated via PGlite (`infra/`) without Docker/root.
- **TCP Nest/`pg` Pool + multi-connection `FOR UPDATE` races + GHA `services: postgres`:** still require either Docker on a developer machine, Chandra-provisioned Postgres, or a remote GitHub Actions run (workflow job added; no origin yet — D02).
- SQLite/sql.js may remain temporary cloud-api demo adapter until Backend wires PGlite or `pg`.
- Edge hardware adapters remain simulated stubs until named device protocols and bench access exist (D05).
