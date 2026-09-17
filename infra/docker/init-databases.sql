-- Synthetic local init for optional Docker Compose path.
-- Creates edge DB alongside default rideguard_cloud (POSTGRES_DB).
SELECT 'CREATE DATABASE rideguard_edge OWNER rideguard'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'rideguard_edge')\gexec
