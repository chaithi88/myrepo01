-- P2-039 backfill for a preserved sticky tenant.
-- Lands the P2-036b synthetic Oak staff user ONLY when the row is absent.
-- Not a seed. Does not run from npm run migrate (that also targets the edge DB).
-- Do not pass seed --force or --reset. Do not TRUNCATE. Do not UPDATE other rows.
-- exception_operator is not granted. userOakRcc is not modified.
--
-- Apply only to rideguard_cloud:
--   npm run backfill:oak-exception-cover -w @rideguard/cloud-api
-- or psql "$CLOUD_DATABASE_URL" -v ON_ERROR_STOP=1 -f database/backfill/p2_039_user_oak_exception_cover.sql
-- Safe to run twice (ON CONFLICT DO NOTHING).

INSERT INTO app_user (id, display_name, email)
VALUES (
  '33333333-3333-4333-8333-3333333333a6',
  'Oak Pickup Staff (exception cover)',
  'oak-exception-cover@synthetic.invalid'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO membership (id, tenant_id, school_id, user_id, roles, version)
VALUES (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa9',
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222201',
  '33333333-3333-4333-8333-3333333333a6',
  ARRAY['pickup_staff']::text[],
  1
)
ON CONFLICT DO NOTHING;
