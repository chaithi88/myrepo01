# Access inventory — RideGuard local box

**Date:** 2026-09-17 (America/Chicago, CT)  
**Host:** shared agent Linux box (`/workspace/rideguard`)  
**Purpose:** Honest record of tools and access available for M0. Do not invent credentials or cloud access.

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
| pnpm | **NOT FOUND** | use npm workspaces |
| yarn | **NOT FOUND** | use npm workspaces |
| PostgreSQL client (`psql`) | **NOT FOUND** | schema authored as SQL; no local DB server verified |
| Redis client (`redis-cli`) | **NOT FOUND** | not required for M0 domain tests |

## System snapshot (box)

- OS: Linux x86_64 (kernel 6.12.x)
- Workspace disk: ~98G free on `/` at check time
- Memory: ~15 GiB total (shared; load varies)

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

## Implications for M0/M1

- Domain unit/state-machine tests can run with Node only.
- Full NestJS + PostgreSQL integration and Docker Compose simulation are **blocked** until Docker and/or a PostgreSQL instance are provisioned, or an alternative local DB is approved via ADR.
- Edge hardware adapters remain simulated stubs until named device protocols and bench access exist (D05).
