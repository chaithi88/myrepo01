-- P2-029a: store cancel text separately from the original change-request reason.
-- Fresh schema.sql / schema.sqlite.sql already include the column; IF NOT EXISTS
-- keeps this safe when both are applied.

ALTER TABLE pickup_plan_change_request
  ADD COLUMN IF NOT EXISTS cancel_reason TEXT;
