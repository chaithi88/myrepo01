# W1-022 concurrency notes (PGlite vs TCP Postgres)

Date: 2026-09-17 CT

## Exercised under PGlite (in-memory + `@electric-sql/pglite`)

| Case | Result |
|------|--------|
| Seed + membership roles (TEXT[] ↔ service surface) | PASS |
| Cross-school denial | PASS |
| Optimistic `expectedVersion` → `VERSION_CONFLICT` | PASS |
| INV-01 `UNIQUE (session_id, student_id)` on `student_dismissal` | PASS |
| Single-process `Promise.all` twin session starts (same expectedVersion) | PASS — one 200, one 409 |

Default sql.js suite also still green (M1 API, W1-006, W1-012, W1-017).

## Not proven (requires TCP Postgres / multi-connection)

- Concurrent clients on separate connections racing `FOR UPDATE` / row locks
- True isolation-level anomalies across processes
- Stock Nest/`pg` Pool against `postgresql://...` on this box (Docker/`psql` absent)
- PostgreSQL RLS (none in schema yet)

PGlite is **in-process, single WASM connection** — parallel awaits serialize on that connection. That is useful for CAS/idempotency smoke but is **not** a substitute for a multi-connection concurrency suite on real Postgres (GHA `services: postgres` or Docker Compose when available).
