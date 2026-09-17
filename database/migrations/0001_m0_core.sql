-- M0/M1 baseline migration (PostgreSQL).
-- Apply database/schema.sql contents for authoritative store.
-- Backend owner serializes all subsequent migrations.
-- Local W1 without Docker: use database/sqlite/schema.sqlite.sql via cloud-api sql.js adapter (see database/sqlite/README.md).
\i ../schema.sql
