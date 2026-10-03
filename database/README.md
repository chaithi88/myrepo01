# RideGuard database

| Path | Role |
|------|------|
| `schema.sql` | **Postgres source of truth** (ADR-003) |
| `migrations/` | Serialized migrations (Backend-owned). `0001_m0_core.sql` includes schema. |
| `sqlite/` | Local SQLite adapter for W1 when Docker/Postgres unavailable (L01) |
| `backfill/` | Idempotent data inserts for preserved databases. Not applied by `npm run migrate`. |

Backend serializes all schema changes. Coordinate with Architect for contract impact.
