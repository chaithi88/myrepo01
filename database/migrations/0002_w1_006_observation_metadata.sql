-- W1-006 / TASK-W1-006: additive observation metadata for Edge NormalizedObservation alignment.
-- Postgres source of truth remains database/schema.sql; apply when L01 Docker/Postgres available.
-- Backend-serialized. No bay fields. Synthetic/local first via SQLite adapter.

-- Additive columns (safe if already present in a future schema.sql sync):
ALTER TABLE observation ADD COLUMN IF NOT EXISTS plate_jurisdiction TEXT;
ALTER TABLE observation ADD COLUMN IF NOT EXISTS simulation_mode BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE observation ADD COLUMN IF NOT EXISTS loop_occupied BOOLEAN;
ALTER TABLE observation ADD COLUMN IF NOT EXISTS visit_id UUID REFERENCES vehicle_visit(id);
ALTER TABLE observation ADD COLUMN IF NOT EXISTS association_conflict BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE observation ADD COLUMN IF NOT EXISTS metadata_json JSONB;

-- rfid_credential already in schema.sql; ensure present for credential→vehicle match on ingest.
-- No destructive changes. INV school-scope unchanged.
