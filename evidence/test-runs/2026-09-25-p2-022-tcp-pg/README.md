# Evidence — TASK-P2-022 TCP Postgres (embedded)

**Date:** 2026-09-25 America/Chicago (CT)  
**Owner:** RG DevOps  
**SEPARATE from** `evidence/test-runs/*pglite*` and W1-019 PGlite runs.

| File | Contents |
|------|----------|
| `01-health-locking.txt` | status + health + locking-test PASS |
| `02-migrate.txt` | schema + migrations apply on TCP |
| `03-mint-token.txt` | SEC-014/P2-018 mint against local HMAC |
| `04-seed-counts-tcp.txt` | row counts on TCP rideguard_cloud |
| `05-api-edge-start.txt` | cloud-api `Persistence driver: pg`; edge `actuationEnabled:false` |

Engine: PostgreSQL 18.4 via `infra/tcp-postgres` (embedded-postgres 18.4.0-beta.17).  
Do not claim G1/production ready.
